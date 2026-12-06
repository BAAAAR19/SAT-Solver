import type {
  BenchmarkApiRecord,
  BenchmarkFamily,
  BenchmarkRecord,
  BenchmarkResponseMeta,
  DatasetName,
  SolverFilter,
  SolverName,
} from '../types/api';
import { sortBenchmarkRecords } from '../utils/benchmark';
import { apiRequest } from './apiClient';

// These helpers normalise benchmark payloads from the backend.
export interface BenchmarkQueryOptions {
  timeoutMs: number;
  limit: number | 'all';
}

export interface BenchmarkQueryResult {
  records: BenchmarkRecord[];
  meta: BenchmarkResponseMeta | null;
}

// -----------------------------------------------------------------------------
// Normalisation helpers
// -----------------------------------------------------------------------------

function normalizeSolver(value: string | undefined, fallback: SolverName): SolverName {
  const lowerValue = value?.toLowerCase();

  if (lowerValue === 'dpll' || lowerValue === 'cdcl') {
    return lowerValue;
  }

  return fallback;
}

function normalizeNumber(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

function unwrapRecords(payload: unknown) {
  // Accept a couple of backend response shapes to keep the UI tolerant.
  if (Array.isArray(payload)) {
    return {
      rows: payload as BenchmarkApiRecord[],
      meta: null,
    };
  }

  if (payload && typeof payload === 'object') {
    const candidateResults = (payload as { results?: unknown }).results;
    const candidateData = (payload as { data?: unknown }).data;
    const candidateMeta = (payload as { meta?: BenchmarkResponseMeta }).meta ?? null;

    if (Array.isArray(candidateResults)) {
      return {
        rows: candidateResults as BenchmarkApiRecord[],
        meta: candidateMeta,
      };
    }

    if (Array.isArray(candidateData)) {
      return {
        rows: candidateData as BenchmarkApiRecord[],
        meta: candidateMeta,
      };
    }
  }

  throw new Error('Unexpected benchmark response format.');
}

function normalizeRecord(
  record: BenchmarkApiRecord,
  fallbackSolver: SolverName,
  index: number,
): BenchmarkRecord {
  const instance =
    (typeof record.instance === 'string' && record.instance) ||
    (typeof record.file === 'string' && record.file) ||
    `instance-${index + 1}`;

  const solver = normalizeSolver(record.solver, fallbackSolver);
  const unitPropagations = normalizeNumber(
    record.unit_props ?? record.unit_propagations,
  );

  // Convert each raw backend row into the shape used by the dashboard.
  return {
    id: `${solver}-${instance}-${index}`,
    instance,
    instancePath:
      typeof record.instancePath === 'string' ? record.instancePath : undefined,
    solver,
    runtime: normalizeNumber(record.runtime ?? record.time_ms),
    decisions: normalizeNumber(record.decisions),
    propagations: normalizeNumber(
      record.propagations ?? record.unit_props ?? record.unit_propagations,
    ),
    unitPropagations,
    conflicts: normalizeNumber(record.conflicts),
    learnedClauses: normalizeNumber(record.learned_clauses ?? record.learnedClauses),
    restarts: normalizeNumber(record.restarts),
    nodes: normalizeNumber(record.nodes),
    modelVerified:
      typeof record.model_verified === 'string' ? record.model_verified : null,
    result: typeof record.result === 'string' ? record.result : undefined,
    raw: record,
  };
}

export async function fetchBenchmarkFamilies() {
  const payload = await apiRequest<BenchmarkFamily[]>('/benchmark-families');

  // Group families neatly by category and then by label.
  return [...payload].sort((left, right) => {
    const categoryCompare = left.categoryLabel.localeCompare(right.categoryLabel);

    if (categoryCompare !== 0) {
      return categoryCompare;
    }

    return left.label.localeCompare(right.label, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  });
}

// -----------------------------------------------------------------------------
// Benchmark record loading
// -----------------------------------------------------------------------------

async function fetchBenchmarkRecordsForSolver(
  dataset: DatasetName,
  solver: SolverName,
  options: BenchmarkQueryOptions,
) {
  const params = new URLSearchParams({
    solver,
    dataset,
    timeoutMs: String(options.timeoutMs),
  });

  if (options.limit !== 'all') {
    params.set('limit', String(options.limit));
  }

  const payload = await apiRequest<unknown>(`/benchmark?${params.toString()}`);
  const { rows, meta } = unwrapRecords(payload);

  return {
    // Keep normalisation close to the fetch so hooks receive ready-to-use rows.
    records: rows.map((record, index) => normalizeRecord(record, solver, index)),
    meta,
  };
}

export async function fetchBenchmarkRecords(
  dataset: DatasetName,
  solverFilter: SolverFilter,
  options: BenchmarkQueryOptions,
): Promise<BenchmarkQueryResult> {
  const solvers: SolverName[] = solverFilter === 'all' ? ['dpll', 'cdcl'] : [solverFilter];

  // When both solvers are requested, one failure should not hide the other result.
  const responses = await Promise.allSettled(
    solvers.map((solver) => fetchBenchmarkRecordsForSolver(dataset, solver, options)),
  );

  const successfulResponses = responses.filter(
    (response): response is PromiseFulfilledResult<BenchmarkQueryResult> =>
      response.status === 'fulfilled',
  );
  const records = successfulResponses.flatMap((response) => response.value.records);

  if (records.length === 0) {
    // Both solvers usually fail the same way, so the messages are
    // de-duplicated: repeating one sentence twice reads as a rendering fault
    // rather than as two problems.
    const reasons = Array.from(
      new Set(
        responses
          .filter(
            (response): response is PromiseRejectedResult =>
              response.status === 'rejected',
          )
          .map((response) => response.reason)
          .map((reason) =>
            reason instanceof Error ? reason.message : 'Unknown benchmark error',
          ),
      ),
    ).join(' ');

    throw new Error(reasons || 'No benchmark data was returned by the backend.');
  }

  const meta =
    successfulResponses.length > 0
      ? successfulResponses[0].value.meta
      : null;

  return {
    // Return one merged, naturally sorted record list to the calling hook.
    records: sortBenchmarkRecords(records),
    meta,
  };
}
