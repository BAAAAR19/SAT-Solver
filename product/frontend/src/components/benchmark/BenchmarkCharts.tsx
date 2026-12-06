import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import type { BenchmarkRecord } from '../../types/api';
import {
  buildAverageComparisonData,
  buildLineChartData,
  type MetricKey,
} from '../../utils/benchmark';
import { formatNumber, formatRuntime, formatSolverLabel } from '../../utils/formatters';
import { Card } from '../ui/Card';

interface BenchmarkChartsProps {
  records: BenchmarkRecord[];
  metric: MetricKey;
  metricLabel: string;
}

// The same two colours the solvers carry everywhere else in this interface and
// in the accompanying paper, so a reader moving between them does not have to
// re-learn which line is which.
const solverColors: Record<string, string> = {
  dpll: '#2b5ce0',
  cdcl: '#c2410c',
};

const AXIS = '#76849a';
const GRID = 'rgba(118, 132, 154, 0.18)';

// A log axis cannot show zero, and a run can legitimately measure zero after
// rounding. Values are floored just below the smallest quantity the solver can
// report, which keeps them on the chart without inventing a magnitude.
const LOG_FLOOR = 0.001;

function floorForLog(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return null;
  }
  return value > 0 ? value : LOG_FLOOR;
}

function formatMetric(value: number | null | undefined, metric: MetricKey) {
  return metric === 'runtime' ? formatRuntime(value) : formatNumber(value);
}

function formatTooltipValue(value: unknown, metric: MetricKey) {
  const candidate = Array.isArray(value) ? value[0] : value;

  if (typeof candidate === 'number') {
    return candidate <= LOG_FLOOR ? '0' : formatMetric(candidate, metric);
  }

  if (typeof candidate === 'string' && candidate.trim() !== '') {
    const parsed = Number(candidate);
    return Number.isFinite(parsed) ? formatMetric(parsed, metric) : candidate;
  }

  return '—';
}

/** Compact axis ticks: 1k, 10k, 1M rather than long digit strings. */
function formatTick(value: number) {
  if (value <= LOG_FLOOR) return '0';
  if (value >= 1_000_000) return `${value / 1_000_000}M`;
  if (value >= 1_000) return `${value / 1_000}k`;
  if (value >= 1) return `${value}`;
  return `${value}`;
}

const tickStyle = {
  fill: AXIS,
  fontSize: 11,
  fontFamily: "'IBM Plex Mono', monospace",
};

export function BenchmarkCharts({
  records,
  metric,
  metricLabel,
}: BenchmarkChartsProps) {
  const rawLine = buildLineChartData(records, metric);
  const lineData = rawLine.map((row) => ({
    ...row,
    dpll: floorForLog(row.dpll as number | null),
    cdcl: floorForLog(row.cdcl as number | null),
  }));

  const averageData = buildAverageComparisonData(records, metric)
    // Fixed order, so the pair does not swap between families.
    .slice()
    .sort((a, b) => (a.solver === 'dpll' ? -1 : b.solver === 'dpll' ? 1 : 0))
    .map((entry) => ({ ...entry, value: floorForLog(entry.value) }));

  const hasLineData = lineData.some((row) => row.dpll !== null || row.cdcl !== null);

  return (
    <div className="dashboard-charts">
      <Card
        title={`${metricLabel} by instance`}
        description="Logarithmic, because the two solvers routinely differ by three or more orders of magnitude on the same family."
      >
        <div className="chart-panel">
          <ResponsiveContainer width="100%" height={320}>
            <LineChart data={lineData} margin={{ top: 12, right: 40, left: 4, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
              <XAxis
                dataKey="instance"
                tickLine={false}
                axisLine={{ stroke: GRID }}
                minTickGap={20}
                tick={tickStyle}
              />
              <YAxis
                scale={hasLineData ? 'log' : 'auto'}
                domain={hasLineData ? ['auto', 'auto'] : undefined}
                allowDataOverflow={false}
                tickLine={false}
                axisLine={false}
                tick={tickStyle}
                tickFormatter={formatTick}
                width={52}
              />
              <Tooltip
                formatter={(value) => formatTooltipValue(value, metric)}
                labelFormatter={(_, payload) =>
                  payload?.[0]?.payload?.fullInstance || 'Instance'
                }
                contentStyle={{
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: 12,
                  borderRadius: 4,
                  border: '1px solid #dfe4ea',
                }}
              />
              <Legend
                formatter={(value: string) => formatSolverLabel(value as 'dpll' | 'cdcl')}
                iconType="plainline"
                wrapperStyle={{ fontSize: 12, fontFamily: "'IBM Plex Sans', sans-serif" }}
              />
              {/* Straight segments, not a spline: the x axis is a list of
                  instances, so a curve between them would imply a trend
                  through values that do not exist. */}
              <Line
                type="linear"
                dataKey="dpll"
                name="dpll"
                stroke={solverColors.dpll}
                strokeWidth={2}
                dot={{ r: 2.5, strokeWidth: 0, fill: solverColors.dpll }}
                connectNulls
                isAnimationActive={false}
              />
              <Line
                type="linear"
                dataKey="cdcl"
                name="cdcl"
                stroke={solverColors.cdcl}
                strokeWidth={2}
                strokeDasharray="5 3"
                dot={{ r: 2.5, strokeWidth: 0, fill: solverColors.cdcl }}
                connectNulls
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card
        title={`Mean ${metricLabel.toLowerCase()}`}
        description="Averaged over the instances returned, so a family with timeouts is summarised by the runs that finished."
      >
        <div className="chart-panel">
          <ResponsiveContainer width="100%" height={320}>
            <BarChart data={averageData} margin={{ top: 12, right: 16, left: 4, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
              <XAxis
                dataKey="solver"
                tickLine={false}
                axisLine={{ stroke: GRID }}
                tickFormatter={(value: string) => formatSolverLabel(value as 'dpll' | 'cdcl')}
                tick={tickStyle}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                tick={tickStyle}
                tickFormatter={formatTick}
                width={52}
              />
              <Tooltip
                formatter={(value) => formatTooltipValue(value, metric)}
                cursor={{ fill: 'rgba(118, 132, 154, 0.08)' }}
                contentStyle={{
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: 12,
                  borderRadius: 4,
                  border: '1px solid #dfe4ea',
                }}
              />
              <Bar dataKey="value" radius={[3, 3, 0, 0]} isAnimationActive={false} maxBarSize={72}>
                {averageData.map((entry) => (
                  <Cell key={entry.solver} fill={solverColors[entry.solver] ?? AXIS} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  );
}
