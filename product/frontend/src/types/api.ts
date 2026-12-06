// Shared frontend types for benchmark and solver responses.
export type SolverName = 'dpll' | 'cdcl';
// A run that exhausted its budget is a third outcome, distinct from UNSAT: the
// solver reached no verdict, and presenting it as one would be wrong.
export type SolveStatus = 'SAT' | 'UNSAT' | 'TIMEOUT';
export type SolverFilter = SolverName | 'all';
export type DatasetName = string;

export interface BenchmarkFamily {
  id: string;
  label: string;
  path: string;
  category: string;
  categoryLabel: string;
  count: number;
}

export interface BenchmarkApiRecord {
  instance?: string;
  instancePath?: string;
  file?: string;
  solver?: string;
  runtime?: number;
  time_ms?: number;
  decisions?: number;
  propagations?: number;
  unit_props?: number;
  unit_propagations?: number;
  conflicts?: number;
  learned_clauses?: number;
  learnedClauses?: number;
  restarts?: number;
  nodes?: number;
  model_verified?: string | null;
  result?: string;
  [key: string]: unknown;
}

export interface BenchmarkRecord {
  id: string;
  instance: string;
  instancePath?: string;
  solver: SolverName;
  runtime: number | null;
  decisions: number | null;
  propagations: number | null;
  unitPropagations: number | null;
  conflicts: number | null;
  learnedClauses: number | null;
  restarts: number | null;
  nodes: number | null;
  modelVerified: string | null;
  result?: string;
  raw: BenchmarkApiRecord;
}

export interface BenchmarkResponseMeta {
  dataset: string;
  label: string;
  category: string;
  categoryLabel: string;
  totalFiles: number;
  returnedFiles: number;
  timeoutMs: number;
  concurrency: number;
  limit: number | 'all';
  solver: SolverName;
  timeoutCount: number;
}

export interface SolveRequest {
  solver: SolverName;
  cnf: string;
  timeoutMs?: number;
}

export interface SolveApiResponse {
  result: SolveStatus;
  assignment?: Record<string, boolean | string | number>;
  stats?: {
    runtime?: number;
    time_ms?: number;
    decisions?: number;
    propagations?: number;
    unit_props?: number;
    unit_propagations?: number;
    conflicts?: number;
    learned_clauses?: number;
    learnedClauses?: number;
    restarts?: number;
    nodes?: number;
    runs?: number;
    model_verified?: string;
    [key: string]: number | string | undefined;
  };
}

export interface SolveResult {
  result: SolveStatus;
  assignment: Record<string, boolean>;
  stats: {
    runtime: number | null;
    decisions: number | null;
    propagations: number | null;
    unitPropagations: number | null;
    conflicts: number | null;
    learnedClauses: number | null;
    restarts: number | null;
    nodes: number | null;
    runs: number | null;
    // 'yes' when the returned model was checked clause by clause against the
    // formula, 'NO' if that check failed, 'n/a' when there is no model.
    modelVerified: string | null;
  };
}
