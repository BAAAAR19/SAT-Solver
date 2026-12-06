import { useEffect, useState } from 'react';

import type { BenchmarkFamily } from '../types/api';
import { fetchBenchmarkFamilies } from '../services/benchmarkService';

// Load the available benchmark families once when the page mounts.
export function useBenchmarkFamilies() {
  const [families, setFamilies] = useState<BenchmarkFamily[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isCancelled = false;

    async function load() {
      setIsLoading(true);
      setError(null);

      try {
        const nextFamilies = await fetchBenchmarkFamilies();

        // Ignore late responses after the component unmounts.
        if (!isCancelled) {
          setFamilies(nextFamilies);
        }
      } catch (loadError) {
        if (!isCancelled) {
          setFamilies([]);
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'Unable to load benchmark families.',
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
  }, []);

  return {
    families,
    isLoading,
    error,
  };
}
