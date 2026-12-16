/**
 * Custom React Query hooks for Soroban contract interactions
 * Provides caching, error handling, and automatic refetching
 */

import { useEffect, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { UserPosition, TransactionResult } from '@/lib/soroban';
import { useStellarWallet } from '@/context/StellarWalletContext';
import { useToast } from '@chakra-ui/react';
import { jitteredBackoff } from '@/lib/backoff';
import { dedupeQuery } from '@/lib/dedupe-query';

// #498 — the Soroban service is loaded on first use instead of when this module
// is imported, so the RPC client is not created during app boot before any
// query needs it.
const loadSoroban = () => import('@/lib/soroban');

/** Ignore stale query work after unmount/cancel (#925). */
function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new DOMException('Query cancelled', 'AbortError');
  }
}

// Query Keys
export const QUERY_KEYS = {
  POOLS: 'pools',
  USER_POSITION: 'userPosition',
  USER_CREDITS: 'userCredits',
  PLATFORM_STATS: 'platformStats',
  BOOST_CONFIG: 'boostConfig',
} as const;

// Shared cache-staleness buckets (#669) so hooks over the same class of data
// refresh on the same cadence.
export const STALE_TIME = {
  POOLS: 30_000,
  USER_DATA: 15_000,
  STATS: 60_000,
} as const;

// In-flight dedupe keys (#757): one pool's position/credits read is shared by
// the per-pool hook and the all-pools hook while a call is in flight.
const userPositionKey = (poolId: string, publicKey: string) =>
  `userPosition:${poolId}:${publicKey}`;
const userCreditsKey = (poolId: string, publicKey: string) =>
  `userCredits:${poolId}:${publicKey}`;

/**
 * React Query `retry` callback: retry only transient failures (network/RPC
 * hiccups), at most 3 times. Deterministic errors (validation, contract
 * reverts) fail immediately instead of being retried with backoff.
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  return failureCount < 3 && normalizeError(error).isTransient;
}

/**
 * Restores a public query's last-known data from localStorage after mount
 * and writes fresh results back (#788), so a refresh shows the previous pools
 * and stats instantly instead of an empty loading state. Seeding happens in an
 * effect, not via `initialData`, so the first client render matches the
 * server render (no hydration mismatch); the restored entry keeps its original
 * timestamp, so `staleTime` still triggers a background refetch.
 */
export function usePersistedQueryCache<T>(
  queryKey: readonly unknown[],
  storageKey: string,
  data: T | undefined,
  dataUpdatedAt: number,
): void {
  const queryClient = useQueryClient();
  const queryKeyRef = useRef(queryKey);
  queryKeyRef.current = queryKey;

  useEffect(() => {
    if (queryClient.getQueryData(queryKeyRef.current) !== undefined) return;
    const entry = readPersistedQuery<T>(storageKey);
    if (entry) {
      queryClient.setQueryData(queryKeyRef.current, entry.data, { updatedAt: entry.savedAt });
    }
  }, [queryClient, storageKey]);

  useEffect(() => {
    if (data !== undefined && dataUpdatedAt > 0) {
      writePersistedQuery(storageKey, data, dataUpdatedAt);
    }
  }, [storageKey, data, dataUpdatedAt]);
}

const POOLS_QUERY_KEY = [QUERY_KEYS.POOLS] as const;

/**
 * Hook to fetch all available farming pools
 */
export const usePools = () => {
  const query = useQuery({
    queryKey: POOLS_QUERY_KEY,
    queryFn: async ({ signal }) => {
      const { sorobanService } = await loadSoroban();
      throwIfAborted(signal);
      return sorobanService.getFactoryPools();
    },
    staleTime: STALE_TIME.POOLS,
    gcTime: 5 * 60 * 1000, // 5 minutes
    refetchInterval: 60000, // 1 minute
    retry: shouldRetry,
    retryDelay: (attemptIndex) => jitteredBackoff(attemptIndex, { maxMs: 30_000 }),
  });
  usePersistedQueryCache(POOLS_QUERY_KEY, QUERY_KEYS.POOLS, query.data, query.dataUpdatedAt);
  return query;
};

/**
 * Hook to fetch a pool's top depositors, replacing the one-shot
 * getPoolDepositors() useEffect PoolDetailClient used to call directly
 * (#143) — this way depositor data also refreshes on an interval instead
 * of being frozen at mount for the lifetime of the page view.
 */
