import '@/assets/style.css';
import './style.css';
import { h } from '@/lib/dom';
import { ask, onChecksChanged, type Query } from '@/lib/history';
import { localize, setLang, t } from '@/lib/i18n';
import { checkView } from '@/lib/render';
import { donateLink, loadSponsor, sponsorCard } from '@/lib/sponsor';
import { settings } from '@/lib/storage';

const PAGE = 50;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const list = $('list');
const more = $<HTMLButtonElement>('more');
let shown = 0;

const filters = (): Query => ({
  text: $<HTMLInputElement>('q').value.trim(),
  verdict: $<HTMLSelectElement>('verdict').value as Query['verdict'],
  source: $<HTMLSelectElement>('source').value as Query['source'],
});

async function load(reset: boolean) {
  if (reset) shown = 0;
  const page = await ask('query', { ...filters(), offset: shown, limit: PAGE });
  const cards = page.map((c) => checkView(c, () => ask('remove', c.id)));
  if (reset) list.replaceChildren(...(cards.length ? cards : [h('p', { class: 'muted empty' }, t('historyEmpty'))]));
  else list.append(...cards);
  shown += page.length;
  more.hidden = page.length < PAGE;
}

async function exportJson() {
  const blob = new Blob([JSON.stringify(await ask('all'), null, 2)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `fact-checker-${new Date().toISOString().slice(0, 10)}.json` });
  a.click();
  URL.revokeObjectURL(a.href);
}

async function main() {
  setLang((await settings.getValue()).lang);
  localize();
  document.title = `${t('historyTitle')} · Fact-Checker`;

  let timer: ReturnType<typeof setTimeout>;
  $('filters').addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => load(true), 250);
  });
  $('filters').addEventListener('submit', (e) => e.preventDefault());
  more.addEventListener('click', () => load(false));
  $('export').addEventListener('click', exportJson);
  $('wipe').addEventListener('click', () => confirm(t('confirmDeleteAll')) && ask('clear'));

  const sponsor = await loadSponsor();
  $('donate').append(donateLink(sponsor) ?? '');
  $('sponsor').append(sponsorCard(sponsor) ?? '');

  await load(true);
  onChecksChanged(() => load(true));
}

main();
