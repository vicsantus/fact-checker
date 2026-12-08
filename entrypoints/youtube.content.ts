import { parseJson3, type Cue } from '@/lib/captions';
import { watchSite } from '@/lib/video-session';

// When captions are on, the player downloads the whole caption file once (a signed
// /api/timedtext URL, fmt=json3). Resource timing reveals that URL; fetching the same
// file gives the full transcript before it is spoken. If YouTube changes this, there
// is simply no transcript and the engine keeps checking minute by minute.
const captionFiles = new Map<string, string>(); // video id -> latest caption file URL
const transcripts = new Map<string, Promise<Cue[] | null>>(); // caption file URL -> cues

function watchCaptionFiles() {
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (!entry.name.includes('/api/timedtext')) continue;
      const url = new URL(entry.name);
      const id = url.searchParams.get('v');
      if (id && url.searchParams.get('fmt') === 'json3') captionFiles.set(id, entry.name);
    }
  }).observe({ type: 'resource', buffered: true });
}

function transcript(videoId: string): Promise<Cue[] | null> {
  const url = captionFiles.get(videoId);
  if (!url) return Promise.resolve(null);
  if (!transcripts.has(url))
    transcripts.set(url, fetch(url).then((r) => (r.ok ? r.json() : null)).then((json) => (json ? parseJson3(json) : null)).catch(() => null));
  return transcripts.get(url)!;
}

export default defineContentScript({
  matches: ['*://*.youtube.com/*'],
  main() {
    watchCaptionFiles();
    watchSite({
      session: () =>
        location.pathname === '/watch'
          ? new URLSearchParams(location.search).get('v')
          : (location.pathname.match(/^\/live\/([\w-]+)/)?.[1] ?? null),
      video: () => document.querySelector<HTMLVideoElement>('#movie_player video'),
      // YouTube draws its own captions instead of using text tracks. The CC button only
      // stays pressed when the video has captions; otherwise report "none" (null).
      captions: () =>
        document.querySelector('.ytp-subtitles-button')?.getAttribute('aria-pressed') === 'true'
          ? [...document.querySelectorAll('.ytp-caption-segment')].map((s) => s.textContent).join(' ')
          : null,
      transcript,
      isAd: () => !!document.querySelector('#movie_player.ad-showing'),
      enableCaptions() {
        const cc = document.querySelector<HTMLElement>('.ytp-subtitles-button');
        if (cc?.getAttribute('aria-pressed') !== 'false') return;
        cc.click();
        return () => cc.getAttribute('aria-pressed') === 'true' && cc.click();
      },
      room: () => document.querySelector('ytd-app'),
      top: 56, // masthead
      dark: () => document.documentElement.hasAttribute('dark'),
    });
  },
});
