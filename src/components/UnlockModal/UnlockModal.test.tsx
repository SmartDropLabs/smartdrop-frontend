import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import UnlockModal from './UnlockModal';
import { useFarmStore, type FarmStore } from '@/store/farmStore';
import { useStellarWallet } from '@/context/StellarWalletContext';
import { useUnlockAssetsFeePreview } from '@/hooks/useSorobanQuery';
import { unlockAssets, type UnlockAssetsCallbacks } from '@/lib/soroban';
import { useCountdown } from '@/hooks/useCountdown';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ChakraProvider } from '@chakra-ui/react';
import { createElement, type ReactNode } from 'react';

// Mock dependencies
vi.mock('@/store/farmStore', () => ({
  useFarmStore: vi.fn(),
}));

vi.mock('@/context/StellarWalletContext', () => ({
  useStellarWallet: vi.fn(),
}));

vi.mock('@/hooks/useSorobanQuery', () => ({
  useUnlockAssetsFeePreview: vi.fn(),
  QUERY_KEYS: {
    USER_POSITION: 'userPosition',
    USER_CREDITS: 'userCredits',
    POOLS: 'pools',
    PLATFORM_STATS: 'platformStats',
  }
}));

vi.mock('@/lib/soroban', () => ({
  unlockAssets: vi.fn(),
  computePartialUnlockPreview: vi.fn((lockedAmount: number, unlockAmount: number, dailyRate: number) => ({
    remainingStake: Math.max(0, lockedAmount - unlockAmount),
    newDailyRate: lockedAmount > 0 ? (Math.max(0, lockedAmount - unlockAmount) / lockedAmount) * dailyRate : 0,
  })),
  getContractErrorMessage: vi.fn(() => undefined),
  stellarExpertTxUrl: vi.fn((hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`),
}));

vi.mock('@/hooks/useCountdown', () => ({
  useCountdown: vi.fn(),
}));

vi.mock('@/context/ErrorContext', () => ({
  useErrorHandler: vi.fn(() => ({
    success: vi.fn(),
    error: vi.fn(),
    handleError: vi.fn((err: unknown) => ({
      userMessage: err instanceof Error ? err.message : String(err),
      code: 'ERR',
      message: err instanceof Error ? err.message : String(err),
    })),
  })),
}));

vi.mock('@/lib/analytics', () => ({
  trackEvent: vi.fn(),
}));

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
}

function renderWithProviders(ui: ReactNode) {
  const queryClient = createQueryClient();
  return render(
    createElement(ChakraProvider, null,
      createElement(QueryClientProvider, { client: queryClient }, ui)
    )
  );
}

const mockPosition = {
  id: 'pool-1',
  contractAddress: 'test-contract-id',
  symbol: 'XLM',
  name: 'XLM Pool',
  lockedAmount: 100,
  lockedAt: Date.now() - 100000,
  lockPeriodSeconds: 60,
  dailyRate: '0.1',
  minDepositAmount: 1,
  img: '',
  earned: '10',
  stake: '100',
  totalStakedLiquidity: '$1000',
};

describe('UnlockModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Default mock implementations
    vi.mocked(useFarmStore).mockImplementation((selector: (state: FarmStore) => unknown) => {
      const state = {
        activeModal: 'unlock',
        selectedPosition: mockPosition,
        close: vi.fn(),
      } as unknown as FarmStore;
      return selector(state);
    });

    vi.mocked(useStellarWallet).mockReturnValue({
      publicKey: 'G_TEST_USER',
      walletApi: { signTransaction: vi.fn() } as never,
      networkName: 'TESTNET',
      isNetworkMismatch: false,
      isConnected: true,
      connect: vi.fn(),
      disconnect: vi.fn(),
    } as unknown as ReturnType<typeof useStellarWallet>);

    vi.mocked(useUnlockAssetsFeePreview).mockReturnValue({
      data: { feePreview: '100' },
      isFetching: false,
    } as ReturnType<typeof useUnlockAssetsFeePreview>);

    vi.mocked(useCountdown).mockReturnValue({
      isElapsed: true,
      remainingMs: 0,
      label: 'Unlocked',
    });
  });

  it('renders modal when activeModal is "unlock"', () => {
    renderWithProviders(createElement(UnlockModal));
    expect(screen.getByText('Unlock XLM')).toBeTruthy();
    expect(screen.getByText('Amount locked')).toBeTruthy();
    // "100 XLM" appears in both "Amount locked" and "Available to unlock"
    expect(screen.getAllByText('100 XLM').length).toBeGreaterThanOrEqual(1);
  });

  it('does not render modal content when position is null', () => {
    vi.mocked(useFarmStore).mockImplementation((selector: (state: FarmStore) => unknown) => {
      return selector({
        activeModal: 'unlock',
        selectedPosition: null,
        close: vi.fn(),
      } as unknown as FarmStore);
    });
    renderWithProviders(createElement(UnlockModal));
    // Modal should not show Unlock header
    expect(screen.queryByText('Unlock XLM')).toBeNull();
  });

  it('shows countdown warning and disables input if lock period not elapsed', () => {
    vi.mocked(useCountdown).mockReturnValue({
      isElapsed: false,
      remainingMs: 50000,
      label: '1 hour remaining',
    });
    renderWithProviders(createElement(UnlockModal));

    expect(screen.getByText(/Assets are time-locked for security/i)).toBeTruthy();

    const input = screen.getByPlaceholderText('Amount') as HTMLInputElement;
    expect(input.disabled).toBe(true);

    const button = screen.getByRole('button', { name: /Unlock with Freighter/i });
    expect(button).toHaveProperty('disabled', true);
  });

  it('validates amount: below minimum', () => {
    renderWithProviders(createElement(UnlockModal));
    const input = screen.getByPlaceholderText('Amount');

    fireEvent.change(input, { target: { value: '0.005' } });

    expect(screen.getByText('Minimum unlock amount is 0.01 XLM.')).toBeTruthy();
    const button = screen.getByRole('button', { name: /Unlock with Freighter/i });
    expect(button).toHaveProperty('disabled', true);
  });

  it('disables confirm when amount is 0 (#907)', () => {
    renderWithProviders(createElement(UnlockModal));
    const input = screen.getByPlaceholderText('Amount');

    fireEvent.change(input, { target: { value: '0' } });

    const button = screen.getByRole('button', { name: /Unlock with Freighter/i });
    expect(button).toHaveProperty('disabled', true);
  });

  it('enables confirm when amount equals maxUnlockable (#907)', () => {
    renderWithProviders(createElement(UnlockModal));
    fireEvent.click(screen.getByText('Max'));

    const button = screen.getByRole('button', { name: /Unlock with Freighter/i });
    expect(button).toHaveProperty('disabled', false);
  });

  it('validates amount: exceeds balance', () => {
    renderWithProviders(createElement(UnlockModal));
    const input = screen.getByPlaceholderText('Amount');

    fireEvent.change(input, { target: { value: '150' } });

    expect(screen.getByText('Amount exceeds locked balance of 100 XLM.')).toBeTruthy();
    const button = screen.getByRole('button', { name: /Unlock with Freighter/i });
    expect(button).toHaveProperty('disabled', true);
  });

  it('sets 50% and max amounts correctly', () => {
    renderWithProviders(createElement(UnlockModal));
    const input = screen.getByPlaceholderText('Amount') as HTMLInputElement;

    // Test 50%
    fireEvent.click(screen.getByText('50%'));
    expect(input.value).toBe('50');

    // Test Max
    fireEvent.click(screen.getByText('Max'));
    expect(input.value).toBe('100');
  });

  it('handles successful unlock flow', async () => {
    vi.mocked(unlockAssets).mockImplementation(async (args: {
      onStep?: UnlockAssetsCallbacks['onStep'];
      onHash?: UnlockAssetsCallbacks['onHash'];
    }) => {
      args.onStep?.('simulating');
      args.onStep?.('signing');
      args.onStep?.('submitting');
      args.onHash?.('test-hash-abc');
      return { success: true, hash: 'test-hash-abc', status: 'SUCCESS' };
    });

    renderWithProviders(createElement(UnlockModal));
    const input = screen.getByPlaceholderText('Amount');
    fireEvent.change(input, { target: { value: '50' } });

    const button = screen.getByRole('button', { name: /Unlock with Freighter/i });
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole('button', { name: /Confirm Unlock/i }));

    // Wait for the modal to show success state — the Badge text
    await waitFor(() => {
      expect(screen.getByText('Unlock confirmed')).toBeTruthy();
    });

    // Check the explorer link
    const link = screen.getByRole('link', { name: /View on Stellar Expert/i });
    expect(link.getAttribute('href')).toContain('test-hash-abc');
  });

  it('handles unlock error flow — result.success === false', async () => {
    vi.mocked(unlockAssets).mockImplementation(async (args: {
      onStep?: UnlockAssetsCallbacks['onStep'];
    }) => {
      args.onStep?.('simulating');
      return {
        success: false,
        status: 'FAILED',
        error: 'Insufficient balance to cover this transaction. Please ensure your wallet has enough funds.',
      } as Awaited<ReturnType<typeof unlockAssets>>;
    });

    renderWithProviders(createElement(UnlockModal));
    const input = screen.getByPlaceholderText('Amount');
    fireEvent.change(input, { target: { value: '50' } });

    const button = screen.getByRole('button', { name: /Unlock with Freighter/i });
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole('button', { name: /Confirm Unlock/i }));

    await waitFor(() => {
      expect(screen.getByText(/Insufficient balance/i)).toBeTruthy();
    });

    // Button should be re-enabled after error
    await waitFor(() => {
      const btn = screen.getByRole('button', { name: /Unlock with Freighter/i });
      expect(btn).toHaveProperty('disabled', false);
    });
  });

  it('requires confirmation before submitting the unlock', async () => {
    renderWithProviders(createElement(UnlockModal));
    fireEvent.change(screen.getByPlaceholderText('Amount'), { target: { value: '50' } });

    fireEvent.click(screen.getByRole('button', { name: /Unlock with Freighter/i }));

    expect(await screen.findByText('Confirm Unlock', { selector: 'header' })).toBeTruthy();
    expect(screen.getByText('50 XLM')).toBeTruthy();
    expect(unlockAssets).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Confirm Unlock/i })).toBeNull();
    });
    expect(unlockAssets).not.toHaveBeenCalled();
  });

  it('moves focus off a control that becomes disabled when the content changes', async () => {
    const { rerender } = renderWithProviders(createElement(UnlockModal));
    const dialog = screen.getByRole('dialog', { name: /Unlock XLM/i });
    const unlockButton = screen.getByRole('button', { name: /Unlock with Freighter/i });
    unlockButton.focus();
    expect(document.activeElement).toBe(unlockButton);

    // Lock period no longer elapsed → the amount controls and action disable
    // underneath the focused button.
    vi.mocked(useCountdown).mockReturnValue({
      isElapsed: false,
      remainingMs: 50000,
      label: '1 hour remaining',
    });
    rerender(
      createElement(ChakraProvider, null,
        createElement(QueryClientProvider, { client: createQueryClient() }, createElement(UnlockModal))
      )
    );

    await waitFor(() => {
      expect(unlockButton).toHaveProperty('disabled', true);
      expect(document.activeElement).not.toBe(unlockButton);
      expect(dialog.contains(document.activeElement)).toBe(true);
    });
  });

  describe('Escape key (#516)', () => {
    function mockStore(close: () => void) {
      vi.mocked(useFarmStore).mockImplementation((selector: (state: FarmStore) => unknown) =>
        selector({ activeModal: 'unlock', selectedPosition: mockPosition, close } as unknown as FarmStore),
      );
    }

    it('closes the modal when Escape is pressed', () => {
      const close = vi.fn();
      mockStore(close);
      renderWithProviders(createElement(UnlockModal));
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape', code: 'Escape' });
      expect(close).toHaveBeenCalledTimes(1);
    });

    it('closes on Escape while focus is in the amount input', () => {
      const close = vi.fn();
      mockStore(close);
      renderWithProviders(createElement(UnlockModal));
      const input = screen.getByRole('dialog').querySelector('input');
      expect(input).toBeTruthy();
      fireEvent.keyDown(input!, { key: 'Escape', code: 'Escape' });
      expect(close).toHaveBeenCalledTimes(1);
    });
  });
});
