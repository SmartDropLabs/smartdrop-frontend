import { rpc } from '@stellar/stellar-sdk';

/**
 * One `rpc.Server` per RPC URL, shared by every caller (#754).
 *
 * `soroban.ts` and `useSorobanEvents.ts` each used to construct their own
 * client for the same endpoint, so the app held two independent clients (and
 * their HTTP agents / keep-alive connections) for one RPC URL. Both now resolve
 * through this pool and get the same instance.
 */
const pool = new Map<string, rpc.Server>();

/** Failure counter + cooldown so a repeatedly failing endpoint is skipped briefly. */
const health = new Map<string, { failures: number; cooldownUntil: number }>();

export const RPC_FAILURE_THRESHOLD = 3;
export const RPC_COOLDOWN_MS = 30_000;

export function getRpcServer(url: string): rpc.Server {
  let server = pool.get(url);
  if (!server) {
    server = new rpc.Server(url);
    pool.set(url, server);
  }
  return server;
}

/** Record a failed call to `url`; after `RPC_FAILURE_THRESHOLD` failures, cool down. */
export function reportRpcFailure(url: string, now: number = Date.now()): void {
  const entry = health.get(url) ?? { failures: 0, cooldownUntil: 0 };
  entry.failures += 1;
  if (entry.failures >= RPC_FAILURE_THRESHOLD) {
    entry.cooldownUntil = now + RPC_COOLDOWN_MS;
    entry.failures = 0;
    pool.delete(url);
  }
  health.set(url, entry);
}

/** Clear failure state after a successful call. */
export function reportRpcSuccess(url: string): void {
  health.delete(url);
}

/** False while `url` is in its post-failure cooldown. */
export function isRpcHealthy(url: string, now: number = Date.now()): boolean {
  const entry = health.get(url);
  if (!entry) return true;
  return entry.cooldownUntil <= now;
}

/** First healthy endpoint from `urls`, or null if every one is cooling down. */
export function getHealthyRpcServer(urls: string[], now: number = Date.now()): rpc.Server | null {
  for (const url of urls) {
    if (isRpcHealthy(url, now)) return getRpcServer(url);
  }
  return null;
}

/** Test seam: forget every pooled client and failure state. */
export function resetRpcPool(): void {
  pool.clear();
  health.clear();
}
