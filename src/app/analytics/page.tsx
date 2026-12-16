"use client";

import { usePageTitle } from "@/hooks/usePageTitle";
import { downloadCsv, toCsv, type CsvColumn } from "@/lib/csv";
import {
  Box,
  Button,
  Card,
  CardBody,
  Flex,
  Grid,
  Heading,
  Progress,
  Stat,
  StatArrow,
  StatHelpText,
  StatLabel,
  StatNumber,
  Table,
  Tbody,
  Td,
  Text,
  Th,
  Thead,
  Tr,
} from "@chakra-ui/react";

const MOCK_STATS = {
  totalStaked: "125,000",
  totalRewards: "3,420",
  activeStakers: 47,
  avgApr: "12.4%",
  rewardChange: 8.2,
  stakerChange: -2.1,
};

const MOCK_POOLS = [
  { name: "USDC Pool", staked: "45,000", rewards: "1,230", apr: "11.2%", tvl: "$45,000" },
  { name: "XLM Pool", staked: "32,000", rewards: "890", apr: "13.8%", tvl: "$32,000" },
  { name: "AQUA Pool", staked: "28,000", rewards: "780", apr: "14.1%", tvl: "$28,000" },
  { name: "yXLM Pool", staked: "20,000", rewards: "520", apr: "10.5%", tvl: "$20,000" },
];

type PoolRow = (typeof MOCK_POOLS)[number];

const POOL_CSV_COLUMNS: CsvColumn<PoolRow>[] = [
  { header: "Pool", value: (p) => p.name },
  { header: "Staked", value: (p) => p.staked },
  { header: "Rewards", value: (p) => p.rewards },
  { header: "APR", value: (p) => p.apr },
  { header: "TVL", value: (p) => p.tvl },
];

interface ExperimentVariant {
  name: string;
  impressions: number;
  conversions: number;
}

interface Experiment {
  id: string;
  name: string;
  status: "running" | "completed" | "paused";
  variants: ExperimentVariant[];
}

const MOCK_EXPERIMENTS: Experiment[] = [
  {
    id: "exp-001",
    name: "Stake CTA button copy",
    status: "running",
    variants: [
      { name: "Control — Stake Now",    impressions: 1240, conversions: 186 },
      { name: "Variant A — Start Earning", impressions: 1253, conversions: 231 },
    ],
  },
  {
    id: "exp-002",
    name: "Reward distribution layout",
    status: "completed",
    variants: [
      { name: "Control — List view",  impressions: 980, conversions: 147 },
      { name: "Variant A — Card grid", impressions: 975, conversions: 195 },
    ],
  },
  {
    id: "exp-003",
    name: "Onboarding pool pre-selection",
    status: "paused",
    variants: [
      { name: "Control — No pre-selection", impressions: 620, conversions: 68 },
      { name: "Variant A — USDC pre-selected", impressions: 614, conversions: 92 },
    ],
  },
];

type ExperimentRow = { experiment: string; variant: string; impressions: number; conversions: number; rate: string };

const EXPERIMENT_CSV_COLUMNS: CsvColumn<ExperimentRow>[] = [
  { header: "Experiment",   value: (r) => r.experiment },
  { header: "Variant",      value: (r) => r.variant },
  { header: "Impressions",  value: (r) => String(r.impressions) },
  { header: "Conversions",  value: (r) => String(r.conversions) },
  { header: "Conv. Rate",   value: (r) => r.rate },
];

const STATUS_COLORS: Record<Experiment["status"], string> = {
  running:   "green.400",
  completed: "gray.400",
  paused:    "yellow.400",
};

