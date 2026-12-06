import type { DatasetName, SolveStatus, SolverName } from '../types/api';

// Shared formatting keeps numbers and labels consistent across the UI.
const numberFormatter = new Intl.NumberFormat('en-GB');
const naturalCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

export function compareNatural(a: string, b: string) {
  return naturalCollator.compare(a, b);
}

export function formatNumber(value: number | null | undefined) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '—';
  }

  return numberFormatter.format(value);
}

export function formatRuntime(value: number | null | undefined) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '—';
  }

  // The solver times at microsecond resolution, so sub-millisecond runs carry
  // real information and should not be rounded down to "0 ms".
  if (value === 0) {
    return '0 ms';
  }

  if (value < 1) {
    return `${(value * 1000).toFixed(0)} \u00b5s`;
  }

  if (value < 10) {
    return `${value.toFixed(2)} ms`;
  }

  if (value < 1000) {
    return `${value.toFixed(value < 100 ? 1 : 0)} ms`;
  }

  if (value < 60_000) {
    return `${(value / 1000).toFixed(value < 10_000 ? 2 : 1)} s`;
  }

  return `${(value / 60_000).toFixed(2)} min`;
}

export function getInstanceLabel(instance: string) {
  const segments = instance.split(/[\\/]/);
  return segments.at(-1) || instance;
}

export function formatSolverLabel(solver: SolverName) {
  return solver.toUpperCase();
}

export function humanizeDataset(dataset: DatasetName) {
  if (!dataset) {
    return 'Benchmark family';
  }

  const segments = dataset.split('/');
  return segments.at(-1) || dataset;
}

export function formatBoolean(value: boolean) {
  return value ? 'True' : 'False';
}

export function formatResultLabel(result: SolveStatus) {
  if (result === 'SAT') {
    return 'Satisfiable';
  }

  if (result === 'UNSAT') {
    return 'Unsatisfiable';
  }

  return 'Undecided (timeout)';
}

// Short label for the model-verification flag the solver reports.
export function formatVerification(flag: string | null | undefined) {
  if (flag === 'yes') {
    return 'Model verified against formula';
  }

  if (flag === 'NO') {
    return 'Model failed verification';
  }

  return 'No model to verify';
}
