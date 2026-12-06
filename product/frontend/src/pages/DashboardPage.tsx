import { useEffect, useState } from 'react';

import { BenchmarkCharts } from '../components/benchmark/BenchmarkCharts';
import { BenchmarkTable } from '../components/benchmark/BenchmarkTable';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { MetricCard } from '../components/ui/MetricCard';
import { SelectInput } from '../components/ui/SelectInput';
import { StatusState } from '../components/ui/StatusState';
import { useBenchmarkData } from '../hooks/useBenchmarkData';
import { useBenchmarkFamilies } from '../hooks/useBenchmarkFamilies';
import type { DatasetName, SolverFilter } from '../types/api';
import { getAvailableMetrics, getMetricValue, type MetricKey } from '../utils/benchmark';
import { downloadCsv, downloadJson } from '../utils/exports';
import {
  formatNumber,
  formatRuntime,
  formatSolverLabel,
  getInstanceLabel,
  humanizeDataset,
} from '../utils/formatters';

// The dashboard starts with broad defaults and narrows from there.
const solverOptions = [
  { value: 'all', label: 'DPLL + CDCL' },
  { value: 'dpll', label: 'DPLL only' },
  { value: 'cdcl', label: 'CDCL only' },
];

const timeoutOptions = [
  { value: '1000', label: '1 second / file' },
  { value: '2000', label: '2 seconds / file' },
  { value: '5000', label: '5 seconds / file' },
  { value: '10000', label: '10 seconds / file' },
  { value: '20000', label: '20 seconds / file' },
  { value: '120000', label: '120 seconds / file' },
];

const limitOptions = [
  { value: 'all', label: 'All instances' },
  { value: '25', label: 'First 25' },
  { value: '100', label: 'First 100' },
  { value: '250', label: 'First 250' },
];