export const usePoolDepositors = (poolId: string, limit: number = 20) => {
  return useQuery({
    queryKey: ['poolDepositors', poolId, limit],
    queryFn: async ({ signal }) => {
      const { sorobanService } = await loadSoroban();
      throwIfAborted(signal);
      return sorobanService.getPoolDepositors(poolId, limit);
    },
    enabled: !!poolId,
    staleTime: STALE_TIME.POOLS,
    gcTime: 5 * 60 * 1000,
    refetchInterval: 60000,
    retry: shouldRetry,
  });
};

/**
 * Hook to fetch user position for a specific pool
 */
export const useUserPosition = (poolId: string, enabled: boolean = true) => {
  const { publicKey } = useStellarWallet();

  return useQuery({
    queryKey: [QUERY_KEYS.USER_POSITION, poolId, publicKey],
    queryFn: async ({ signal }) => {
      const { sorobanService } = await loadSoroban();
      throwIfAborted(signal);
      return dedupeQuery(userPositionKey(poolId, publicKey!), () =>
        sorobanService.getUserPosition(poolId, publicKey!),
      );
    },
    enabled: enabled && !!publicKey && !!poolId,
    staleTime: STALE_TIME.USER_DATA,
    gcTime: 5 * 60 * 1000,
    refetchInterval: 30000, // 30 seconds
    retry: shouldRetry,
  });
};

/**
 * Hook to calculate user credits for a specific pool
 */
export const useUserCredits = (poolId: string, enabled: boolean = true) => {
  const { publicKey } = useStellarWallet();

  return useQuery({
    queryKey: [QUERY_KEYS.USER_CREDITS, poolId, publicKey],
    queryFn: async ({ signal }) => {
      const { sorobanService } = await loadSoroban();
      throwIfAborted(signal);
      return dedupeQuery(userCreditsKey(poolId, publicKey!), () =>
        sorobanService.calculateUserCredits(poolId, publicKey!),
      );
    },
    enabled: enabled && !!publicKey && !!poolId,
    staleTime: STALE_TIME.USER_DATA,
    gcTime: 5 * 60 * 1000,
    refetchInterval: 10000, // 10 seconds
    retry: shouldRetry,
  });
};

export const useStellarBalance = (publicKey?: string) => {
  return useQuery({
    queryKey: ['stellarBalance', publicKey],
    queryFn: async ({ signal }) => (await loadSoroban()).getStellarBalance(publicKey!, signal),
    enabled: !!publicKey,
    staleTime: STALE_TIME.USER_DATA,
    gcTime: 5 * 60 * 1000,
    retry: 2,
  });
};

// Matches the debounce pattern already used for search input elsewhere in
// this codebase (`useLeaderboard`'s `SEARCH_DEBOUNCE_MS`).
const LOCK_ASSETS_FEE_PREVIEW_DEBOUNCE_MS = 350;

/**
 * Debounced so a keystroke burst in the deposit amount field doesn't fire a
 * `simulateTransaction` RPC round trip per keystroke (#134) — the query
 * only keys/fires on `amount` once it has stopped changing for
 * `LOCK_ASSETS_FEE_PREVIEW_DEBOUNCE_MS`. Debouncing here, inside the hook,
 * means every caller gets the fix automatically rather than each call site
 * having to remember to debounce its own input state.
 */
