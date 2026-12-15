import { useQuery } from '@tanstack/react-query';
import type { CrowdSummary } from '@/lib/crowd';

const basePath = process.env.NODE_ENV === 'production' ? '/swim' : '';

/** The last month's hourly busyness of every hall (see lib/crowd.ts). */
export const useCrowdSummary = () =>
  useQuery({
    queryKey: ['crowd-summary'],
    queryFn: async (): Promise<CrowdSummary> => {
      const response = await fetch(`${basePath}/data/summary/monthly.json`);
      if (!response.ok) {
        throw new Error(`Crowd summary error: ${response.status}`);
      }
      return response.json() as Promise<CrowdSummary>;
    },
    staleTime: 60 * 60 * 1000,
    retry: 1,
  });
