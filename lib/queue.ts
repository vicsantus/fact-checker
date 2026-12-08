// Every AI call goes through one queue: rate limits are per project per minute,
// so calls running in parallel only turn into 429s. One call at a time, a
// minimum gap between starts, and when the AI asks to wait the whole queue
// waits (not just the call that got the 429).

type RetryPolicy = (error: unknown, attempt: number) => number | undefined; // ms to wait, or undefined to give up

const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

export function createQueue(gapMs: number, retryAfter: RetryPolicy) {
  let tail: Promise<unknown> = Promise.resolve();
  let nextAt = 0;

  return function run<T>(job: () => Promise<T>, onWait?: (until: number) => void): Promise<T> {
    const result = tail.then(async () => {
      for (let attempt = 0; ; attempt++) {
        await sleep(nextAt - Date.now());
        nextAt = Date.now() + gapMs;
        try {
          return await job();
        } catch (e) {
          const wait = retryAfter(e, attempt);
          if (wait === undefined) throw e;
          nextAt = Date.now() + wait;
          onWait?.(nextAt);
        }
      }
    });
    tail = result.catch(() => {});
    return result;
  };
}
