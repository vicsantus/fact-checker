import { watchSite } from '@/lib/video-session';

// Vimeo exposes its captions as standard text tracks, which is the engine's default.
export default defineContentScript({
  matches: ['*://vimeo.com/*'],
  main() {
    watchSite({
      session: () => location.pathname.match(/\/(\d+)(?:\/|$)/)?.[1] ?? null,
      video: () => document.querySelector('video'),
    });
  },
});
