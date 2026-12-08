import { t, type LangSetting } from './i18n';

// Only providers whose API can search the web are listed: a fact check without
// fresh sources is just the model's memory.

export type ProviderId = 'gemini' | 'anthropic' | 'openai' | 'xai' | 'perplexity' | 'mistral' | 'openrouter';
type Format = 'gemini' | 'anthropic' | 'responses' | 'chat' | 'mistral';

export interface Provider {
  name: string;
  format: Format;
  url: string; // generation endpoint
  modelsUrl?: string; // GET list of models; also proves the key works
  keyCheckUrl?: string; // when modelsUrl is public and doesn't validate the key
  model: string;
  keyUrl: string;
  keyPrefix?: string;
  recommended?: true; // shown first in onboarding
  warnings: ('warnOnce' | 'warnPaidApp')[];
}

export const PROVIDERS: Record<ProviderId, Provider> = {
  gemini: {
    name: 'Google Gemini',
    format: 'gemini',
    url: 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
    modelsUrl: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
    // Google Search grounding on Gemini 3.x needs a billed project (the free tier has
    // 0 search quota); the tutorial walks the user through turning billing on.
    model: 'gemini-3.6-flash',
    keyUrl: 'https://aistudio.google.com/apikey',
    keyPrefix: 'AIza',
    recommended: true,
    warnings: ['warnPaidApp'],
  },
  anthropic: {
    name: 'Anthropic Claude',
    format: 'anthropic',
    url: 'https://api.anthropic.com/v1/messages',
    modelsUrl: 'https://api.anthropic.com/v1/models?limit=1000',
    model: 'claude-sonnet-5-5',
    keyUrl: 'https://platform.claude.com/settings/keys',
    keyPrefix: 'sk-ant-',
    warnings: ['warnOnce', 'warnPaidApp'],
  },
  openai: {
    name: 'OpenAI ChatGPT',
    format: 'responses',
    url: 'https://api.openai.com/v1/responses',
    modelsUrl: 'https://api.openai.com/v1/models',
    model: 'gpt-5.5',
    keyUrl: 'https://platform.openai.com/api-keys',
    keyPrefix: 'sk-',
    warnings: ['warnOnce', 'warnPaidApp'],
  },
  xai: {
    name: 'xAI Grok',
    format: 'responses',
    url: 'https://api.x.ai/v1/responses',
    modelsUrl: 'https://api.x.ai/v1/models',
    model: 'grok-4.7',
    keyUrl: 'https://console.x.ai',
    keyPrefix: 'xai-',
    warnings: ['warnOnce', 'warnPaidApp'],
  },
  perplexity: {
    name: 'Perplexity',
    format: 'chat',
    url: 'https://api.perplexity.ai/v1/sonar',
    model: 'sonar',
    keyUrl: 'https://www.perplexity.ai/account/api/keys',
    keyPrefix: 'pplx-',
    warnings: ['warnPaidApp'],
  },
  mistral: {
    name: 'Mistral',
    format: 'mistral',
    url: 'https://api.mistral.ai/v1/conversations',
    modelsUrl: 'https://api.mistral.ai/v1/models',
    model: 'mistral-medium-latest',
    keyUrl: 'https://console.mistral.ai/api-keys',
    warnings: ['warnOnce'],
  },
  openrouter: {
    name: 'OpenRouter (DeepSeek, Llama, Qwen e outros)',
    format: 'chat',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    modelsUrl: 'https://openrouter.ai/api/v1/models',
    keyCheckUrl: 'https://openrouter.ai/api/v1/key',
    model: 'openrouter/auto',
    keyUrl: 'https://openrouter.ai/settings/keys',
    keyPrefix: 'sk-or-',
    warnings: ['warnOnce'],
  },
};

export interface Settings {
  lang: LangSetting;
  provider: ProviderId;
  keys: Partial<Record<ProviderId, string>>;
  models: Partial<Record<ProviderId, string>>;
}

export interface Source {
  url: string;
  title?: string;
}

export class HttpError extends Error {
  constructor(public status: number, public detail: string, public retryAfter: string | null = null) {
    super(`HTTP ${status}`);
  }
}

