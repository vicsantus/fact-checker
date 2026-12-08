import { watchSite } from '@/lib/video-session';

// Twitch streams almost never carry captions, so go straight to the audio.
const NOT_CHANNELS = new Set(['', 'directory', 'search', 'settings', 'subscriptions', 'inventory', 'wallet', 'drops', 'downloads']);

export default defineContentScript({
  matches: ['*://*.twitch.tv/*'],
  main() {
    watchSite({
      session: () => {
        const first = location.pathname.split('/')[1] ?? '';
        return NOT_CHANNELS.has(first) ? null : location.pathname;
      },
      video: () => document.querySelector('video'),
      isAd: () => !!document.querySelector('[data-a-target="video-ad-label"]'),
      top: 50, // top nav
      dark: () => document.documentElement.classList.contains('tw-root--theme-dark'),
      audioFirst: true,
    });
  },
});
