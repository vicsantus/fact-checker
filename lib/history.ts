import { browser } from 'wxt/browser';
import type { CheckInput, Claim, Verdict } from './factcheck';
import type { Source } from './providers';

export interface Check extends Omit<CheckInput, 'text'> {
  id: string;
  ts: number;
  site: string;
  excerpt: string;
  status: 'pending' | 'done' | 'error';
  claims: Claim[];
  sources: Source[];
  error?: string;
  errorDetail?: string; // the provider's own message, shown under the friendly one
  waitUntil?: number; // pending check paused because the AI asked to wait
}

export interface Query {
  text?: string;
  verdict?: Verdict | '';
  source?: CheckInput['source'] | '';
  offset?: number;
  limit?: number;
}

// IndexedDB lives in the background only. Pages talk to it through messages:
// the panel iframe inside YouTube is a third-party frame, and browsers may
// partition its storage away from the extension's real database.

const STORE = 'checks';
let db: Promise<IDBDatabase> | undefined;

function open() {
  return (db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('fact-checker', 1);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore(STORE, { keyPath: 'id' });
      store.createIndex('ts', 'ts');
      store.createIndex('session', ['session', 'ts']);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

const done = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const store = async (mode: IDBTransactionMode) => (await open()).transaction(STORE, mode).objectStore(STORE);

// Walks newest first, keeping matches until `limit` after skipping `offset`.
async function scan(match: (c: Check) => boolean, offset: number, limit: number, session?: string): Promise<Check[]> {
  const s = await store('readonly');
  const req = session
    ? s.index('session').openCursor(IDBKeyRange.bound([session, 0], [session, Infinity]), 'prev')
    : s.index('ts').openCursor(null, 'prev');
  const out: Check[] = [];
  let skipped = 0;
  return new Promise((resolve, reject) => {
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor || out.length >= limit) return resolve(out);
      if (match(cursor.value)) {
        if (skipped < offset) skipped++;
        else out.push(cursor.value);
      }
      cursor.continue();
    };
  });
}

const notify = () => browser.runtime.sendMessage({ type: 'checksChanged' }).catch(() => {}); // no page open: fine

export async function put(c: Check) {
  await done((await store('readwrite')).put(c));
  notify();
}

const recent = (limit: number, session?: string) => scan(() => true, 0, limit, session);

function query({ text = '', verdict = '', source = '', offset = 0, limit = 50 }: Query) {
  const needle = text.toLowerCase();
  return scan(
    (c) =>
      (!source || c.source === source) &&
      (!verdict || c.claims.some((x) => x.verdict === verdict)) &&
      (!needle ||
        [c.excerpt, c.title, ...c.claims.flatMap((x) => [x.claim, x.explanation])].some((s) => s.toLowerCase().includes(needle))),
    offset,
    limit,
  );
}

const all = () => scan(() => true, 0, Infinity);

async function remove(id: string) {
  await done((await store('readwrite')).delete(id));
  notify();
}

async function clear(session?: string) {
  if (session) for (const c of await recent(Infinity, session)) await done((await store('readwrite')).delete(c.id));
  else await done((await store('readwrite')).clear());
  notify();
}

// Nothing is in flight when the background starts, so a "pending" check left
// over was cut off (browser closed, service worker restarted) and never ends.
export async function failInterrupted(error: string) {
  for (const c of await scan((c) => c.status === 'pending', 0, Infinity)) await put({ ...c, status: 'error', error, waitUntil: undefined });
}

export const ops = { recent, query, all, remove, clear };
type Ops = typeof ops;

export function ask<K extends keyof Ops>(op: K, ...args: Parameters<Ops[K]>): ReturnType<Ops[K]> {
  return browser.runtime.sendMessage({ type: 'history', op, args }) as ReturnType<Ops[K]>;
}

export const onChecksChanged = (fn: () => void) =>
  browser.runtime.onMessage.addListener((msg: any) => {
    if (msg?.type === 'checksChanged') fn();
  });
