import { afterEach, describe, expect, it } from "vitest";
import {
  RPC_COOLDOWN_MS,
  RPC_FAILURE_THRESHOLD,
  getHealthyRpcServer,
  getRpcServer,
  isRpcHealthy,
  reportRpcFailure,
  reportRpcSuccess,
  resetRpcPool,
} from "./rpc-pool";

afterEach(() => resetRpcPool());

describe("getRpcServer (#754)", () => {
  it("returns the same client for the same URL", () => {
    const url = "https://soroban-testnet.stellar.org";
    expect(getRpcServer(url)).toBe(getRpcServer(url));
  });

  it("returns separate clients for different URLs", () => {
    expect(getRpcServer("https://soroban-testnet.stellar.org")).not.toBe(
      getRpcServer("https://soroban.stellar.org"),
    );
  });

  it("creates a fresh client after the pool is reset", () => {
    const url = "https://soroban-testnet.stellar.org";
    const first = getRpcServer(url);
    resetRpcPool();
    expect(getRpcServer(url)).not.toBe(first);
  });
});

describe("rpc health / cooldown", () => {
  const urlA = "https://rpc-a.example.test";
  const urlB = "https://rpc-b.example.test";

  it("stays healthy under the failure threshold", () => {
    for (let i = 0; i < RPC_FAILURE_THRESHOLD - 1; i++) reportRpcFailure(urlA, 1_000);
    expect(isRpcHealthy(urlA, 1_000)).toBe(true);
    expect(getHealthyRpcServer([urlA, urlB], 1_000)).toBe(getRpcServer(urlA));
  });

  it("cools down after repeated failures and recovers after the window", () => {
    for (let i = 0; i < RPC_FAILURE_THRESHOLD; i++) reportRpcFailure(urlA, 1_000);
    expect(isRpcHealthy(urlA, 1_000)).toBe(false);
    expect(getHealthyRpcServer([urlA, urlB], 1_000)).toBe(getRpcServer(urlB));
    expect(isRpcHealthy(urlA, 1_000 + RPC_COOLDOWN_MS)).toBe(true);
  });

  it("returns null when every endpoint is cooling down", () => {
    for (const url of [urlA, urlB]) {
      for (let i = 0; i < RPC_FAILURE_THRESHOLD; i++) reportRpcFailure(url, 1_000);
    }
    expect(getHealthyRpcServer([urlA, urlB], 1_000)).toBeNull();
  });

  it("clears failure state on success", () => {
    for (let i = 0; i < RPC_FAILURE_THRESHOLD - 1; i++) reportRpcFailure(urlA, 1_000);
    reportRpcSuccess(urlA);
    for (let i = 0; i < RPC_FAILURE_THRESHOLD - 1; i++) reportRpcFailure(urlA, 1_000);
    expect(isRpcHealthy(urlA, 1_000)).toBe(true);
  });
});
