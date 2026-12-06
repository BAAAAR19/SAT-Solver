import type { BenchmarkRecord } from '../types/api';
import { compareNatural, getInstanceLabel } from './formatters';

// Benchmark helpers prepare chart-friendly values and sorted records.
export type MetricKey =
  | 'runtime'
  | 'decisions'
  | 'propagations'
  | 'conflicts'
  | 'learnedClauses'
  | 'unitPropagations';

export interface MetricDefinition {
  key: MetricKey;
  label: string;
  shortLabel: string;
  description: string;
}

export const METRIC_DEFINITIONS: MetricDefinition[] = [
  {
    key: 'runtime',
    label: 'Runtime',
    shortLabel: 'Runtime',
    description: 'Elapsed execution time per benchmark instance.',
  },
  {
    key: 'decisions',
    label: 'Decisions',
    shortLabel: 'Decisions',
    description: 'Branching decisions taken by the solver.',
  },
  {
    key: 'propagations',
    label: 'Propagations',
    shortLabel: 'Propagations',
    description: 'Unit or watched-literal propagation work.',
  },
  {
    key: 'conflicts',
    label: 'Conflicts',
    shortLabel: 'Conflicts',
    description: 'Conflicts found while exploring the search tree.',
  },
  {
    key: 'learnedClauses',
    label: 'Learned clauses',
    shortLabel: 'Learned',
    description: 'Clauses learned during CDCL conflict analysis.',
  },
  {
    key: 'unitPropagations',
    label: 'Unit propagations',
    shortLabel: 'Unit props',
    description: 'Propagation count reported by DPLL-focused runs.',
  },
];

export function getMetricValue(record: BenchmarkRecord, metric: MetricKey) {
  return record[metric];
}

export function getAvailableMetrics(records: BenchmarkRecord[]) {
  // Only show metrics that exist in the current result set.
  return METRIC_DEFINITIONS.filter((metric) =>
    records.some((record) => getMetricValue(record, metric.key) !== null),
  );
}

export function sortBenchmarkRecords(records: BenchmarkRecord[]) {
  // Sort by instance first so DPLL and CDCL runs stay visually paired.
  return [...records].sort((left, right) => {
    const instanceCompare = compareNatural(left.instance, right.instance);

    if (instanceCompare !== 0) {
      return instanceCompare;
    }

    return compareNatural(left.solver, right.solver);
  });
}

export function buildLineChartData(records: BenchmarkRecord[], metric: MetricKey) {
  const rows = new Map<
    string,
    { instance: string; fullInstance: string; dpll: number | null; cdcl: number | null }
  >();

  // Merge per-solver rows into one chart row per benchmark instance.
  for (const record of sortBenchmarkRecords(records)) {
    const label = getInstanceLabel(record.instance);
    const existing = rows.get(record.instance) ?? {
      instance: label,
      fullInstance: record.instance,
      dpll: null,
      cdcl: null,
    };

    existing[record.solver] = getMetricValue(record, metric);
    rows.set(record.instance, existing);
  }

  return Array.from(rows.values());
}

export function buildAverageComparisonData(records: BenchmarkRecord[], metric: MetricKey) {
  const buckets: Record<
    string,
    { solver: string; total: number; count: number }
  > = {};

  // Average only the records that actually report the chosen metric.
  for (const record of records) {
    const value = getMetricValue(record, metric);

    if (value === null) {
      continue;
    }

    if (!buckets[record.solver]) {
      buckets[record.solver] = {
        solver: record.solver,
        total: 0,
        count: 0,
      };
    }

    buckets[record.solver].total += value;
    buckets[record.solver].count += 1;
  }

  return Object.values(buckets).map((bucket) => ({
    solver: bucket.solver,
    value: bucket.count > 0 ? bucket.total / bucket.count : 0,
  }));
}
