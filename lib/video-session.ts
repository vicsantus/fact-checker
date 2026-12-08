import { browser } from 'wxt/browser';
import { BLOCK_S, blockText, blocksDue, newWords, pickTrack, type Cue } from './captions';
import { h } from './dom';
import { lang, setLang, t } from './i18n';
import { transcriberFor } from './providers';
import { settings } from './storage';

// ponytail: fixed cadence ≈ 60 checks per hour of video; make it a setting if cost becomes a complaint.
const CHUNK_MS = 60_000;
const MIN_CHARS = 200;
// Audio costs 2 calls per chunk (transcribe + check), so only fall back to it when
// there is no caption source at all, not when speech just pauses.
const NO_SOURCE_MS = 5_000; // captions() kept returning null: the video has none
const SILENT_SOURCE_MS = 90_000; // captions "on" but nothing ever shows up
const PANEL_WIDTH = 400;

// What a site has to tell the engine. Everything optional has a generic default.
export interface Site {
  session(): string | null; // id of the video on screen; null = not a video page
  video(): HTMLVideoElement | null | undefined;
  captions?(): string | null; // on-screen caption text, '' when silent, null when the video has no captions; default: text tracks
  transcript?(session: string): Promise<Cue[] | null>; // the whole caption file, if the site loaded it; default: text-track cues
  isAd?(): boolean;
  enableCaptions?(): void | (() => void); // turn the site's CC on, return an undo
  room?(): HTMLElement | null; // element to shrink so the panel sits beside the video
  top?: number; // fixed header height to stay below
  dark?(): boolean;
  audioFirst?: boolean; // site rarely has captions (Twitch, social media)
}

const STYLE = `
  :host { all: initial; color-scheme: light dark; }
  /* Font on .box, not :host: page rules on the host element beat :host and would leak in. */
  .box { font: 14px/1.4 system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; position: fixed; z-index: 2147483000; background: var(--bg); color: var(--fg); border: 1px solid var(--line);
         box-shadow: 0 8px 24px rgb(0 0 0 / .3); }
  .light { --bg: #fff; --fg: #0f0f0f; --muted: #606060; --line: #e5e5e5; --btn: #f2f2f2; }
  .dark  { --bg: #212121; --fg: #f1f1f1; --muted: #aaa; --line: #3f3f3f; --btn: #3f3f3f; }
  .banner { right: 24px; width: 320px; padding: 16px; border-radius: 12px; }
  .banner p { margin: 0 0 12px; font-size: 15px; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; }
  button { font: inherit; border: 0; border-radius: 18px; padding: 8px 14px; cursor: pointer; background: var(--btn); color: var(--fg); }
  button.primary { background: #065fd4; color: #fff; }
  .panel { right: 0; width: ${PANEL_WIDTH}px; display: flex; flex-direction: column; border-radius: 12px 0 0 0; }
  .panel.min { height: auto !important; }
  .panel.min iframe { display: none; }
  header { display: flex; align-items: center; gap: 8px; padding: 8px 8px 8px 14px; border-bottom: 1px solid var(--line); }
  header b { flex: none; }
  header span { flex: 1; color: var(--muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  header button { padding: 4px 10px; }
  iframe { flex: 1; width: 100%; border: 0; }
`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function mount(site: Site) {
  document.getElementById('fact-checker-root')?.remove();
  const host = h('div', { id: 'fact-checker-root' });
  const root = host.attachShadow({ mode: 'open' });
  root.append(h('style', {}, STYLE));
  document.documentElement.append(host);
  const theme = (site.dark?.() ?? matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  return { root, theme, remove: () => host.remove() };
}

function trackText(video: HTMLVideoElement): string | null {
  const tracks = [...video.textTracks];
  const track = tracks[pickTrack(tracks, lang())];
  if (!track) return null;
  if (track.mode === 'disabled') track.mode = 'hidden'; // cues only load when the track isn't disabled
  return [...(track.activeCues ?? [])].map((c) => (c as VTTCue).text.replace(/<[^>]+>/g, '')).join(' ');
}

// Text-track cues the browser already loaded (a <track> file loads whole; streamed captions grow as it plays).
async function trackCues(video: HTMLVideoElement): Promise<Cue[] | null> {
  const tracks = [...video.textTracks];
  const track = tracks[pickTrack(tracks, lang())];
  if (!track?.cues?.length) return null;
  return [...track.cues].map((c) => ({
    start: c.startTime,
    end: c.endTime,
    text: (c as VTTCue).text.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(),
  }));
}

// One capture per <video>; captureStream can only be taken once per element in practice.
const captured = new WeakMap<HTMLVideoElement, MediaStream>();
function audioOf(video: HTMLVideoElement): MediaStream {
  let stream = captured.get(video);
  if (!stream) {
    const v = video as any;
    if (v.captureStream) stream = v.captureStream() as MediaStream;
    else {
      stream = v.mozCaptureStream() as MediaStream;
      // Firefox routes a captured element's sound into the stream only: play it back ourselves, following the player's volume.
      const ctx = new AudioContext();
      const gain = ctx.createGain();
      const sync = () => (gain.gain.value = video.muted ? 0 : video.volume);
      sync();
      video.addEventListener('volumechange', sync);
      ctx.createMediaStreamSource(stream).connect(gain).connect(ctx.destination);
    }
    captured.set(video, stream);
  }
  return new MediaStream(stream.getAudioTracks());
}

// A fresh MediaRecorder per chunk so every chunk is a complete, decodable file.
async function recordChunk(video: HTMLVideoElement, ms: number, alive: () => boolean): Promise<Blob | null> {
  const stream = audioOf(video);
  if (!stream.getAudioTracks().length) return null;
  const rec = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus' });
  const parts: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const stopped = new Promise((r) => (rec.onstop = r));
  rec.start();
  for (let waited = 0; waited < ms && alive(); waited += 500) await sleep(500);
  rec.stop();
  await stopped;
  return new Blob(parts, { type: 'audio/webm' });
}

const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.readAsDataURL(blob);
  });

