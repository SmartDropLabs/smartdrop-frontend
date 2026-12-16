import { afterEach, describe, expect, it, vi } from "vitest";
import { readJsonWithLimit, ResponseTooLargeError, safeFetch } from "./safe-fetch";

describe("readJsonWithLimit", () => {
  it("parses a response within the limit", async () => {
    const response = new Response(JSON.stringify({ ok: true }));
    await expect(readJsonWithLimit(response, 1024)).resolves.toEqual({ ok: true });
  });

  it("rejects when the declared Content-Length exceeds the limit", async () => {
    const response = new Response("{}", { headers: { "content-length": "2048" } });
    await expect(readJsonWithLimit(response, 1024)).rejects.toBeInstanceOf(ResponseTooLargeError);
  });

  it("rejects when the streamed body exceeds the limit without a declared length", async () => {
    const response = new Response(JSON.stringify({ data: "x".repeat(2048) }));
    await expect(readJsonWithLimit(response, 1024)).rejects.toBeInstanceOf(ResponseTooLargeError);
  });

  it("falls back to json() when the response has no readable body", async () => {
    const response = { json: async () => ({ ok: true }) } as unknown as Response;
    await expect(readJsonWithLimit(response, 1024)).resolves.toEqual({ ok: true });
  });
});

describe("safeFetch timeout", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("aborts the underlying request when the timeout elapses", async () => {
    let receivedSignal: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        receivedSignal = init?.signal ?? undefined;
        return new Promise((_resolve, reject) => {
          receivedSignal?.addEventListener("abort", () => {
            reject(new DOMException("The operation was aborted.", "AbortError"));
          });
        });
      }),
    );

    await expect(safeFetch("https://example.test/slow", { timeoutMs: 10 })).rejects.toThrow();
    expect(receivedSignal?.aborted).toBe(true);
  });

  it("does not abort when the request finishes before the timeout", async () => {
    let receivedSignal: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        receivedSignal = init?.signal ?? undefined;
        return Promise.resolve(new Response(JSON.stringify({ ok: true })));
      }),
    );

    await expect(safeFetch("https://example.test/fast", { timeoutMs: 5_000 })).resolves.toBeTruthy();
    expect(receivedSignal?.aborted).toBe(false);
  });

  it("propagates an external abort signal", async () => {
    const external = new AbortController();
    let receivedSignal: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        receivedSignal = init?.signal ?? undefined;
        return new Promise((_resolve, reject) => {
          receivedSignal?.addEventListener("abort", () => {
            reject(new DOMException("The operation was aborted.", "AbortError"));
          });
        });
      }),
    );

    const pending = safeFetch("https://example.test/ext", {
      timeoutMs: 5_000,
      signal: external.signal,
    });
    external.abort();
    await expect(pending).rejects.toThrow();
    expect(receivedSignal?.aborted).toBe(true);
  });
});
