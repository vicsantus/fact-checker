import '@/assets/style.css';
import './style.css';
import { h } from '@/lib/dom';
import { LANGS, dict, localize, setLang, t, type LangSetting } from '@/lib/i18n';
import {
  PROVIDERS,
  cleanKey,
  detectProvider,
  friendlyError,
  isKeyError,
  providerMessage,
  testConnection,
  type ProviderId,
  type Settings,
} from '@/lib/providers';
import { donateLink, loadSponsor, sponsorCard } from '@/lib/sponsor';
import { settings } from '@/lib/storage';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const providersEl = $('providers');
const keyEl = $<HTMLInputElement>('key');
const geminiKeyEl = $<HTMLInputElement>('gemini-key');
const modelEl = $<HTMLInputElement>('model');
const saveEl = $<HTMLButtonElement>('save');
const statusEl = $('status');

// Nothing is written until "Save": picking a card only changes what's on screen.
let saved: Settings;
let selected: ProviderId;

function setStatus(text: string, kind: 'ok' | 'bad' | 'warn' | '' = '', detail?: string) {
  statusEl.replaceChildren(text, detail ? h('small', { class: 'error-detail' }, detail) : '');
  statusEl.className = kind;
}

const transcribesAudio = (id: ProviderId) => id === 'gemini' || id === 'openai';

function select(id: ProviderId) {
  selected = id;
  const p = PROVIDERS[id];
  for (const input of providersEl.querySelectorAll('input')) input.checked = input.value === id;
  $('tutorial').replaceChildren(
    h('p', { class: p.recommended ? 'badge free' : 'badge paid' }, t(p.recommended ? 'badgeGemini' : 'badgePaid')),
    ...p.warnings.map((w) => h('p', { class: 'warning' }, `⚠️ ${t(w)}`)),
    h('ol', {}, ...dict().tutorial[id].map((step) => h('li', {}, step))),
    h('a', { class: 'primary', href: p.keyUrl, target: '_blank', rel: 'noopener' }, t('openKeyPage')),
  );
  keyEl.value = saved.keys[id] ?? '';
  modelEl.value = saved.models[id] ?? '';
  modelEl.placeholder = p.model;
  $('models').replaceChildren();
  $('audio-same').hidden = !transcribesAudio(id);
  $('audio-key').hidden = transcribesAudio(id);
  setStatus(keyEl.value ? t('keySaved', p.name) : '');
}

async function closeTab() {
  const tab = await browser.tabs.getCurrent();
  if (tab?.id !== undefined) browser.tabs.remove(tab.id);
  else window.close();
}

async function removeKey() {
  const next: Settings = { ...saved, keys: { ...saved.keys } };
  delete next.keys[selected];
  await settings.setValue(next);
  saved = next;
  setStatus(t('keyRemoved', PROVIDERS[selected].name), 'ok');
}

async function save(e: SubmitEvent) {
  e.preventDefault();
  const key = cleanKey(keyEl.value);
  keyEl.value = key;
  // An emptied field is how a key is taken out (privacy, shared computer).
  if (!key) return saved.keys[selected] ? removeKey() : keyEl.focus();

  // Laypeople often pick one AI and paste another's key: switch for them.
  const detected = detectProvider(key);
  let note = '';
  if (detected && detected !== selected) {
    select(detected);
    keyEl.value = key;
    note = t('keyDetected', PROVIDERS[detected].name);
  } else if (!detected && PROVIDERS[selected].keyPrefix) {
    note = t('keyMismatch', PROVIDERS[selected].name, PROVIDERS[selected].keyPrefix!);
  }

  const geminiKey = transcribesAudio(selected) ? undefined : cleanKey(geminiKeyEl.value);
  const next: Settings = {
    ...saved,
    provider: selected,
    keys: { ...saved.keys, [selected]: key },
    models: { ...saved.models, [selected]: modelEl.value.trim() },
  };
  // The audio-only Gemini field: filled sets it, emptied removes it.
  if (geminiKey) next.keys.gemini = geminiKey;
  else if (geminiKey === '') delete next.keys.gemini;

  saveEl.disabled = true;
  setStatus(note + t('saving'), 'warn');
  try {
    const models = await testConnection(next);
    if (geminiKey) await testConnection({ ...next, provider: 'gemini' });
    $('models').replaceChildren(...models.map((m) => h('option', { value: m })));
    await settings.setValue(next);
    saved = next;
    setStatus(note + t('ready'), 'ok');
    setTimeout(closeTab, 2500);
  } catch (err) {
    // A wrong key is never stored; anything else (network, rate limit, outage) may be temporary.
    if (isKeyError(err)) setStatus(`${note}❌ ${friendlyError(err)}`, 'bad', providerMessage(err));
    else {
      await settings.setValue(next);
      saved = next;
      setStatus(note + t('savedButTestFailed', friendlyError(err)), 'warn', providerMessage(err));
    }
    saveEl.disabled = false;
  }
}

async function main() {
  saved = await settings.getValue();
  setLang(saved.lang);
  localize();
  document.title = t('optTitle');

  const langEl = $<HTMLSelectElement>('lang');
  langEl.append(
    h('option', { value: 'auto' }, t('optAuto')),
    ...Object.entries(LANGS).map(([code, name]) => h('option', { value: code }, name)),
  );
  langEl.value = saved.lang;
  langEl.addEventListener('change', async () => {
    await settings.setValue({ ...(await settings.getValue()), lang: langEl.value as LangSetting });
    location.reload();
  });

  providersEl.append(
    ...(Object.keys(PROVIDERS) as ProviderId[]).map((id) =>
      h('label', { class: 'provider' },
        h('input', { type: 'radio', name: 'provider', value: id, onChange: () => select(id) }),
        h('strong', {}, PROVIDERS[id].name),
        h('small', {}, t(PROVIDERS[id].recommended ? 'recommended' : 'paid')),
      ),
    ),
  );

  geminiKeyEl.value = saved.keys.gemini ?? '';
  $<HTMLInputElement>('show').addEventListener('change', (e) => {
    const type = (e.target as HTMLInputElement).checked ? 'text' : 'password';
    keyEl.type = type;
    geminiKeyEl.type = type;
  });
  $<HTMLFormElement>('form').addEventListener('submit', save);

  const sponsor = await loadSponsor();
  $('foot').append(...[donateLink(sponsor), sponsorCard(sponsor)].filter((x) => x !== null));

  select(saved.provider);
}

main();