export const useLockAssetsFeePreview = (args: {
  publicKey?: string | null;
  poolContractId?: string | null;
  amount?: string;
}) => {
  const amount = args.amount?.trim() ?? '';
  // Starts empty (not seeded from `amount`) so a caller that mounts with a
  // non-empty amount already still goes through the debounce window once,
  // the same as any other change — matching `useLeaderboard`'s
  // `searchQuery`/`searchInput` split, which starts `searchQuery` at `""`
  // rather than at the initial `searchInput` value.
  const [debouncedAmount, setDebouncedAmount] = useState('');

  useEffect(() => {
    const id = setTimeout(
      () => setDebouncedAmount(amount),
      LOCK_ASSETS_FEE_PREVIEW_DEBOUNCE_MS,
    );
    return () => clearTimeout(id);
  }, [amount]);

  const numericAmount = Number(debouncedAmount);
  // A live amount that hasn't settled into debouncedAmount yet is not
  // reflected in the query at all (queryKey/queryFn/enabled all read
  // debouncedAmount below) — surface that as "still fetching" so UI keyed
  // off isFetching shows a pending state for the whole debounce window,
  // not just the network request that follows it.
  const isDebouncing = amount !== debouncedAmount;

  const query = useQuery({
    queryKey: [
      'lockAssetsFeePreview',
      args.publicKey,
      args.poolContractId,
      debouncedAmount,
    ],
    queryFn: async ({ signal }) => {
      const { simulateLockAssets } = await loadSoroban();
      throwIfAborted(signal);
      return simulateLockAssets({
        publicKey: args.publicKey!,
        poolContractId: args.poolContractId!,
        amount: debouncedAmount,
      });
    },
    enabled:
      !!args.publicKey &&
      !!args.poolContractId &&
      !!debouncedAmount &&
      Number.isFinite(numericAmount) &&
      numericAmount > 0,
    staleTime: 10000,
    gcTime: 5 * 60 * 1000,
    retry: 1,
  });

  return { ...query, isFetching: query.isFetching || isDebouncing };
};

/**
 * Same live, debounced fee-preview pattern as useLockAssetsFeePreview, for
 * unlock_assets — issue #240: UnlockModal submitted transactions with no fee
 * estimate shown before the Freighter signing prompt.
 */
export const useUnlockAssetsFeePreview = (args: {
  publicKey?: string | null;
  poolContractId?: string | null;
  amount?: string;
}) => {
  const amount = args.amount?.trim() ?? '';
  const [debouncedAmount, setDebouncedAmount] = useState('');

  useEffect(() => {
    const id = setTimeout(
      () => setDebouncedAmount(amount),
      LOCK_ASSETS_FEE_PREVIEW_DEBOUNCE_MS,
    );
    return () => clearTimeout(id);
  }, [amount]);

  const numericAmount = Number(debouncedAmount);
  const isDebouncing = amount !== debouncedAmount;

  const query = useQuery({
    queryKey: [
      'unlockAssetsFeePreview',
      args.publicKey,
      args.poolContractId,
      debouncedAmount,
    ],
    queryFn: async ({ signal }) => {
      const { simulateUnlockAssets } = await loadSoroban();
      throwIfAborted(signal);
      return simulateUnlockAssets({
        publicKey: args.publicKey!,
        poolContractId: args.poolContractId!,
        amount: debouncedAmount,
      });
    },
    enabled:
      !!args.publicKey &&
      !!args.poolContractId &&
      !!debouncedAmount &&
      Number.isFinite(numericAmount) &&
      numericAmount > 0,
    staleTime: 10000,
    gcTime: 5 * 60 * 1000,
    retry: 1,
  });

  return { ...query, isFetching: query.isFetching || isDebouncing };
};

/**
 * Live, debounced fee preview for set_boost so BoostModal can show the
 * estimated fee before the Freighter signing prompt. Debounced on the
 * slider value so dragging doesn't fire a simulation per step.
 */
export const useSetBoostFeePreview = (args: {
  publicKey?: string | null;
  poolContractId?: string | null;
  allocationPercentage?: number | null;
  enabled?: boolean;
}) => {
  const allocation = args.allocationPercentage ?? null;
  const [debouncedAllocation, setDebouncedAllocation] = useState<number | null>(null);

  useEffect(() => {
    const id = setTimeout(
      () => setDebouncedAllocation(allocation),
      LOCK_ASSETS_FEE_PREVIEW_DEBOUNCE_MS,
    );
    return () => clearTimeout(id);
  }, [allocation]);

  const isDebouncing = allocation !== debouncedAllocation;

  const query = useQuery({
    queryKey: [
      'setBoostFeePreview',
      args.publicKey,
      args.poolContractId,
      debouncedAllocation,
    ],
    queryFn: async ({ signal }) => {
      const { simulateSetBoost } = await loadSoroban();
      throwIfAborted(signal);
      return simulateSetBoost({
        publicKey: args.publicKey!,
        poolContractId: args.poolContractId!,
        allocationPercentage: debouncedAllocation!,
      });
    },
    enabled:
      (args.enabled ?? true) &&
      !!args.publicKey &&
      !!args.poolContractId &&
      debouncedAllocation !== null &&
      Number.isInteger(debouncedAllocation) &&
      debouncedAllocation >= 0 &&
      debouncedAllocation <= 100,
    staleTime: 10000,
    gcTime: 5 * 60 * 1000,
    retry: 1,
  });

  return { ...query, isFetching: query.isFetching || isDebouncing };
};

