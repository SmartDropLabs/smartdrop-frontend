/**
 * Fraction of the backoff delay added as random jitter (#756). Without it,
 * every client that failed at the same moment retries at the same moment
 * too — a thundering herd against a backend that is already struggling.
 */
export const BACKOFF_JITTER_RATIO = 0.1;

/** Default upper bound for exponential backoff: 30 seconds (#888). */
export const DEFAULT_MAX_BACKOFF_MS = 30_000;

/**
 * Exponential backoff (`baseMs * 2^attemptIndex`, capped at `maxMs`) plus up
 * to `BACKOFF_JITTER_RATIO` of that delay in random jitter. `random` is
 * injectable so tests can pin the jitter.
 */
// 2**53 is the largest safe integer; above this exponent the result is Infinity.
// Clamping to 52 keeps baseMs * 2**clampedIndex finite for any baseMs value.
const MAX_ATTEMPT_INDEX = 52;

export function jitteredBackoff(
  attemptIndex: number,
  { baseMs = 1000, maxMs = DEFAULT_MAX_BACKOFF_MS }: { baseMs?: number; maxMs?: number } = {},
  random: () => number = Math.random,
): number {
  const clamped = Math.min(Math.max(0, attemptIndex), MAX_ATTEMPT_INDEX);
  const delay = Math.min(baseMs * 2 ** clamped, maxMs);
  return delay + delay * BACKOFF_JITTER_RATIO * random();
}