export const cleanKey = (raw: string) => raw.replace(/\s+/g, '').replace(/^["']|["']$/g, '');

// Longest prefixes first so "sk-ant-" isn't mistaken for OpenAI's "sk-".
export function detectProvider(key: string): ProviderId | undefined {
  return (Object.keys(PROVIDERS) as ProviderId[])
    .filter((id) => PROVIDERS[id].keyPrefix && key.startsWith(PROVIDERS[id].keyPrefix!))
    .sort((a, b) => PROVIDERS[b].keyPrefix!.length - PROVIDERS[a].keyPrefix!.length)[0];
}

function headers(p: Provider, key: string): Record<string, string> {
  const h: Record<string, string> = { 'content-type': 'application/json' };
  if (p.format === 'gemini') h['x-goog-api-key'] = key;
  else if (p.format === 'anthropic') {
    h['x-api-key'] = key;
    h['anthropic-version'] = '2023-06-01';
    h['anthropic-dangerous-direct-browser-access'] = 'true';
  } else h.authorization = `Bearer ${key}`;
  return h;
}

// How long a 429 asks us to wait, from the retry-after header or Google's RetryInfo.
// undefined when there is nothing to wait for (quota of 0 never refills).
export function retryDelayMs(retryAfter: string | null, body: string): number | undefined {
  if (/limit: 0\b/.test(body)) return undefined;
  if (retryAfter && /^\d+$/.test(retryAfter)) return Number(retryAfter) * 1000;
  const google = body.match(/"retryDelay":\s*"(\d+(?:\.\d+)?)s"/);
  return google ? Math.ceil(Number(google[1]) * 1000) : undefined;
}

// Retry policy for the background queue (lib/queue.ts): how long to wait before
// trying a failed call again, or undefined when retrying can't help.
export function retryAfterMs(e: unknown, attempt: number): number | undefined {
  const backoff = Math.min(15_000 * 2 ** attempt, 120_000);
  if (e instanceof HttpError) {
    if (e.status === 429) {
      // A quota of 0, a spent daily quota or no credit won't come back in a few minutes.
      if (attempt >= 3 || /PerDay/i.test(e.detail) || isCreditError(e)) return undefined;
      if (/limit: 0\b/.test(e.detail)) return undefined;
      const asked = retryDelayMs(e.retryAfter, e.detail);
      return asked === undefined ? backoff : asked <= 300_000 ? asked : undefined;
    }
    return e.status >= 500 && attempt < 2 ? backoff : undefined;
  }
  return e instanceof TypeError && attempt < 2 ? backoff : undefined; // network hiccup
}

// Plain call: retries live in the background queue, never here, so 429s can't multiply.
async function request(url: string, p: Provider, key: string, body?: unknown): Promise<any> {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: headers(p, key),
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(180_000), // web search turns can take a while
  });
  if (!res.ok) throw new HttpError(res.status, (await res.text()).slice(0, 2000), res.headers.get('retry-after'));
  return res.json();
}

interface AIResult {
  text: string;
  sources: Source[];
}

export async function callAI(s: Settings, prompt: string): Promise<AIResult> {
  const p = PROVIDERS[s.provider];
  const key = s.keys[s.provider];
  if (!key) throw new Error('NO_KEY');
  const model = s.models[s.provider] || p.model;
  const call = (body: unknown) => request(p.url.replace('{model}', model), p, key, body);

  switch (p.format) {
    case 'gemini': {
      const r = await call({ contents: [{ parts: [{ text: prompt }] }], tools: [{ google_search: {} }] });
      const c = r.candidates?.[0];
      return {
        text: (c?.content?.parts ?? []).map((x: any) => x.text ?? '').join(''),
        sources: (c?.groundingMetadata?.groundingChunks ?? []).flatMap((g: any) =>
          g.web?.uri ? [{ url: g.web.uri, title: g.web.title }] : [],
        ),
      };
    }
    case 'anthropic': {
      const messages: any[] = [{ role: 'user', content: prompt }];
      let r: any;
      // Long search turns come back as pause_turn and must be resent to continue.
      for (let i = 0; i < 3; i++) {
        r = await call({
          model,
          max_tokens: 4096,
          messages,
          tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }],
        });
        if (r.stop_reason !== 'pause_turn') break;
        messages.push({ role: 'assistant', content: r.content });
      }
      const blocks: any[] = r.content ?? [];
      return {
        text: blocks.filter((b) => b.type === 'text').map((b) => b.text).join(''),
        sources: blocks.flatMap((b) => b.citations ?? []).map((c: any) => ({ url: c.url, title: c.title })),
      };
    }
    case 'responses': {
      const r = await call({ model, input: prompt, tools: [{ type: 'web_search' }] });
      const parts = (r.output ?? []).filter((o: any) => o.type === 'message').flatMap((o: any) => o.content ?? []);
      return {
        text: parts.map((c: any) => c.text ?? '').join(''),
        sources: parts.flatMap((c: any) => c.annotations ?? []).filter((a: any) => a.url),
      };
    }
    case 'chat': {
      const r = await call({
        model,
        messages: [{ role: 'user', content: prompt }],
        ...(s.provider === 'openrouter' && { plugins: [{ id: 'web' }] }),
      });
      const msg = r.choices?.[0]?.message ?? {};
      return {
        text: msg.content ?? '',
        sources: [
          ...(msg.annotations ?? []).map((a: any) => a.url_citation).filter(Boolean),
          ...(r.search_results ?? []),
          ...(r.citations ?? []).map((url: string) => ({ url })),
        ],
      };
    }
    case 'mistral': {
      const r = await call({ model, inputs: prompt, tools: [{ type: 'web_search' }], store: false });
      const chunks = (r.outputs ?? [])
        .filter((o: any) => o.type === 'message.output')
        .flatMap((o: any) => (typeof o.content === 'string' ? [{ type: 'text', text: o.content }] : o.content ?? []));
      return {
        text: chunks.filter((c: any) => c.type === 'text').map((c: any) => c.text).join(''),
        sources: chunks.filter((c: any) => c.type === 'tool_reference' && c.url),
      };
    }
  }
}