/**
 * Hook to lock assets in a pool.
 *
 * Accepts an optional onStep callback so callers can drive step-by-step UI
 * without coupling the mutation to internal implementation details.
 */
export const useLockAssets = (options?: {
  onHash?: (hash: string) => void;
  onStep?: (step: "simulating" | "signing" | "submitting") => void;
}) => {
  const { walletApi, publicKey } = useStellarWallet();
  const queryClient = useQueryClient();
  const toast = useToast();
  const walletApiRef = useRef(walletApi);
  walletApiRef.current = walletApi;

  return useMutation({
    mutationFn: async ({
      poolId,
      amount,
    }: {
      poolId: string;
      amount: string;
    }) => {
      if (!walletApi || !publicKey) {
        throw new Error('Wallet not connected. Please connect Freighter before depositing.');
      }
      const { sorobanService } = await loadSoroban();
      const result = await sorobanService.lockAssets(
        poolId,
        publicKey,
        amount,
        walletApi,
        {
          onHash: options?.onHash,
          onStep: options?.onStep,
        },
        () => walletApiRef.current === walletApi,
      );
      return result;
    },
    onSuccess: (result: TransactionResult, variables) => {
      if (result.success) {
        const shortHash = (result.transactionHash ?? result.hash ?? "").slice(0, 10);
        toast({
          title: 'Assets locked',
          description: shortHash ? `Tx ${shortHash}… confirmed` : 'Deposit confirmed on Stellar',
          status: 'success',
          duration: 6000,
          isClosable: true,
        });

        queryClient.invalidateQueries({ queryKey: [QUERY_KEYS.POOLS] });
        queryClient.invalidateQueries({ queryKey: [QUERY_KEYS.USER_POSITION] });
        queryClient.invalidateQueries({ queryKey: [QUERY_KEYS.USER_POSITION, variables.poolId] });
        queryClient.invalidateQueries({ queryKey: [QUERY_KEYS.USER_POSITION, 'all', publicKey] });
        queryClient.invalidateQueries({ queryKey: [QUERY_KEYS.USER_CREDITS, variables.poolId] });
        queryClient.invalidateQueries({ queryKey: [QUERY_KEYS.PLATFORM_STATS] });
        queryClient.invalidateQueries({ queryKey: ['stellarBalance', publicKey] });
      } else {
        toast({
          title: 'Deposit failed',
          description: result.error ?? 'Unknown error — please try again',
          status: 'error',
          duration: 8000,
          isClosable: true,
        });
      }
    },
    onError: (error: Error) => {
      toast({
        title: 'Transaction error',
        description: error.message,
        status: 'error',
        duration: 8000,
        isClosable: true,
      });
    },
  });
};

/**
 * Hook to unlock assets from a pool
 */
export const useUnlockAssets = () => {
  const { walletApi, publicKey } = useStellarWallet();
  const queryClient = useQueryClient();
  const toast = useToast();
  const walletApiRef = useRef(walletApi);
  walletApiRef.current = walletApi;

  return useMutation({
    mutationFn: async ({
      poolId,
      amount,
    }: {
      poolId: string;
      amount: string;
    }) => {
      if (!walletApi || !publicKey) {
        throw new Error('Wallet not connected');
      }
      const { sorobanService } = await loadSoroban();
      return sorobanService.unlockAssets(
        poolId,
        publicKey,
        amount,
        walletApi,
        undefined,
        () => walletApiRef.current === walletApi,
      );
    },
    onSuccess: (result: TransactionResult, variables) => {
      if (result.success) {
        toast({
          title: 'Assets Unlocked Successfully',
          description: `Transaction: ${result.transactionHash?.slice(0, 8)}...`,
          status: 'success',
          duration: 5000,
          isClosable: true,
        });

        // Invalidate related queries
        queryClient.invalidateQueries({
          queryKey: [QUERY_KEYS.USER_POSITION, variables.poolId],
        });
        queryClient.invalidateQueries({
          queryKey: [QUERY_KEYS.USER_CREDITS, variables.poolId],
        });
        queryClient.invalidateQueries({
          queryKey: [QUERY_KEYS.PLATFORM_STATS],
        });
        queryClient.invalidateQueries({
          queryKey: [QUERY_KEYS.POOLS],
        });
        // Unlocking returns principal to the user's own account, directly
        // changing spendable balance — must invalidate like useLockAssets
        // does, or "Available balance" in the Deposit modal serves a stale
        // value for up to staleTime (issue #138).
        queryClient.invalidateQueries({
          queryKey: ['stellarBalance', publicKey],
        });
      } else {
        toast({
          title: 'Unlock Assets Failed',
          description: result.error || 'Unknown error occurred',
          status: 'error',
          duration: 8000,
          isClosable: true,
        });
      }
    },
    onError: (error: Error) => {
      toast({
        title: 'Transaction Error',
        description: error.message,
        status: 'error',
        duration: 8000,
        isClosable: true,
      });
    },
  });
};

