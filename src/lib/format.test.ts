import { describe, expect, it } from "vitest";
import { formatCompactUsd } from "./format";

describe("formatCompactUsd (#770)", () => {
  it.each([
    [950, "$950"],
    [1000, "$1K"],
    [12345, "$12.35K"],
    [1_000_000, "$1M"],
    [2_500_000_000, "$2.5B"],
    ["1000000", "$1M"],
  ])("formats %p as %p", (input, expected) => {
    expect(formatCompactUsd(input)).toBe(expected);
  });

  it.each([NaN, Infinity, null, undefined, "not-a-number"])(
    "renders %p as an em dash instead of $NaN",
    (input) => {
      expect(formatCompactUsd(input as number)).toBe("—");
    },
  );

  // Explicit regression table for Infinity / -Infinity (#864).
  // Number.isFinite(Infinity) and Number.isFinite(-Infinity) are both false,
  // so the guard should catch them and return "—" rather than "$Infinity".
  it.each<[number | string, string]>([
    [Infinity,                   "—"],
    [-Infinity,                  "—"],
    [Number.POSITIVE_INFINITY,   "—"],
    [Number.NEGATIVE_INFINITY,   "—"],
  ])("formatCompactUsd(%p) returns the em dash (numeric Infinity path)", (input, expected) => {
    expect(formatCompactUsd(input)).toBe(expected);
  });

  // String inputs: Number("Infinity") === Infinity, so the same guard applies.
  it.each<[string, string]>([
    ["Infinity",  "—"],
    ["-Infinity", "—"],
  ])("formatCompactUsd(%p) returns the em dash (string Infinity path)", (input, expected) => {
    expect(formatCompactUsd(input)).toBe(expected);
  });
});
