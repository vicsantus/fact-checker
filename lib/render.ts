import { browser } from 'wxt/browser';
import type { Claim } from './factcheck';
import { h, safeUrl } from './dom';
import type { Check } from './history';
import { lang, t } from './i18n';
import type { Source } from './providers';

// Check cards shared by the side panel and the history page.

export const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

export const setupCard = () =>
  h('div', { class: 'card setup' },
    h('p', {}, t('setupText')),
    h('button', { class: 'primary', onClick: () => browser.runtime.openOptionsPage() }, t('setupButton')),
  );

function links(sources: Source[]) {
  const safe = sources.filter((s) => safeUrl(s.url));
  const unique = [...new Map(safe.map((s) => [s.url, s])).values()].slice(0, 6);
  return h('div', { class: 'sources' },
    ...unique.map((s) => h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', title: s.title ?? s.url }, s.title || host(s.url))),
  );
}

// Search results belong to the whole batch, not to one claim, so they're shown
// once below the claims instead of being attached to claims that cite nothing.
function claimView(c: Claim, batchHasSources: boolean) {
  return h('div', { class: `claim ${c.verdict}` },
    h('div', { class: 'verdict' }, t(`verdict_${c.verdict}`)),
    h('p', { class: 'statement' }, `“${c.claim}”`),
    c.explanation && h('p', {}, c.explanation),
    c.sources.length
      ? links(c.sources.map((url) => ({ url })))
      : !batchHasSources && h('p', { class: 'nosrc' }, t('noSources')),
  );
}

export function checkView(c: Check, onRemove?: () => void) {
  const when = new Date(c.ts).toLocaleString(lang(), { dateStyle: 'short', timeStyle: 'short' });
  const origin = c.source === 'video' ? `${t('fromVideo')} · ${c.title || c.site}` : `${t('fromSelection')} · ${c.title || c.site}`;
  const body =
    c.status === 'pending'
      ? h('p', { class: 'muted pending' },
          c.waitUntil ? t('waitingRate', new Date(c.waitUntil).toLocaleTimeString(lang())) : t('checking'))
      : c.status === 'error'
        ? h('div', {},
            h('p', { class: 'error' }, t('failed', c.error ?? '')),
            c.errorDetail && h('p', { class: 'error-detail muted' }, c.errorDetail),
          )
        : c.claims.length
          ? h('div', {},
              ...c.claims.map((x) => claimView(x, c.sources.length > 0)),
              c.sources.length > 0 && h('div', { class: 'consulted muted' }, t('consulted'), links(c.sources)),
            )
          : h('p', { class: 'muted' }, t('noClaims'));
  return h('section', { class: 'check' },
    h('div', { class: 'meta muted' },
      h('a', { href: safeUrl(c.url) ?? '#', target: '_blank', rel: 'noopener noreferrer' }, origin),
      ` · ${when}`,
      onRemove && h('button', { class: 'link', onClick: onRemove }, t('remove')),
    ),
    c.source === 'selection' && h('blockquote', {}, c.excerpt),
    body,
  );
}