/**
 * Hook to set boost configuration
 */
export const useSetBoost = () => {
  const { walletApi, publicKey } = useStellarWallet();
  const queryClient = useQueryClient();
  const toast = useToast();

  return useMutation({
    mutationFn: async ({
      poolId,
      allocationPercentage,
    }: {
      poolId: string;
      allocationPercentage: number;
    }) => {
      if (!walletApi || !publicKey) {
        throw new Error('Wallet not connected');
      }
      const { sorobanService } = await loadSoroban();
      return sorobanService.setBoost(poolId, publicKey, allocationPercentage, walletApi);
    },
    onSuccess: (result: TransactionResult, variables) => {
      if (result.success) {
        toast({
          title: 'Boost Configuration Updated',
          description: `Boost set to ${variables.allocationPercentage}%`,
          status: 'success',
          duration: 5000,
          isClosable: true,
        });

        // Invalidate related queries
        queryClient.invalidateQueries({
          queryKey: [QUERY_KEYS.USER_POSITION, variables.poolId],
        });
        queryClient.invalidateQueries({
          queryKey: [QUERY_KEYS.USER_CREDITS, variables.poolId],
        });
        queryClient.invalidateQueries({
          queryKey: [QUERY_KEYS.BOOST_CONFIG, variables.poolId],
        });
      } else {
        toast({
          title: 'Boost Configuration Failed',
          description: result.error || 'Unknown error occurred',
          status: 'error',
          duration: 8000,
          isClosable: true,
        });
      }
    },
    onError: (error: Error) => {
      toast({
        title: 'Transaction Error',
        description: error.message,
        status: 'error',
        duration: 8000,
        isClosable: true,
      });
    },
  });
};

/**
 * Hook to get all user positions across all pools
 */
export const useAllUserPositions = () => {
  const { publicKey } = useStellarWallet();
  const { data: pools } = usePools();

  return useQuery({
    queryKey: [QUERY_KEYS.USER_POSITION, 'all', publicKey],
    queryFn: async ({ signal }) => {
      if (!publicKey || !pools) return [];

      const { sorobanService } = await loadSoroban();
      throwIfAborted(signal);
      const positions = await Promise.allSettled(
        pools.map(pool =>
          dedupeQuery(userPositionKey(pool.id, publicKey), () =>
            sorobanService.getUserPosition(pool.id, publicKey),
          ),
        )
      );
      throwIfAborted(signal);

      return positions
        .map((result, index) => ({
          pool: pools[index],
          position: result.status === 'fulfilled' ? result.value : null,
        }))
        .filter(item => item.position !== null);
    },
    enabled: !!publicKey && !!pools && pools.length > 0,
    staleTime: STALE_TIME.USER_DATA,
    gcTime: 5 * 60 * 1000,
    refetchInterval: 30000,
  });
};

/**
 * Hook to get total user credits across all pools
 */
