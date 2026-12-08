import { watchSite } from '@/lib/video-session';

export default defineContentScript({
  matches: ['*://*.youtube.com/*'],
  main() {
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
