/**
 * Single source of truth for the Content-Security-Policy.
 *
 * Inline scripts are only allowed through a per-request nonce (server mode,
 * set by src/middleware.ts) or through sha256 hashes (static export, where
 * scripts/csp-hash-inline-scripts.mjs hashes every inline <script> in the
 * exported HTML after `next build`). 'unsafe-inline' is never used for
 * scripts.
 */

export interface CspOptions {
  /** Per-request nonce allowed to run inline scripts (server mode). */
  nonce?: string;
  /** Base64 sha256 digests of allowed inline scripts (static export). */
  scriptHashes?: readonly string[];
  /** Adds 'unsafe-eval' for Next.js dev-mode Fast Refresh. */
  isDev?: boolean;
  /**
   * frame-ancestors is only honoured as a response header, not in a <meta>
   * CSP, so it's opt-in for the header-based policy (#508).
   */
  frameAncestors?: boolean;
  /** report-uri is likewise ignored in a <meta> CSP (#589). */
  reportUri?: string;
}

export function getBackendApiOrigin(): string {
  try {
    return new URL(
      process.env.NEXT_PUBLIC_BACKEND_API_URL ?? "http://localhost:4000/api/v1"
    ).origin;
  } catch {
    return "http://localhost:4000";
  }
}

export function buildScriptSrc({
  nonce,
  scriptHashes = [],
  isDev = false,
}: Pick<CspOptions, "nonce" | "scriptHashes" | "isDev"> = {}): string {
  return [
    "script-src 'self'",
    ...(nonce ? [`'nonce-${nonce}'`] : []),
    ...scriptHashes.map((hash) => `'sha256-${hash}'`),
    ...(isDev ? ["'unsafe-eval'"] : []),
  ].join(" ");
}

// 'unsafe-inline' stays in style-src for now — Chakra UI/Emotion inject
// <style> tags at runtime with no nonce wired through, and switching that to
// a nonce-based policy needs an Emotion cache configured with this nonce
// (e.g. via @chakra-ui/next-js's CacheProvider), which isn't set up yet.
export function buildCsp(options: CspOptions = {}): string {
  return [
    // Fallback for any fetch directive not listed below; keeps unknown
    // resource types same-origin by default.
    "default-src 'self'",
    // App bundles + per-request nonce / static-export hashes for Next.js
    // inline bootstrap scripts (hydration, build manifests).
    buildScriptSrc(options),
    // Chakra UI/Emotion injects <style> tags at runtime (see note above).
    "style-src 'self' 'unsafe-inline'",
    // Stellar Horizon / Soroban RPC, stellar.expert explorer, and the
    // SmartDrop backend API used by every wallet and stats fetch.
    `connect-src 'self' https://horizon.stellar.org https://horizon-testnet.stellar.org https://soroban-testnet.stellar.org https://soroban.stellar.org https://stellar.expert ${getBackendApiOrigin()}`,
    // App images, inline data: URIs, and https: remote artwork for pools.
    "img-src 'self' data: https:",
    // Self-hosted font files bundled by Next.js.
    "font-src 'self'",
    // No third-party iframes (wallet kit is modal, not framed).
    "frame-src 'none'",
    // Clickjacking protection for the response-header policy (#508).
    ...(options.frameAncestors ? ["frame-ancestors 'none'"] : []),
    // No plugins / embeds (Flash, PDF viewers, etc.).
    "object-src 'none'",
    // Prevent <base> injection from rewriting relative URL resolution.
    "base-uri 'self'",
    // Forms may only submit back to this origin (no exfiltration posts).
    "form-action 'self'",
    // CSP violation reports for the header-based policy (#589).
    ...(options.reportUri ? [`report-uri ${options.reportUri}`] : []),
  ].join("; ");
}
