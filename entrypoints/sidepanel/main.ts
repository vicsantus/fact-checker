import '@/assets/style.css';
import './style.css';
import { h } from '@/lib/dom';
import { ask, onChecksChanged } from '@/lib/history';
import { localize, setLang, t } from '@/lib/i18n';
import { checkView, setupCard } from '@/lib/render';
import { donateLink, loadSponsor, sponsorCard } from '@/lib/sponsor';
import { settings } from '@/lib/storage';

// Two modes: the browser's native sidebar, or an iframe inside a video page
// (?session=…), where we show only that video's checks and no sponsorship.
const params = new URLSearchParams(location.search);
const session = params.get('session') ?? undefined;
if (params.get('theme')) document.documentElement.dataset.theme = params.get('theme')!;

const list = document.getElementById('list')!;

async function render() {
  const [checks, s] = await Promise.all([ask('recent', 50, session), settings.getValue()]);
  list.replaceChildren(
    ...(s.keys[s.provider] ? [] : [setupCard()]),
    ...(checks.length ? checks.map((c) => checkView(c)) : [h('p', { class: 'muted empty' }, t(session ? 'emptyVideo' : 'emptyPanel'))]),
  );
}

async function main() {
  const s = await settings.getValue();
  setLang(s.lang);
  localize();
  if (session) document.querySelector('#top strong')!.remove(); // the page panel already has a title bar

  document.getElementById('settings')!.addEventListener('click', () => browser.runtime.openOptionsPage());
  document.getElementById('history')!.addEventListener('click', () => browser.tabs.create({ url: browser.runtime.getURL('/archive.html') }));
  document.getElementById('clear')!.addEventListener('click', () => ask('clear', session).then(render));

  if (!session) {
    const sponsor = await loadSponsor();
    document.getElementById('foot')!.append(...[sponsorCard(sponsor), donateLink(sponsor)].filter((x) => x !== null));
  }

  await render();
  onChecksChanged(render);
  settings.watch((next, prev) => (next.lang !== prev?.lang ? location.reload() : render()));
}

main();