export default function AnalyticsPage() {
  usePageTitle("Analytics");

  return (
    <Box p={6} maxW="1200px" mx="auto">
      <Heading size="lg" mb={6}>
        Staking Analytics
      </Heading>

      <Grid templateColumns={{ base: "1fr", md: "repeat(4, 1fr)" }} gap={4} mb={8}>
        <Card>
          <CardBody>
            <Stat>
              <StatLabel>Total Staked</StatLabel>
              <StatNumber>{MOCK_STATS.totalStaked}</StatNumber>
              <StatHelpText>
                <StatArrow type="increase" />
                {MOCK_STATS.rewardChange}%
              </StatHelpText>
            </Stat>
          </CardBody>
        </Card>

        <Card>
          <CardBody>
            <Stat>
              <StatLabel>Total Rewards</StatLabel>
              <StatNumber>{MOCK_STATS.totalRewards}</StatNumber>
              <StatHelpText>
                <StatArrow type="increase" />
                {MOCK_STATS.rewardChange}%
              </StatHelpText>
            </Stat>
          </CardBody>
        </Card>

        <Card>
          <CardBody>
            <Stat>
              <StatLabel>Active Stakers</StatLabel>
              <StatNumber>{MOCK_STATS.activeStakers}</StatNumber>
              <StatHelpText>
                <StatArrow type="decrease" />
                {Math.abs(MOCK_STATS.stakerChange)}%
              </StatHelpText>
            </Stat>
          </CardBody>
        </Card>

        <Card>
          <CardBody>
            <Stat>
              <StatLabel>Average APR</StatLabel>
              <StatNumber>{MOCK_STATS.avgApr}</StatNumber>
              <StatHelpText>Across all pools</StatHelpText>
            </Stat>
          </CardBody>
        </Card>
      </Grid>

      <Card mb={8}>
        <CardBody>
          <Flex justify="space-between" align="center" mb={4} gap={3} wrap="wrap">
            <Heading size="md">Pool Performance</Heading>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                downloadCsv("smartdrop-pool-performance.csv", toCsv(MOCK_POOLS, POOL_CSV_COLUMNS))
              }
            >
              Export CSV
            </Button>
          </Flex>
          <Table variant="simple">
            <Thead>
              <Tr>
                <Th>Pool</Th>
                <Th isNumeric>Staked</Th>
                <Th isNumeric>Rewards</Th>
                <Th isNumeric>APR</Th>
                <Th isNumeric>TVL</Th>
                <Th>Utilization</Th>
              </Tr>
            </Thead>
            <Tbody>
              {MOCK_POOLS.map((pool) => (
                <Tr key={pool.name}>
                  <Td fontWeight="medium">{pool.name}</Td>
                  <Td isNumeric>{pool.staked}</Td>
                  <Td isNumeric>{pool.rewards}</Td>
                  <Td isNumeric color="green.400">
                    {pool.apr}
                  </Td>
                  <Td isNumeric>{pool.tvl}</Td>
                  <Td>
                    <Progress
                      value={parseFloat(pool.apr) * 5}
                      size="sm"
                      colorScheme="teal"
                      borderRadius="full"
                    />
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </CardBody>
      </Card>

      <Card mb={8}>
        <CardBody>
          <Flex justify="space-between" align="center" mb={4} gap={3} wrap="wrap">
            <Heading size="md">A/B Testing Experiments</Heading>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                const rows: ExperimentRow[] = MOCK_EXPERIMENTS.flatMap((exp) =>
                  exp.variants.map((v) => ({
                    experiment: exp.name,
                    variant: v.name,
                    impressions: v.impressions,
                    conversions: v.conversions,
                    rate: `${((v.conversions / v.impressions) * 100).toFixed(1)}%`,
                  }))
                );
                downloadCsv("smartdrop-ab-experiments.csv", toCsv(rows, EXPERIMENT_CSV_COLUMNS));
              }}
            >
              Export CSV
            </Button>
          </Flex>

          {MOCK_EXPERIMENTS.map((exp) => {
            const control = exp.variants[0];
            const controlRate = control.conversions / control.impressions;

            return (
              <Box key={exp.id} mb={6} p={4} borderWidth="1px" borderRadius="md" borderColor="gray.700">
                <Flex align="center" gap={3} mb={3} wrap="wrap">
                  <Text fontWeight="semibold">{exp.name}</Text>
                  <Text fontSize="xs" color={STATUS_COLORS[exp.status]} textTransform="capitalize">
                    ● {exp.status}
                  </Text>
                </Flex>

                <Table variant="simple" size="sm">
                  <Thead>
                    <Tr>
                      <Th>Variant</Th>
                      <Th isNumeric>Impressions</Th>
                      <Th isNumeric>Conversions</Th>
                      <Th isNumeric>Conv. Rate</Th>
                      <Th isNumeric>Lift vs Control</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {exp.variants.map((variant, idx) => {
                      const rate = variant.conversions / variant.impressions;
                      const lift = idx === 0 ? null : ((rate - controlRate) / controlRate) * 100;
                      return (
                        <Tr key={variant.name}>
                          <Td>{variant.name}</Td>
                          <Td isNumeric>{variant.impressions.toLocaleString()}</Td>
                          <Td isNumeric>{variant.conversions.toLocaleString()}</Td>
                          <Td isNumeric>{(rate * 100).toFixed(1)}%</Td>
                          <Td isNumeric>
                            {lift === null ? (
                              <Text color="gray.500">—</Text>
                            ) : (
                              <Text color={lift >= 0 ? "green.400" : "red.400"}>
                                {lift >= 0 ? "+" : ""}
                                {lift.toFixed(1)}%
                              </Text>
                            )}
                          </Td>
                        </Tr>
                      );
                    })}
                  </Tbody>
                </Table>
              </Box>
            );
          })}
        </CardBody>
      </Card>

      <Card>
        <CardBody>
          <Heading size="md" mb={2}>
            Reward Distribution
          </Heading>
          <Text color="gray.400" mb={4}>
            Rewards are distributed proportionally to stake amount and duration.
          </Text>
          <Box>
            {MOCK_POOLS.map((pool) => {
              const pct = (parseFloat(pool.rewards.replace(",", "")) / parseFloat(MOCK_STATS.totalRewards.replace(",", ""))) * 100;
              return (
                <Box key={pool.name} mb={3}>
                  <Text fontSize="sm" mb={1}>
                    {pool.name} — {pct.toFixed(1)}%
                  </Text>
                  <Progress value={pct} size="sm" colorScheme="teal" borderRadius="full" />
                </Box>
              );
            })}
          </Box>
        </CardBody>
      </Card>
    </Box>
  );
}