export function DashboardPage() {
  // Selection state controls which benchmark slice is requested from the backend.
  const { families, isLoading: areFamiliesLoading, error: familiesError } =
    useBenchmarkFamilies();
  const [dataset, setDataset] = useState<DatasetName>('');
  const [solver, setSolver] = useState<SolverFilter>('all');
  const [timeoutMs, setTimeoutMs] = useState(2_000);
  const [limit, setLimit] = useState<number | 'all'>('all');
  const [metric, setMetric] = useState<MetricKey>('runtime');

  useEffect(() => {
    if (families.length === 0) {
      return;
    }

    const datasetExists = families.some((family) => family.id === dataset);

    // Default to the first available family when the current one disappears.
    if (!datasetExists) {
      setDataset(families[0].id);
    }
  }, [families, dataset]);

  const activeFamily = families.find((family) => family.id === dataset) ?? null;
  const shouldLoadBenchmarkData = dataset !== '';
  const { records, meta, isLoading, error, refetch } = useBenchmarkData(
    dataset,
    solver,
    timeoutMs,
    limit,
  );
  const availableMetrics = getAvailableMetrics(records);

  useEffect(() => {
    if (availableMetrics.length === 0) {
      return;
    }

    const metricStillAvailable = availableMetrics.some((item) => item.key === metric);

    // Keep the selected metric valid when the returned data shape changes.
    if (!metricStillAvailable) {
      setMetric(availableMetrics[0].key);
    }
  }, [availableMetrics, metric]);

  const selectedMetric =
    availableMetrics.find((item) => item.key === metric) ?? availableMetrics[0];
  const solverCount = new Set(records.map((record) => record.solver)).size;
  const hasRecords = records.length > 0;
  // These derived values feed the headline cards above the charts.
  const fastestRun = records
    .filter((record) => record.runtime !== null)
    .sort((left, right) => (left.runtime ?? Infinity) - (right.runtime ?? Infinity))[0];
  const peakMetricRecord = records
    .filter((record) => getMetricValue(record, metric) !== null)
    .sort(
      (left, right) =>
        (getMetricValue(right, metric) ?? 0) - (getMetricValue(left, metric) ?? 0),
    )[0];
  const timeoutCount = records.filter((record) => record.result === 'TIMEOUT').length;
  const exportBaseName = `${dataset || 'benchmark'}-${solver}-${metric}`
    .replace(/\s+/g, '-')
    .replace(/\//g, '-')
    .toLowerCase();
  const metricSelectOptions = (availableMetrics.length > 0
    ? availableMetrics
    : [
        {
          key: 'runtime',
          label: 'Runtime',
          shortLabel: 'Runtime',
          description: '',
        },
      ]
  ).map((option) => ({
    value: option.key,
    label: option.label,
  }));
  const exportRows = records.map((record) => ({
    instance: record.instance,
    instancePath: record.instancePath,
    solver: record.solver,
    runtime: record.runtime,
    decisions: record.decisions,
    propagations: record.propagations,
    conflicts: record.conflicts,
    learnedClauses: record.learnedClauses,
    unitPropagations: record.unitPropagations,
    result: record.result,
  }));

  if (areFamiliesLoading) {
    return (
      <div className="page">
        <StatusState
          variant="loading"
          title="Loading benchmark catalog"
          description="Scanning the repository for available benchmark families."
        />
      </div>
    );
  }

  if (familiesError) {
    return (
      <div className="page">
        <StatusState
          variant="error"
          title="Benchmark catalog could not be loaded"
          description={familiesError}
        />
      </div>
    );
  }

  return (
    <div className="page">
      <section className="page-header">
        <div className="section-copy">
          <span className="eyebrow">Benchmark comparison dashboard</span>
          <h1>Compare a family</h1>
          <p>
            Families are discovered under <code>product/benchmarks/</code> at
            startup. Pick one, choose how many instances to run and how long each
            may take, then compare the two solvers across them.
          </p>
        </div>
      </section>

      <Card
        className="filter-card"
        title="Benchmark controls"
        description={
          activeFamily
            ? `${activeFamily.label} contains ${formatNumber(
                activeFamily.count,
              )} CNF instances in ${activeFamily.categoryLabel}.`
            : 'Select a benchmark family to begin.'
        }
      >
        {/* Filters, exports, and refresh actions stay together in one control panel. */}
        <div className="filter-grid filter-grid--wide">
          <SelectInput
            label="Benchmark family"
            value={dataset}
            options={families.map((family) => ({
              value: family.id,
              label: `${family.label} (${family.count})`,
            }))}
            helperText={
              activeFamily
                ? `${activeFamily.categoryLabel} family at ${activeFamily.path}`
                : 'Every CNF family in the repository is listed here.'
            }
            onChange={(event) => setDataset(event.target.value)}
          />

          <SelectInput
            label="Solver scope"
            value={solver}
            options={solverOptions}
            helperText="Use both solvers for a head-to-head comparison or isolate one trajectory."
            onChange={(event) => setSolver(event.target.value as SolverFilter)}
          />

          <SelectInput
            label="Instances"
            value={String(limit)}
            options={limitOptions}
            helperText="Use all repository files in the family, or reduce the slice while exploring."
            onChange={(event) =>
              setLimit(
                event.target.value === 'all' ? 'all' : Number(event.target.value),
              )
            }
          />

          <SelectInput
            label="Per-file timeout"
            value={String(timeoutMs)}
            options={timeoutOptions}
            helperText="Longer timeouts can recover more results, but large families will take longer."
            onChange={(event) => setTimeoutMs(Number(event.target.value))}
          />

          <SelectInput
            label="Metric"
            value={metric}
            options={metricSelectOptions}
            helperText={
              selectedMetric?.description ||
              'Select the metric displayed in the charts.'
            }
            onChange={(event) => setMetric(event.target.value as MetricKey)}
          />
        </div>

        <div className="toolbar">
          <Button variant="secondary" onClick={() => refetch()} disabled={!shouldLoadBenchmarkData}>
            Refresh data
          </Button>
          <Button
            variant="ghost"
            onClick={() =>
              downloadCsv(`${exportBaseName}.csv`, exportRows)
            }
            disabled={!hasRecords}
          >
            Export CSV
          </Button>
          <Button
            variant="ghost"
            onClick={() => downloadJson(`${exportBaseName}.json`, { meta, records })}
            disabled={!hasRecords}
          >
            Export JSON
          </Button>
        </div>
      </Card>

      {!shouldLoadBenchmarkData ? (
        <StatusState
          variant="empty"
          title="No benchmark family selected"
          description="Choose a benchmark family from the repository to start a run."
        />
      ) : isLoading ? (
        <StatusState
          variant="loading"
          title="Running benchmark family"
          description={`Fetching ${limit === 'all' ? 'all' : limit} instance${
            limit === 1 ? '' : 's'
          } from ${humanizeDataset(activeFamily?.label || dataset)} with a ${formatRuntime(
            timeoutMs,
          )} timeout per file.`}
        />
      ) : error ? (
        <StatusState
          variant="error"
          title="Benchmark data could not be loaded"
          description={error}
          action={
            <Button variant="secondary" onClick={() => refetch()}>
              Try again
            </Button>
          }
        />
      ) : !hasRecords ? (
        <StatusState
          variant="empty"
          title="No benchmark data yet"
          description="The backend returned an empty collection for the active filters."
        />
      ) : (
        <>
          <div className="stats-grid stats-grid--dashboard">
            <MetricCard
              label="Files returned"
              value={formatNumber(meta?.returnedFiles ?? records.length)}
              description={
                meta
                  ? `${formatNumber(meta.totalFiles)} total file(s) in this family.`
                  : 'Benchmark rows in the active dataset and solver selection.'
              }
            />
            <MetricCard
              label="Solvers compared"
              value={formatNumber(solverCount)}
              description="Distinct solvers represented in the current chart set."
            />
            <MetricCard
              label="Timeouts"
              value={formatNumber(timeoutCount)}
              description={`Instances that hit the ${formatRuntime(timeoutMs)} execution limit.`}
            />
            <MetricCard
              label="Fastest run"
              value={fastestRun ? formatRuntime(fastestRun.runtime) : '—'}
              description={
                fastestRun
                  ? `${formatSolverLabel(fastestRun.solver)} on ${getInstanceLabel(
                      fastestRun.instance,
                    )}`
                  : 'No runtime data available.'
              }
            />
            <MetricCard
              label={`Highest ${selectedMetric?.shortLabel.toLowerCase() || 'metric'}`}
              value={
                peakMetricRecord
                  ? selectedMetric?.key === 'runtime'
                    ? formatRuntime(getMetricValue(peakMetricRecord, metric))
                    : formatNumber(getMetricValue(peakMetricRecord, metric))
                  : '—'
              }
              description={
                peakMetricRecord
                  ? `${formatSolverLabel(peakMetricRecord.solver)} on ${getInstanceLabel(
                      peakMetricRecord.instance,
                    )}`
                  : 'No metric data available.'
              }
            />
          </div>

          <BenchmarkCharts
            records={records}
            metric={metric}
            metricLabel={selectedMetric?.label || 'Metric'}
          />

          <Card
            title="Benchmark results table"
            description="Every returned instance is listed below, including TIMEOUT rows for hard cases."
          >
            <BenchmarkTable records={records} />
          </Card>
        </>
      )}
    </div>
  );
}
