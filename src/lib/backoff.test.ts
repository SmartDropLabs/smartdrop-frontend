import { describe, expect, it } from "vitest";
import { BACKOFF_JITTER_RATIO, DEFAULT_MAX_BACKOFF_MS, jitteredBackoff } from "./backoff";

describe("jitteredBackoff (#756)", () => {
  it("doubles per attempt and caps at maxMs before jitter", () => {
    const noJitter = () => 0;
    expect(jitteredBackoff(0, { maxMs: 30_000 }, noJitter)).toBe(1000);
    expect(jitteredBackoff(3, { maxMs: 30_000 }, noJitter)).toBe(8000);
    expect(jitteredBackoff(20, { maxMs: 30_000 }, noJitter)).toBe(30_000);
  });

  it("adds at most BACKOFF_JITTER_RATIO of the delay", () => {
    const delay = jitteredBackoff(2, { maxMs: 30_000 }, () => 0.999999);
    expect(delay).toBeGreaterThan(4000);
    expect(delay).toBeLessThan(4000 * (1 + BACKOFF_JITTER_RATIO));
  });

  it("spreads two callers that fail on the same attempt", () => {
    const a = jitteredBackoff(2, { maxMs: 30_000 }, () => 0.1);
    const b = jitteredBackoff(2, { maxMs: 30_000 }, () => 0.9);
    expect(a).not.toBe(b);
  });

  it("uses DEFAULT_MAX_BACKOFF_MS when maxMs is omitted (#888)", () => {
    const noJitter = () => 0;
    // attempt 0: 1000 ms, well below 30 s cap
    expect(jitteredBackoff(0, {}, noJitter)).toBe(1000);
    // large attempt: capped at DEFAULT_MAX_BACKOFF_MS
    expect(jitteredBackoff(20, {}, noJitter)).toBe(DEFAULT_MAX_BACKOFF_MS);
  });

  it("works with no options argument at all (#888)", () => {
    const result = jitteredBackoff(0, undefined, () => 0);
    expect(result).toBe(1000);
  });
});