export const useTotalUserCredits = () => {
  const { publicKey } = useStellarWallet();
  const { data: pools } = usePools();

  return useQuery({
    queryKey: [QUERY_KEYS.USER_CREDITS, 'total', publicKey],
    queryFn: async ({ signal }) => {
      if (!publicKey || !pools) return '0';

      const { sorobanService } = await loadSoroban();
      throwIfAborted(signal);
      const credits = await Promise.allSettled(
        pools.map(pool =>
          dedupeQuery(userCreditsKey(pool.id, publicKey), () =>
            sorobanService.calculateUserCredits(pool.id, publicKey),
          ),
        )
      );
      throwIfAborted(signal);

      const totalCredits = credits.reduce((total, result) => {
        if (result.status === 'fulfilled') {
          return total + parseFloat(result.value);
        }
        return total;
      }, 0);

      return totalCredits.toString();
    },
    enabled: !!publicKey && !!pools && pools.length > 0,
    staleTime: STALE_TIME.USER_DATA,
    gcTime: 5 * 60 * 1000,
    refetchInterval: 15000,
  });
};

/**
 * Hook for real-time updates with optimistic UI updates
 */
export const useOptimisticUpdate = () => {
  const queryClient = useQueryClient();

  const updateUserPosition = (
    poolId: string,
    userAddress: string,
    updateFn: (old: UserPosition | null) => UserPosition | null
  ) => {
    queryClient.setQueryData(
      [QUERY_KEYS.USER_POSITION, poolId, userAddress],
      updateFn
    );
  };

  const updateCredits = (
    poolId: string,
    userAddress: string,
    newCredits: string
  ) => {
    queryClient.setQueryData(
      [QUERY_KEYS.USER_CREDITS, poolId, userAddress],
      newCredits
    );
  };

  const updatePlatformStats = (
    updateFn: (old: UIPlatformStats | undefined) => UIPlatformStats
  ) => {
    queryClient.setQueryData([QUERY_KEYS.PLATFORM_STATS], updateFn);
  };

  return {
    updateUserPosition,
    updateCredits,
    updatePlatformStats,
  };
};

export interface UIPlatformStats {
  tvl: string;
  activePools: number;
  totalFarmers: number;
  creditVelocity: string;
  totalValueLocked?: string;
  totalPools?: number;
  totalUsers?: number;
  onlineUsers?: number;
}

const PLATFORM_STATS_QUERY_KEY = [QUERY_KEYS.PLATFORM_STATS] as const;

export function usePlatformStats(initialData?: UIPlatformStats) {
  const query = useQuery<UIPlatformStats>({
    queryKey: PLATFORM_STATS_QUERY_KEY,
    queryFn: async ({ signal }) => {
      const { sorobanService } = await loadSoroban();
      throwIfAborted(signal);
      const [stats, velocity] = await Promise.all([
        sorobanService.getPlatformStats(),
        sorobanService.getCreditVelocity(24)
      ]);
      throwIfAborted(signal);

      return {
        tvl: stats.totalValueLocked || "0",
        activePools: stats.totalPools || 0,
        totalFarmers: stats.totalUsers || 0,
        creditVelocity: velocity,
        totalValueLocked: stats.totalValueLocked,
        totalPools: stats.totalPools,
        totalUsers: stats.totalUsers,
        onlineUsers: stats.onlineUsers,
      };
    },
    staleTime: STALE_TIME.STATS,   // Keeps data fresh for 1 minute
    gcTime: 5 * 60 * 1000,
    refetchInterval: 120000, // Re-checks the blockchain automatically every 2 minutes
    initialData: initialData
  });
  usePersistedQueryCache(
    PLATFORM_STATS_QUERY_KEY,
    QUERY_KEYS.PLATFORM_STATS,
    query.data,
    query.dataUpdatedAt,
  );
  return query;
}

/**
 * Global Soroban RPC connectivity check (issue #248). When the RPC endpoint
 * is unreachable, individual pages each show their own query error with no
 * indication it's a shared, RPC-wide outage rather than a one-off failure.
 * A single, cheap getHealth() poll gives a global "is the chain reachable"
 * signal a top-level banner can react to.
 */
export function useRpcHealth() {
  const query = useQuery({
    queryKey: ['rpcHealth'],
    queryFn: async ({ signal }) => {
      const { rpcServer } = await loadSoroban();
      throwIfAborted(signal);
      return rpcServer.getHealth();
    },
    staleTime: 15000,
    gcTime: 5 * 60 * 1000,
    refetchInterval: 30000,
    retry: 1,
    // Never let this surface a spinner/blank state anywhere it's used —
    // it's a background signal, not something a page should block on.
    refetchOnWindowFocus: true,
  });

  return { isUnreachable: query.isError, retryConnection: query.refetch };
}
