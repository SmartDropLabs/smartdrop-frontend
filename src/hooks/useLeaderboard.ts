import { useCallback, useEffect, useState } from "react";
import { onLeaderboardInvalidated } from "@/lib/leaderboard-events";
import { useUrlPagination } from "./useUrlPagination";

export type SortKey = "credits" | "stake";

export type LeaderboardEntry = {
  address: string;
  totalCredits: number;
  totalStake: number;
  /** null when unavailable in the current data source (issue #142). */
  boostUtilization: number | null;
};

export const PAGE_SIZE = 10;
const REFRESH_MS = 30_000;
const SEARCH_DEBOUNCE_MS = 300;

export function fetchLeaderboard(
  offset: number,
  limit: number,
  sortKey: SortKey,
  search?: string
): Promise<{ entries: LeaderboardEntry[]; total: number }> {
  // #498 — loaded on first use rather than at import time.
  return import("@/lib/soroban").then(({ sorobanService }) =>
    sorobanService.getLeaderboard(offset, limit, sortKey, search),
  );
}

export function useLeaderboard(publicKey: string | null) {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [sortKey, setSortKeyState] = useState<SortKey>("credits");
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  // URL-backed so leaderboard pages are shareable and back/forward work (#593).
  const { page, setPage: setPageState } = useUrlPagination();
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);

  useEffect(() => {
    const id = setTimeout(() => setSearchQuery(searchInput), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [searchInput]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const offset = (currentPage - 1) * PAGE_SIZE;

  const refresh = useCallback(() => {
    setIsLoading(true);
    fetchLeaderboard(offset, PAGE_SIZE, sortKey, searchQuery || undefined)
      .then(({ entries, total }) => {
        setEntries(entries);
        setTotal(total);
        setLastRefreshed(new Date());
      })
      .catch(() => {
        setEntries([]);
        setTotal(0);
      })
      .finally(() => setIsLoading(false));
  }, [offset, sortKey, searchQuery, publicKey]);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, REFRESH_MS);
    // Refetch immediately after a stake/unlock instead of waiting for the
    // next interval tick (#761).
    const unsubscribe = onLeaderboardInvalidated(refresh);
    return () => {
      clearInterval(id);
      unsubscribe();
    };
  }, [refresh]);

  const paged = entries;

  const connectedRank = (() => {
    if (!publicKey) return 0;
    const idx = entries.findIndex((e) => e.address === publicKey);
    return idx === -1 ? 0 : offset + idx + 1;
  })();

  // Resetting to page 1 is a side effect of changing sort/search, not a page
  // the user navigated to, so it replaces the history entry (#760).
  const setSortKey = (key: SortKey) => {
    setSortKeyState(key);
    setPageState(1, { replace: true });
  };

  // Reset to page 1 when search query changes
  useEffect(() => {
    if (searchQuery) {
      setPageState(1, { replace: true });
    }
  }, [searchQuery]);

  return {
    paged,
    isLoading,
    sortKey,
    setSortKey,
    searchQuery: searchInput,
    setSearchQuery: setSearchInput,
    currentPage,
    totalPages,
    setPage: setPageState,
    connectedRank,
    filteredCount: total,
    lastRefreshed,
    refresh,
  };
}