function capture(site: Site, session: string, root: ShadowRoot, theme: string, close: () => void, canTranscribe: boolean) {
  const room = site.room?.();
  const makeRoom = (on: boolean) => {
    if (room) room.style.marginRight = on ? `${PANEL_WIDTH}px` : '';
    window.dispatchEvent(new Event('resize'));
  };
  makeRoom(true);

  const top = site.top ?? 0;
  const status = h('span', {}, t('statusStarting'));
  const panel = h('div', { class: `box panel ${theme}` },
    h('header', {},
      h('b', {}, 'Fact-Checker'),
      status,
      h('button', { title: t('minimize'), onClick: () => makeRoom(!panel.classList.toggle('min')) }, '–'),
      h('button', { title: t('closePanel'), onClick: () => { stop(); close(); } }, '×'),
    ),
    h('iframe', { src: browser.runtime.getURL(`/sidepanel.html?session=${encodeURIComponent(session)}&theme=${theme}` as any) }),
  );
  // CSSOM, not style attributes: strict page CSPs block inline style attributes.
  Object.assign(panel.style, { top: `${top}px`, height: `calc(100vh - ${top}px)` });
  root.append(panel);

  const undoCaptions = site.enableCaptions?.();
  const meta = () => ({ source: 'video' as const, session, url: location.href, title: document.title });
  let running = true;
  let mode: 'captions' | 'audio' | 'blocked' | 'none' = 'captions';
  let lastSourceAt = Date.now();
  let lastCaptionAt = Date.now();
  let tail: string[] = [];
  let buffer = '';
  let previous = '';

  async function listen() {
    mode = 'audio';
    while (running) {
      const video = site.video();
      if (!video || video.paused) {
        await sleep(1000);
        continue;
      }
      let blob: Blob | null;
      try {
        blob = await recordChunk(video, CHUNK_MS, () => running);
      } catch (e) {
        console.warn('[fact-checker] audio capture failed', e); // DRM or cross-origin media
        mode = 'blocked';
        return;
      }
      if (!blob) {
        await sleep(1000); // no audio track yet: don't spin
        continue;
      }
      if (blob.size < 2000 || site.isAd?.() || !running) continue; // silence, ad or stopped
      browser.runtime.sendMessage({ type: 'checkAudio', audio: await toBase64(blob), mime: blob.type, input: meta() });
    }
  }

  if (site.audioFirst && canTranscribe) listen();

  // Whole-transcript mode: each 5-minute block is sent shortly before it plays.
  // Parts not covered by a sent block fall back to the per-minute flow below.
  const sent = new Set<number>();
  let fetching = false;
  const blockOf = (video: HTMLVideoElement) => Math.floor(video.currentTime / BLOCK_S);
  const covered = (video: HTMLVideoElement | null | undefined) => !!video && sent.has(blockOf(video));

  async function prefetch(video: HTMLVideoElement) {
    const due = blocksDue(video.currentTime, video.duration, sent);
    if (!due.length || fetching) return;
    fetching = true;
    try {
      const cues = await (site.transcript ? site.transcript(session) : trackCues(video));
      for (const b of cues && running ? due : []) {
        const text = blockText(cues!, b, video.duration);
        if (text === undefined) continue; // transcript doesn't reach the block's end yet
        sent.add(b);
        if (b === blockOf(video)) buffer = ''; // those live captions are in the block
        if (text.length < MIN_CHARS) continue; // music or silence
        const before = b > 0 ? (blockText(cues!, b - 1, video.duration) ?? '') : '';
        const range: [number, number] = [b * BLOCK_S, Math.min((b + 1) * BLOCK_S, video.duration)];
        browser.runtime.sendMessage({ type: 'check', input: { ...meta(), text, previous: before.split(' ').slice(-40).join(' '), range } });
      }
    } catch (e) {
      console.warn('[fact-checker] transcript', e);
    } finally {
      fetching = false;
    }
  }

  // Polling instead of observers: survives sites re-creating their caption DOM.
  const poll = setInterval(() => {
    const now = Date.now();
    const video = site.video();
    // Ads and pauses aren't "no captions": don't let them push us into audio mode.
    if (site.isAd?.() || !video || video.paused) {
      lastSourceAt = lastCaptionAt = now;
      if (site.isAd?.()) return void (status.textContent = t('statusAd'));
    }
    if (video && !video.paused) prefetch(video);
    // A sent block already has this part's text, so live captions add nothing and never mean "no captions".
    const inBlock = covered(video);
    if (inBlock) lastSourceAt = lastCaptionAt = now;
    if (mode === 'captions') {
      const snapshot = site.captions ? site.captions() : video ? trackText(video) : null;
      if (snapshot !== null) lastSourceAt = now;
      const words = newWords(tail, snapshot ?? '');
      if (words.length) {
        tail = [...tail, ...words].slice(-60);
        if (!inBlock) buffer += ` ${words.join(' ')}`;
        lastCaptionAt = now;
      } else if (now - lastSourceAt > NO_SOURCE_MS || now - lastCaptionAt > SILENT_SOURCE_MS) {
        if (canTranscribe) listen();
        else mode = 'none';
      }
    }
    status.textContent = t(
      mode === 'captions' ? (inBlock ? 'statusBlocks' : 'statusCaptions') : mode === 'audio' ? 'statusAudio' : mode === 'blocked' ? 'statusAudioBlocked' : 'statusNoCaptions',
    );
  }, 500);

  const send = setInterval(() => {
    if (covered(site.video())) buffer = '';
    if (buffer.length < MIN_CHARS) return;
    const text = buffer.trim();
    browser.runtime.sendMessage({ type: 'check', input: { ...meta(), text, previous } });
    previous = text.split(' ').slice(-40).join(' ');
    buffer = '';
  }, CHUNK_MS);

  function stop() {
    running = false;
    clearInterval(poll);
    clearInterval(send);
    makeRoom(false);
    undoCaptions?.();
  }
  return stop;
}

