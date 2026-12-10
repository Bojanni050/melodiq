/**
 * Two small helpers that keep background work from holding a page request
 * hostage.
 *
 * Why this exists: GET /api/tracks runs the provider poll inline, so a task
 * whose audio download stalls blocks the *whole* library response. On
 * 2026-12-10 four APIMart downloads each hit their 60 s axios timeout on every
 * poll, the request took 61 s, Plesk's proxy gave up at 60 s with a 504, and
 * the app showed an empty music page while the data was fine. The list must
 * always answer, even when a provider does not.
 *
 * `withBudget` lets the request return while the poll keeps running in the
 * background; the next poll picks up whatever it wrote. `runExclusive` makes
 * that safe: the client polls every 5 s, so without a guard every tick would
 * start another download for the same track.
 */

const inFlight = new Map<string, Promise<unknown>>();

/**
 * Runs `task` once per key. A second caller for a key that is still running
 * gets `undefined` instead of starting duplicate work.
 */
export function runExclusive<T>(key: string, task: () => Promise<T>): Promise<T | undefined> {
  const running = inFlight.get(key);
  if (running) return Promise.resolve(undefined);

  const started = task().finally(() => {
    // Only the caller that stored this promise may remove it, otherwise a
    // newer run would be forgotten by an older one finishing late.
    if (inFlight.get(key) === started) inFlight.delete(key);
  });
  inFlight.set(key, started);
  return started;
}

/**
 * Waits for `promise`, but never longer than `ms`. The promise keeps running
 * after the timeout — callers must not depend on its result for the response.
 */
export function withBudget(promise: Promise<unknown>, ms: number): Promise<void> {
  return Promise.race([
    promise.then(
      () => undefined,
      () => undefined
    ),
    new Promise<void>((resolve) => setTimeout(resolve, ms)),
  ]);
}
