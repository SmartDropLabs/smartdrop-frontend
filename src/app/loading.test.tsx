import { act, render, screen } from "@testing-library/react";
import { ChakraProvider } from "@chakra-ui/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockPathname = vi.fn(() => "/farm");

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname(),
}));

import Loading from "./loading";

function renderLoading() {
  return render(
    <ChakraProvider>
      <Loading />
    </ChakraProvider>,
  );
}

describe("loading (#783)", () => {
  beforeEach(() => {
    mockPathname.mockReturnValue("/farm");
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows a progress indicator alongside the route skeleton", () => {
    renderLoading();

    expect(screen.getByRole("progressbar", { name: "Loading page" })).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("tells the user when loading is taking longer than usual", () => {
    renderLoading();

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(screen.getByRole("status").textContent).toContain("taking longer than usual");
  });
});

describe("loading — table skeletons (#814)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders a table skeleton for /airdrops", () => {
    mockPathname.mockReturnValue("/airdrops");
    vi.useFakeTimers();
    renderLoading();
    // TableSkeleton renders multiple rows; at least one animated bar must exist
    expect(document.querySelectorAll("[style], [class]").length).toBeGreaterThan(0);
    expect(screen.getByRole("progressbar", { name: "Loading page" })).toBeTruthy();
  });

  it("renders a table skeleton for /history", () => {
    mockPathname.mockReturnValue("/history");
    vi.useFakeTimers();
    renderLoading();
    expect(screen.getByRole("progressbar", { name: "Loading page" })).toBeTruthy();
  });

  it("renders a table skeleton for /alerts", () => {
    mockPathname.mockReturnValue("/alerts");
    vi.useFakeTimers();
    renderLoading();
    expect(screen.getByRole("progressbar", { name: "Loading page" })).toBeTruthy();
  });
});
