import { buildPrompt, parseClaims, type CheckInput } from '@/lib/factcheck';
import { failInterrupted, ops, put, type Check } from '@/lib/history';
import { lang, setLang, t } from '@/lib/i18n';
import { callAI, friendlyError, isFatalError, providerMessage, retryAfterMs, transcribe, transcriberFor } from '@/lib/providers';
import { createQueue } from '@/lib/queue';
import { host } from '@/lib/render';
import { settings } from '@/lib/storage';

// One AI call at a time, at most one every 4s (15/min), pausing when the AI asks to wait.
const ai = createQueue(4000, retryAfterMs);

// Video chunks that are queued but not sent yet, one per video. New chunks are
// folded into it, so a slow or rate-limited AI gets fewer, bigger checks
// instead of a growing pile of requests.
const unsent = new Map<string, { input: CheckInput & { previous?: string }; check: Check }>();

// Last transcript per video, so the next chunk's prompt has the sentence it continues.
const lastAudioText = new Map<string, string>();
const queuedAudio = new Map<string, number>();

// After an error retrying can't fix (bad key, billing off, no credit, daily quota),
// video chunks for that provider are not sent: they would all fail the same way.
// Each video is told once. Saving the settings or any success lifts the pause.
// shortcut: blanket 30 min pause instead of each provider's real quota reset time.
const HALT_MS = 30 * 60_000;
const halted = new Map<string, { until: number; error: string; errorDetail?: string; told: Set<string> }>();

type Meta = Omit<CheckInput, 'text'>;

const errorCard = (meta: Meta, excerpt: string, error: string, errorDetail?: string): Check => ({
  ...meta,
  id: crypto.randomUUID(),
  ts: Date.now(),
  site: host(meta.url),
  excerpt: excerpt.slice(0, 300),
  status: 'error',
  error,
  errorDetail,
  claims: [],
  sources: [],
});

function halt(provider: string | undefined, e: unknown, session: string) {
  if (provider && isFatalError(e))
    halted.set(provider, { until: Date.now() + HALT_MS, error: friendlyError(e), errorDetail: providerMessage(e), told: new Set([session]) });
}

// true when this video chunk must not reach the AI.
async function skipWhileHalted(provider: string | undefined, meta: Meta, excerpt: string) {
  const h = provider ? halted.get(provider) : undefined;
  if (!h || Date.now() > h.until) return false;
  if (!h.told.has(meta.session)) {
    h.told.add(meta.session);
    await put(errorCard(meta, excerpt, h.error, h.errorDetail));
  }
  return true;
}

async function runCheck(input: CheckInput & { previous?: string }) {
  const waiting = input.source === 'video' ? unsent.get(input.session) : undefined;
  if (waiting) {
    waiting.input.text += ` ${input.text}`;
    waiting.check.excerpt = waiting.input.text.slice(0, 300);
    if (waiting.input.range && input.range) waiting.input.range = waiting.check.range = [waiting.input.range[0], input.range[1]];
    return put({ ...waiting.check });
  }

  const { text, previous, ...meta } = input;
  if (input.source === 'video' && (await skipWhileHalted((await settings.getValue()).provider, meta, text))) return;
  const check: Check = {
    ...meta,
    id: crypto.randomUUID(),
    ts: Date.now(),
    site: host(input.url),
    excerpt: text.slice(0, 300),
    status: 'pending',
    claims: [],
    sources: [],
  };
  const job = { input: { ...input }, check };
  if (input.source === 'video') unsent.set(input.session, job);
  await put(check);

  let provider: string | undefined;
  try {
    const r = await ai(
      async () => {
        if (unsent.get(input.session) === job) unsent.delete(input.session); // from now on new chunks start a new check
        const s = await settings.getValue();
        setLang(s.lang);
        provider = s.provider;
        const alreadyChecked =
          input.source === 'video' ? (await ops.recent(15, input.session)).flatMap((c) => c.claims.map((x) => x.claim)) : [];
        return callAI(s, buildPrompt(job.input, lang(), alreadyChecked, job.input.previous));
      },
      (until) => put({ ...check, waitUntil: until }),
    );
    halted.delete(provider!);
    const claims = parseClaims(r.text);
    await put(
      claims
        ? { ...check, waitUntil: undefined, status: 'done', claims, sources: r.sources }
        : { ...check, waitUntil: undefined, status: 'error', error: t('errFormat'), errorDetail: r.text.trim().slice(0, 220) || undefined },
    );
  } catch (e) {
    console.error('[fact-checker]', e);
    if (unsent.get(input.session) === job) unsent.delete(input.session);
    setLang((await settings.getValue()).lang);
    halt(provider, e, input.session);
    await put({ ...check, waitUntil: undefined, status: 'error', error: friendlyError(e), errorDetail: providerMessage(e) });
  }
}

