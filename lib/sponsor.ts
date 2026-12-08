import { storage } from 'wxt/utils/storage';
import { h, safeUrl } from './dom';
import { lang, t, type Lang } from './i18n';

// Sponsorship is plain data fetched from a JSON you host (see sponsor.example.json):
// no ad-network scripts, which the extension stores don't allow.
// Fill these in to turn the sponsor card and the donate button on; empty = hidden.
export const SPONSOR_URL = ''; // e.g. 'https://<you>.github.io/fact-checker/sponsor.json'
export const DONATE_URL = ''; // e.g. Ko-fi, GitHub Sponsors or a PIX page

export interface Ad {
  text: Partial<Record<Lang, string>>;
  url: string;
  image?: string;
}

export interface SponsorData {
  ads: Ad[];
  donateUrl?: string;
}

const DAY = 24 * 60 * 60 * 1000;
const cache = storage.defineItem<{ at: number; data: SponsorData } | null>('local:sponsor', { fallback: null });

// Untrusted remote JSON: keep only well-formed ads with https links.
export function sanitize(raw: any, fallbackDonate = DONATE_URL): SponsorData {
  const ads = (Array.isArray(raw?.ads) ? raw.ads : [])
    .filter((a: any) => a && typeof a.text === 'object' && safeUrl(String(a.url)))
    .map((a: any) => ({
      text: Object.fromEntries(Object.entries(a.text).filter(([, v]) => typeof v === 'string')),
      url: String(a.url),
      image: typeof a.image === 'string' && a.image.startsWith('https://') ? a.image : undefined,
    }));
  const donate = typeof raw?.donateUrl === 'string' && safeUrl(raw.donateUrl) ? raw.donateUrl : fallbackDonate;
  return { ads, donateUrl: donate || undefined };
}

export async function loadSponsor(): Promise<SponsorData> {
  const cached = await cache.getValue();
  if (cached && Date.now() - cached.at < DAY) return cached.data;
  if (!SPONSOR_URL) return sanitize(null);
  try {
    const data = sanitize(await (await fetch(SPONSOR_URL, { signal: AbortSignal.timeout(5000) })).json());
    await cache.setValue({ at: Date.now(), data });
    return data;
  } catch {
    return cached?.data ?? sanitize(null);
  }
}

export function pickAd(data: SponsorData, l: Lang): { text: string; url: string; image?: string } | undefined {
  const usable = data.ads.filter((a) => a.text[l] || a.text.en);
  const ad = usable[Math.floor(Math.random() * usable.length)];
  return ad && { text: (ad.text[l] || ad.text.en)!, url: ad.url, image: ad.image };
}

export const donateLink = (data: SponsorData) =>
  data.donateUrl
    ? h('a', { class: 'donate', href: data.donateUrl, target: '_blank', rel: 'noopener noreferrer' }, t('donate'))
    : null;

export function sponsorCard(data: SponsorData) {
  const ad = pickAd(data, lang());
  if (!ad) return null;
  return h('aside', { class: 'sponsor' },
    h('span', { class: 'sponsor-label' }, t('sponsored')),
    h('a', { href: ad.url, target: '_blank', rel: 'sponsored noopener noreferrer' },
      ad.image && h('img', { src: ad.image, alt: '' }),
      h('span', {}, ad.text),
    ),
  );
}
