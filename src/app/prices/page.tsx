"use client";

import { useEffect, useState } from "react";
import {
  Alert,
  AlertIcon,
  Badge,
  Box,
  Button,
  Divider,
  Flex,
  HStack,
  Input,
  Spinner,
  Stat,
  StatLabel,
  StatNumber,
  Text,
  Tooltip,
  VStack,
} from "@chakra-ui/react";
import NextLink from "next/link";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getPrice, backendQueryRetry, type PriceResponse } from "@/lib/backend";
import { QueryErrorAlert } from "@/components/QueryErrorAlert/QueryErrorAlert";
import { useStellarWallet } from "@/context/StellarWalletContext";
import { fetchAccountBalances } from "@/lib/stellar";

function formatUsd(value: number | null) {
  if (value === null) return "—";
  return value.toLocaleString(undefined, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  });
}

/** Minimum time between lookups, so the Look up button cannot be spammed (#486). */
const LOOKUP_COOLDOWN_MS = 2000;

export default function PricesPage() {
  const [assetCode, setAssetCode] = useState("XLM");
  const [issuer, setIssuer] = useState("");
  const [submitted, setSubmitted] = useState({ assetCode: "XLM", issuer: "" });
  const [coolingDown, setCoolingDown] = useState(false);

  const { publicKey } = useStellarWallet();

  const { data: balances, isLoading: balancesLoading } = useQuery({
    queryKey: ["accountBalances", publicKey],
    queryFn: () => fetchAccountBalances(publicKey!),
    enabled: !!publicKey,
    staleTime: 30_000,
    ...backendQueryRetry,
  });

  const assetCodes = balances
    ? [...new Set(balances.map((b) => b.asset_code ?? (b.asset_type === "native" ? "XLM" : null)).filter(Boolean) as string[])]
    : [];

  const { data: portfolioPrices } = useQuery({
    queryKey: ["portfolioPrices", assetCodes],
    queryFn: async () => {
      const results = await Promise.allSettled(
        assetCodes.map((code) => {
          const issuerAddr = balances?.find(
            (b) => (b.asset_code ?? (b.asset_type === "native" ? "XLM" : null)) === code,
          )?.asset_issuer;
          return getPrice(code, issuerAddr);
        }),
      );
      return Object.fromEntries(
        assetCodes.map((code, i) => [
          code,
          results[i].status === "fulfilled" ? (results[i] as PromiseFulfilledResult<PriceResponse>).value.price_usd : null,
        ]),
      );
    },
    enabled: assetCodes.length > 0,
    staleTime: 60_000,
  });

  const portfolioValue =
    balances && portfolioPrices
      ? balances.reduce((sum, b) => {
          const code = b.asset_code ?? (b.asset_type === "native" ? "XLM" : null);
          if (!code) return sum;
          const price = portfolioPrices[code];
          if (price === null || price === undefined) return sum;
          return sum + parseFloat(b.balance) * price;
        }, 0)
      : null;

  useEffect(() => {
    if (!coolingDown) return;
    const timer = setTimeout(() => setCoolingDown(false), LOOKUP_COOLDOWN_MS);
    return () => clearTimeout(timer);
  }, [coolingDown]);

  const { data, isLoading, isError, error, isFetching, isPlaceholderData, refetch } = useQuery({
    queryKey: ["price", submitted.assetCode, submitted.issuer],
    queryFn: () => getPrice(submitted.assetCode, submitted.issuer || undefined),
    enabled: !!submitted.assetCode,
    // Keep showing the previous result while a new lookup loads, instead of
    // unmounting the card for a spinner and remounting it (the flash in #567).
    placeholderData: keepPreviousData,
    ...backendQueryRetry,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (coolingDown || isFetching) return;
    setCoolingDown(true);
    setSubmitted({ assetCode: assetCode.trim().toUpperCase(), issuer: issuer.trim() });
  };

  return (
    <Flex direction="column" align="center" px={{ base: 6, md: 16 }} py={10} gap={8}>
      <Box w="100%" maxW="800px">
        <HStack spacing={2} mb={5}>
          <Box w="6px" h="6px" borderRadius="full" bg="app.accent" boxShadow="0 0 8px var(--chakra-colors-app-accent)" />
          <Text fontSize="xs" fontWeight="semibold" letterSpacing="wide" color="app.muted" textTransform="uppercase">
            Price oracle
          </Text>
        </HStack>
        <Text
          fontSize={{ base: "4xl", md: "5xl" }}
          fontWeight="extrabold"
          letterSpacing="tight"
          mb={3}
          bgGradient="linear(to-r, app.text, app.accent)"
          bgClip="text"
        >
          Prices
        </Text>
        <Text color="app.muted" fontSize="lg">
          Live USD prices for Stellar assets, aggregated from the DEX orderbook, CoinGecko, and CoinMarketCap.
        </Text>
      </Box>

      {publicKey && (
        <Box
          w="100%"
          maxW="800px"
          border="1px solid"
          borderColor="app.border"
          borderRadius="card"
          bg="app.surface"
          boxShadow="card"
          p={6}
        >
          <HStack spacing={2} mb={4}>
            <Box w="6px" h="6px" borderRadius="full" bg="app.accent" boxShadow="0 0 8px var(--chakra-colors-app-accent)" />
            <Text fontSize="xs" fontWeight="semibold" letterSpacing="wide" color="app.muted" textTransform="uppercase">
              Portfolio value
            </Text>
          </HStack>

          {balancesLoading ? (
            <Flex align="center" gap={2}>
              <Spinner size="sm" color="app.accent" />
              <Text fontSize="sm" color="app.muted">Loading balances…</Text>
            </Flex>
          ) : balances && balances.length > 0 ? (
            <VStack align="stretch" spacing={4}>
              <Stat>
                <StatLabel color="app.muted" fontSize="sm">Total estimated value</StatLabel>
                <StatNumber
                  fontSize="3xl"
                  fontWeight="extrabold"
                  color="app.accent"
                  sx={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {portfolioValue !== null ? formatUsd(portfolioValue) : "—"}
                </StatNumber>
              </Stat>

              <Divider borderColor="app.border" />

              <VStack align="stretch" spacing={2}>
                {balances.map((b) => {
                  const code = b.asset_code ?? (b.asset_type === "native" ? "XLM" : null);
                  if (!code) return null;
                  const price = portfolioPrices?.[code] ?? null;
                  const amount = parseFloat(b.balance);
                  const value = price !== null ? amount * price : null;
                  return (
                    <Flex key={`${code}-${b.asset_issuer ?? "native"}`} justify="space-between" align="center">
                      <HStack spacing={2}>
                        <Tooltip
                          label={b.asset_issuer ?? "native"}
                          isDisabled={!b.asset_issuer}
                          placement="top"
                        >
                          <Text fontWeight="semibold" fontSize="sm">{code}</Text>
                        </Tooltip>
                        <Text fontSize="xs" color="app.muted">
                          {amount.toLocaleString(undefined, { maximumFractionDigits: 7 })}
                        </Text>
                      </HStack>
                      <Text fontSize="sm" color={value !== null ? "app.text" : "app.muted"} sx={{ fontVariantNumeric: "tabular-nums" }}>
                        {value !== null ? formatUsd(value) : "—"}
                      </Text>
                    </Flex>
                  );
                })}
              </VStack>
            </VStack>
          ) : (
            <Text fontSize="sm" color="app.muted">No token balances found for this wallet.</Text>
          )}
        </Box>
      )}

      <Box
        as="form"
        onSubmit={handleSubmit}
        w="100%"
        maxW="800px"
        border="1px solid"
        borderColor="app.border"
        borderRadius="card"
        bg="app.surface"
        boxShadow="card"
        p={6}
      >
        <Flex gap={3} direction={{ base: "column", md: "row" }} align={{ md: "flex-end" }}>
          <Box flex={1}>
            <Text fontSize="sm" color="app.muted" mb={1}>Asset code</Text>
            <Input
              value={assetCode}
              onChange={(e) => setAssetCode(e.target.value)}
              placeholder="XLM, USDC…"
              borderColor="app.border"
              bg="app.inputBg"
              _hover={{ borderColor: "app.accent" }}
              _focus={{ boxShadow: "none", borderColor: "app.accent" }}
            />
          </Box>
          <Box flex={2}>
            <Text fontSize="sm" color="app.muted" mb={1}>Issuer (optional, not needed for XLM)</Text>
            <Input
              value={issuer}
              onChange={(e) => setIssuer(e.target.value)}
              placeholder="G..."
              fontFamily="mono"
              fontSize="sm"
              borderColor="app.border"
              bg="app.inputBg"
              _hover={{ borderColor: "app.accent" }}
              _focus={{ boxShadow: "none", borderColor: "app.accent" }}
            />
          </Box>
          <Button
            type="submit"
            bg="app.accent"
            color="app.onAccent"
            _hover={{ opacity: 0.9 }}
            isLoading={isFetching}
            isDisabled={coolingDown}
          >
            Look up
          </Button>
        </Flex>
      </Box>

      <Box
        w="100%"
        maxW="800px"
        aria-busy={isFetching}
        // Dim (not replace) the current result while a new one loads (#567).
        opacity={isPlaceholderData ? 0.6 : 1}
        transition="opacity 0.2s ease"
      >
        {isLoading ? (
          <Flex justify="center" py={10}>
            <Spinner color="app.accent" size="xl" thickness="3px" />
          </Flex>
        ) : isError ? (
          <QueryErrorAlert
            error={error}
            onRetry={() => refetch()}
            isRetrying={isFetching}
            fallbackMessage="Failed to fetch price"
          />
        ) : data && data.price_usd === null ? (
          <Flex
            justify="center"
            py={12}
            border="1px dashed"
            borderColor="app.border"
            borderRadius="card"
            bg="app.surface"
          >
            <Text color="app.muted">
              No price data available for {data.asset_code} right now. Sources attempted:{" "}
              {data.sources_attempted.join(", ") || "none"}.
            </Text>
          </Flex>
        ) : data ? (
          <Box
            border="1px solid"
            borderColor="app.border"
            borderRadius="card"
            bg="app.surface"
            boxShadow="card"
            p={6}
          >
            <HStack justify="space-between" mb={4} flexWrap="wrap">
              <Text fontSize="2xl" fontWeight="bold">{data.asset_code}</Text>
              <Badge colorScheme={data.is_stale ? "yellow" : "green"} borderRadius="full" px={3} py={1}>
                {data.is_stale ? "Stale" : "Fresh"}
              </Badge>
            </HStack>
            <Text
              fontSize="4xl"
              fontWeight="extrabold"
              color="app.accent"
              mb={2}
              // Fixed-width digits so a changing price doesn't jitter the layout.
              sx={{ fontVariantNumeric: "tabular-nums" }}
            >
              {formatUsd(data.price_usd)}
            </Text>
            <Text fontSize="sm" color="app.muted" mb={1}>
              Source: {data.source} · fetched {new Date(data.fetched_at).toLocaleString()}
            </Text>
            {data.stale_warning && (
              <Alert status="warning" borderRadius="lg" mt={3} fontSize="sm">
                <AlertIcon />
                {data.stale_warning}
              </Alert>
            )}
            <Text fontSize="xs" color="app.muted" mt={4}>
              Sources attempted: {data.sources_attempted.join(", ") || "none"}
            </Text>
            {/* Price alerts live on /alerts; prefill it with this asset (#776). */}
            <Button
              as={NextLink}
              href={`/alerts?asset=${encodeURIComponent(data.asset_code)}`}
              size="sm"
              mt={4}
              variant="outline"
              borderColor="app.border"
              color="app.text"
              _hover={{ borderColor: "app.accent", color: "app.accent" }}
            >
              Set price alert for {data.asset_code}
            </Button>
          </Box>
        ) : (
          <Flex
            justify="center"
            py={12}
            border="1px dashed"
            borderColor="app.border"
            borderRadius="card"
            bg="app.surface"
          >
            <Text color="app.muted">Enter an asset code above and look up its price.</Text>
          </Flex>
        )}
      </Box>
    </Flex>
  );
}