async function runAudioCheck(audio: string, mime: string, input: Meta) {
  const provider = transcriberFor(await settings.getValue());
  if (await skipWhileHalted(provider, input, '')) return;
  // ponytail: when 2 chunks of this video already wait for transcription, drop the new one; a live stream can't build an endless backlog.
  const queued = queuedAudio.get(input.session) ?? 0;
  if (queued >= 2) return;
  queuedAudio.set(input.session, queued + 1);
  let started = false;
  try {
    const text = await ai(async () => {
      if (!started) queuedAudio.set(input.session, (queuedAudio.get(input.session) ?? 1) - 1);
      started = true;
      return transcribe(await settings.getValue(), audio, mime);
    });
    if (provider) halted.delete(provider);
    if (text.length < 40) return; // music, silence or a single word: nothing to check
    const previous = lastAudioText.get(input.session);
    lastAudioText.set(input.session, text.split(' ').slice(-40).join(' '));
    await runCheck({ ...input, text, previous });
  } catch (e) {
    if (!started) queuedAudio.set(input.session, (queuedAudio.get(input.session) ?? 1) - 1);
    console.error('[fact-checker] transcription', e);
    setLang((await settings.getValue()).lang);
    halt(provider, e, input.session);
    await put(errorCard(input, '', friendlyError(e), providerMessage(e)));
  }
}

// Native panel: Firefox sidebar or Chrome side panel. Must run synchronously
// inside the user-gesture handler (menu or toolbar click).
function openPanel(tab?: Browser.tabs.Tab) {
  if (import.meta.env.FIREFOX) return (browser as any).sidebarAction.open();
  if (tab?.windowId !== undefined) return browser.sidePanel.open({ windowId: tab.windowId });
}

// activeTab (granted by the menu click or the shortcut) lets us inject into just this page.
function checkVideoIn(tabId?: number) {
  if (tabId === undefined) return;
  browser.scripting.executeScript({ target: { tabId }, files: ['/content-scripts/video-page.js'] }).catch((e) => console.error('[fact-checker]', e));
}

// Firefox doesn't persist menus across restarts, Chrome rejects duplicate ids: recreate on every start and language change.
async function createMenus() {
  setLang((await settings.getValue()).lang);
  await browser.contextMenus.removeAll();
  browser.contextMenus.create({ id: 'fact-check', title: t('menuCheckSelection'), contexts: ['selection'] });
  browser.contextMenus.create({ id: 'fact-check-video', title: t('menuCheckVideo'), contexts: ['page', 'video'] });
}

export default defineBackground(() => {
  createMenus().then(() => failInterrupted(t('errInterrupted')));
  settings.watch((next, prev) => {
    halted.clear(); // keys or provider changed: let the next chunk try again
    if (next.lang !== prev?.lang) createMenus();
  });

  // Dev reloads and updates also fire "install"-like events: only onboard when no key is saved yet.
  browser.runtime.onInstalled.addListener(async () => {
    const s = await settings.getValue();
    if (!Object.values(s.keys).some(Boolean)) browser.runtime.openOptionsPage();
  });

  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === 'fact-check-video') return checkVideoIn(tab?.id);
    if (info.menuItemId !== 'fact-check' || !info.selectionText) return;
    openPanel(tab);
    const url = tab?.url ?? '';
    runCheck({ text: info.selectionText, source: 'selection', url, title: tab?.title ?? '', session: url });
  });

  browser.commands.onCommand.addListener(async (command, tab) => {
    if (command !== 'check-video') return;
    checkVideoIn((tab ?? (await browser.tabs.query({ active: true, currentWindow: true }))[0])?.id);
  });

  if (import.meta.env.FIREFOX) {
    (browser as any).browserAction.onClicked.addListener(() => (browser as any).sidebarAction.toggle());
  } else {
    browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  }

  browser.runtime.onMessage.addListener((msg: any, _sender, sendResponse) => {
    if (msg?.type === 'check') runCheck(msg.input);
    if (msg?.type === 'checkAudio') runAudioCheck(msg.audio, msg.mime, msg.input);
    if (msg?.type === 'openOptions') browser.runtime.openOptionsPage();
    if (msg?.type === 'history') {
      (ops as any)[msg.op](...msg.args).then(sendResponse, () => sendResponse(undefined));
      return true; // keep the channel open for the async answer
    }
  });
});