// Validates the key and returns the model ids for the "advanced" datalist.
export async function testConnection(s: Settings): Promise<string[]> {
  const p = PROVIDERS[s.provider];
  const key = s.keys[s.provider];
  if (!key) throw new Error('NO_KEY');
  if (p.keyCheckUrl) await request(p.keyCheckUrl, p, key);
  if (!p.modelsUrl) {
    await callAI(s, 'Reply with just: OK');
    return [];
  }
  const r = await request(p.modelsUrl, p, key);
  return (r.data ?? r.models ?? []).map((m: any) => String(m.id ?? m.name).replace(/^models\//, '')).sort();
}

// Transcription only needs a provider that accepts audio; it may differ from
// the one picked for checking. Gemini first because transcription works on its free tier.
export function transcriberFor(s: Settings): 'gemini' | 'openai' | undefined {
  if (s.provider === 'openai' && s.keys.openai) return 'openai';
  return s.keys.gemini ? 'gemini' : s.keys.openai ? 'openai' : undefined;
}

// Cheapest stable model with audio input; it needs no search, so it works on Gemini's free tier.
const TRANSCRIBE_MODEL = 'gemini-3.5-flash-lite';

// Audio arrives as base64 because runtime messages must be JSON in Chrome.
export async function transcribe(s: Settings, base64: string, mime: string): Promise<string> {
  const id = transcriberFor(s);
  if (!id) throw new Error('NO_KEY');
  const key = s.keys[id]!;
  if (id === 'gemini') {
    const p = PROVIDERS.gemini;
    const r = await request(p.url.replace('{model}', TRANSCRIBE_MODEL), p, key, {
      contents: [
        {
          parts: [
            { inline_data: { mime_type: mime, data: base64 } },
            { text: 'Transcribe the speech in this audio verbatim, in its original language. Output only the transcript. If there is no speech, output nothing.' },
          ],
        },
      ],
    });
    return (r.candidates?.[0]?.content?.parts ?? []).map((x: any) => x.text ?? '').join('').trim();
  }
  const form = new FormData();
  form.append('file', new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: mime }), 'audio.webm');
  form.append('model', 'gpt-transcribe');
  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}` },
    body: form,
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new HttpError(res.status, (await res.text()).slice(0, 2000), res.headers.get('retry-after'));
  return String((await res.json()).text ?? '').trim();
}

const isCreditError = (e: HttpError) => /insufficient_quota|credit balance|insufficient (credit|funds|balance)/i.test(e.detail);

// Google answers 400 (not 401) for a bad key.
export const isKeyError = (e: unknown) =>
  e instanceof HttpError && !isCreditError(e) && (e.status === 401 || e.status === 403 || (e.status === 400 && /api[_ ]?key/i.test(e.detail)));

// Errors the user has to fix (key, billing, credit, model) or that last the whole day:
// sending the next video chunk would fail the same way.
export function isFatalError(e: unknown): boolean {
  if (e instanceof Error && e.message === 'NO_KEY') return true;
  if (!(e instanceof HttpError)) return false;
  if (isKeyError(e) || isCreditError(e) || e.status === 402 || e.status === 404) return true;
  return e.status === 429 && (/limit: 0\b/.test(e.detail) || /PerDay/i.test(e.detail));
}

// Order matters: Google's "limit: 0" and per-minute messages also mention "billing".
export function friendlyError(e: unknown): string {
  if (e instanceof HttpError) {
    const d = e.detail;
    if (isCreditError(e)) return t('errCredit');
    if (isKeyError(e)) return t('errKey');
    if (e.status === 402) return t('errCredit');
    if (e.status === 404) return t('errModel');
    if (e.status === 429) {
      if (/limit: 0\b/.test(d)) return t('errNeedsBilling');
      if (/PerDay/i.test(d)) return t('errDailyLimit');
      return t('errRate');
    }
    if (e.status >= 500) return t('errDown');
    return t('errHttp', e.status);
  }
  if (e instanceof Error) {
    if (e.message === 'NO_KEY') return t('errNoKey');
    if (e.name === 'TimeoutError' || e.name === 'AbortError') return t('errTimeout');
    if (e instanceof TypeError) return t('errNetwork');
    return e.message;
  }
  return String(e);
}

// The provider's own words, shown under the friendly message so the real cause is never hidden.
export function providerMessage(e: unknown): string | undefined {
  if (!(e instanceof HttpError)) return undefined;
  let msg = e.detail;
  try {
    const j = JSON.parse(e.detail);
    msg = j?.error?.message ?? j?.message ?? j?.detail ?? e.detail;
  } catch {}
  msg = String(msg).replace(/\s+/g, ' ').trim();
  return msg.length > 220 ? `${msg.slice(0, 220)}…` : msg || undefined;
}
