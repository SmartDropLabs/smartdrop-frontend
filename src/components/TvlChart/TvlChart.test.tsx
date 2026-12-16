import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { ChakraProvider } from "@chakra-ui/react";
import TvlChart from "./TvlChart";

function Wrapper({ children }: { children: React.ReactNode }) {
  return <ChakraProvider>{children}</ChakraProvider>;
}

vi.mock("@/lib/soroban", () => ({
  sorobanService: {
    getPoolHistory: vi.fn(),
  },
}));

import { sorobanService } from "@/lib/soroban";

describe("TvlChart (#894)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows "No TVL data yet" when series is empty (#894)', async () => {
    vi.mocked(sorobanService.getPoolHistory).mockResolvedValue([]);
    render(<TvlChart poolId="pool-1" />, { wrapper: Wrapper });

    await waitFor(() => {
      expect(screen.getByText("No TVL data yet")).toBeInTheDocument();
    });
  });

  it("renders chart area when series has data", async () => {
    vi.mocked(sorobanService.getPoolHistory).mockResolvedValue([
      { date: "2026-11-01", tvl: "1000000" },
      { date: "2026-11-02", tvl: "1050000" },
    ]);
    render(<TvlChart poolId="pool-1" />, { wrapper: Wrapper });

    await waitFor(() => {
      expect(screen.queryByText("No TVL data yet")).not.toBeInTheDocument();
    });
  });
});
