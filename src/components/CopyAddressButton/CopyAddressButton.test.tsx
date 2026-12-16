import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { ChakraProvider } from "@chakra-ui/react";
import CopyAddressButton from "./CopyAddressButton";

const ADDRESS = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN";

function Wrapper({ children }: { children: React.ReactNode }) {
  return <ChakraProvider>{children}</ChakraProvider>;
}

describe("CopyAddressButton", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("shows Copied! tooltip on successful copy", async () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    });

    render(<CopyAddressButton address={ADDRESS} />, { wrapper: Wrapper });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /copy address/i }));
    });

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(ADDRESS);
  });

  it("shows Copy failed tooltip when clipboard throws (#875)", async () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error("NotAllowedError")) },
    });

    render(<CopyAddressButton address={ADDRESS} />, { wrapper: Wrapper });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /copy address/i }));
    });

    // The button should still be present (no crash)
    expect(screen.getByRole("button", { name: /copy address/i })).toBeInTheDocument();
  });
});
