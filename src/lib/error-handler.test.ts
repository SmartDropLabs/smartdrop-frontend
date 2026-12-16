import { describe, expect, it } from "vitest";
import { normalizeError, UnknownError } from "./error-handler";

describe("normalizeError code preservation", () => {
  it("keeps a structured code field when present", () => {
    const err = Object.assign(new Error("boom"), { code: "ENOTFOUND" });
    const normalized = normalizeError(err);
    expect(normalized.sourceCode).toBe("ENOTFOUND");
    expect(normalized.getLogContext().sourceCode).toBe("ENOTFOUND");
  });

  it("does not invent a code when absent", () => {
    const normalized = normalizeError(new Error("boom"));
    expect(normalized.sourceCode).toBeUndefined();
  });

  it("returns SmartDropError as-is with its code intact", () => {
    const err = new UnknownError("nope");
    expect(normalizeError(err)).toBe(err);
  });
});
