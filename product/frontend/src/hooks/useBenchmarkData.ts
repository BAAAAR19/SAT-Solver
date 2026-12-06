import { useEffect, useState } from 'react';

import type {
  BenchmarkRecord,
  BenchmarkResponseMeta,
  DatasetName,
  SolverFilter,
} from '../types/api';
import { fetchBenchmarkRecords } from '../services/benchmarkService';

// Refetch benchmark data whenever the active filters change.
export function useBenchmarkData(
  dataset: DatasetName,
  solver: SolverFilter,
  timeoutMs: number,
  limit: number | 'all',
) {
  const [records, setRecords] = useState<BenchmarkRecord[]>([]);
  const [meta, setMeta] = useState<BenchmarkResponseMeta | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshIndex, setRefreshIndex] = useState(0);

  useEffect(() => {
    let isCancelled = false;

    async function load() {
      if (!dataset) {
        setRecords([]);
        setMeta(null);
        setError(null);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setError(null);

      try {
        const nextResult = await fetchBenchmarkRecords(dataset, solver, {
          timeoutMs,
          limit,
        });

        // Ignore stale responses when filters change quickly.
        if (!isCancelled) {
          setRecords(nextResult.records);
          setMeta(nextResult.meta);
        }
      } catch (loadError) {
        if (!isCancelled) {
          setRecords([]);
          setMeta(null);
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'Unable to load benchmark data.',
          );
        }
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
        }
      }
    }

    load();

    return () => {
      isCancelled = true;
    };
  }, [dataset, solver, timeoutMs, limit, refreshIndex]);

  return {
    records,
    meta,
    isLoading,
    error,
    refetch: () => setRefreshIndex((value) => value + 1),
  };
}