// Banner asking first (askFirst) or straight to capturing (user already asked via menu/shortcut).
async function begin(site: Site, session: string, askFirst: boolean): Promise<() => void> {
  const s = await settings.getValue();
  setLang(s.lang);
  const { root, theme, remove } = mount(site);
  let stopCapture: (() => void) | undefined;
  const banner = h('div', { class: `box banner ${theme}` });
  banner.style.top = `${(site.top ?? 0) + 16}px`;

  const ask = () =>
    banner.replaceChildren(
      h('p', {}, t('bannerAsk')),
      h('div', { class: 'row' },
        h('button', { class: 'primary', onClick: start }, t('bannerYes')),
        h('button', { onClick: remove }, t('bannerNo')),
      ),
    );

  async function start() {
    const cur = await settings.getValue();
    if (!cur.keys[cur.provider]) {
      banner.replaceChildren(
        h('p', {}, t('bannerNeedKey')),
        h('div', { class: 'row' },
          h('button', { class: 'primary', onClick: () => browser.runtime.sendMessage({ type: 'openOptions' }) }, t('bannerConfigure')),
          h('button', { onClick: start }, t('bannerConfigured')),
        ),
      );
      if (!banner.isConnected) root.append(banner);
      return;
    }
    banner.remove();
    stopCapture = capture(site, session, root, theme, remove, !!transcriberFor(cur));
  }

  if (askFirst) {
    ask();
    root.append(banner);
  } else start();
  return () => {
    stopCapture?.();
    remove();
  };
}

// Static content scripts (YouTube, Vimeo, Twitch): offer a check whenever a new video shows up.
export function watchSite(site: Site) {
  let current: string | null = null;
  let cleanup: Promise<() => void> | undefined;
  const tick = () => {
    const id = site.session();
    if (id === current) return;
    if (id && !site.video()) return; // player not there yet, retry next tick
    cleanup?.then((fn) => fn());
    cleanup = undefined;
    current = id;
    if (id) cleanup = begin(site, id, true);
  };
  setInterval(tick, 1000); // SPA navigation on all three sites, without site-specific events
  tick();
}

// Injected on demand (menu or shortcut): check the main video of any page right away.
export async function checkNow(site: Site) {
  const id = site.session();
  if (id && site.video()) return begin(site, id, false);
  const s = await settings.getValue();
  setLang(s.lang);
  const { root, theme, remove } = mount(site);
  const note = h('div', { class: `box banner ${theme}` }, h('p', {}, t('bannerNoVideo')), h('button', { onClick: remove }, 'OK'));
  note.style.top = '16px';
  root.append(note);
  setTimeout(remove, 8000);
}
