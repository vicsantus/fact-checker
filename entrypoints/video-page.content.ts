import { checkNow } from '@/lib/video-session';

// Injected on demand (right-click menu or Alt+Shift+F) through activeTab, so the
// extension never needs access to every site. Covers Instagram, Facebook,
// TikTok, X, news sites and anything else with an HTML5 <video>.

const visibleArea = (v: HTMLVideoElement) => {
  const r = v.getBoundingClientRect();
  return Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
};

// Feeds swap videos as you scroll, so this is re-evaluated on every read.
const mainVideo = () =>
  [...document.querySelectorAll('video')]
    .filter((v) => v.readyState > 0 && visibleArea(v) > 0)
    .sort((a, b) => Number(a.paused) - Number(b.paused) || visibleArea(b) - visibleArea(a))[0];

export default defineContentScript({
  registration: 'runtime',
  main() {
    if (document.getElementById('fact-checker-root')) return; // already checking this page
    // Text tracks first (free and exact); the engine falls back to the audio after 5s without a caption source.
    checkNow({ session: () => location.href.replace(/#.*/, ''), video: mainVideo });
  },
});
