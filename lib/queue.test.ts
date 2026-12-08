import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpError, retryAfterMs } from './providers';
import { createQueue } from './queue';

const rateLimited = (retryDelay?: string) =>
  new HttpError(429, JSON.stringify({ error: { message: 'Resource exhausted', details: retryDelay ? [{ retryDelay }] : [] } }));

describe('createQueue', () => {
  beforeEach(() => vi.useFakeTimers({ now: 0 }));
  afterEach(() => vi.useRealTimers());

  it('runs one job at a time with a minimum gap between starts', async () => {
    const run = createQueue(4000, retryAfterMs);
    const starts: number[] = [];
    let running = 0;
    let maxRunning = 0;
    const job = async () => {
      starts.push(Date.now());
      maxRunning = Math.max(maxRunning, ++running);
      await new Promise((r) => setTimeout(r, 1000));
      running--;
    };
    const all = Promise.all([run(job), run(job), run(job)]);
    await vi.runAllTimersAsync();
    await all;
    expect(maxRunning).toBe(1);
    expect(starts).toEqual([0, 4000, 8000]);
  });

  it('pauses the whole queue for as long as the AI asks, then retries', async () => {
    const run = createQueue(4000, retryAfterMs);
    const starts: number[] = [];
    const waits: number[] = [];
    let calls = 0;
    const flaky = run(
      async () => {
        starts.push(Date.now());
        if (calls++ === 0) throw rateLimited('10s');
        return 'ok';
      },
      (until) => waits.push(until),
    );
    const next = run(async () => starts.push(Date.now()));
    await vi.runAllTimersAsync();
    expect(await flaky).toBe('ok');
    await next;
    expect(waits).toEqual([10_000]);
    expect(starts).toEqual([0, 10_000, 14_000]); // retry after 10s, the next job keeps the 4s gap
  });

  it('fails right away when waiting cannot help', async () => {
    const run = createQueue(4000, retryAfterMs);
    let calls = 0;
    const bad = run(async () => {
      calls++;
      throw new HttpError(401, '{}');
    });
    const assertion = expect(bad).rejects.toBeInstanceOf(HttpError);
    await vi.runAllTimersAsync();
    await assertion;
    expect(calls).toBe(1);
  });

  it('gives up after 4 attempts', async () => {
    const run = createQueue(4000, retryAfterMs);
    let calls = 0;
    const always = run(async () => {
      calls++;
      throw rateLimited();
    });
    const assertion = expect(always).rejects.toBeInstanceOf(HttpError);
    await vi.runAllTimersAsync();
    await assertion;
    expect(calls).toBe(4);
  });
});

describe('retryAfterMs', () => {
  it('waits as asked, backs off otherwise, and gives up when waiting cannot help', () => {
    expect(retryAfterMs(rateLimited('17s'), 0)).toBe(17_000);
    expect(retryAfterMs(rateLimited(), 0)).toBe(15_000);
    expect(retryAfterMs(rateLimited(), 2)).toBe(60_000);
    expect(retryAfterMs(new HttpError(429, '{}', '5'), 0)).toBe(5_000);
    expect(retryAfterMs(new HttpError(429, 'Quota exceeded, limit: 0, model: x'), 0)).toBeUndefined();
    expect(retryAfterMs(new HttpError(429, 'quota id: GenerateRequestsPerDayPerProjectPerModel'), 0)).toBeUndefined();
    expect(retryAfterMs(new HttpError(429, '{"error":{"code":"insufficient_quota"}}'), 0)).toBeUndefined();
    expect(retryAfterMs(new HttpError(503, ''), 0)).toBe(15_000);
    expect(retryAfterMs(new HttpError(503, ''), 2)).toBeUndefined();
    expect(retryAfterMs(new HttpError(401, ''), 0)).toBeUndefined();
    expect(retryAfterMs(new TypeError('Failed to fetch'), 0)).toBe(15_000);
  });
});
