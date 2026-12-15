'use client';

import { useMemo } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { getLayoutQueryIds, type HallLayout } from '@/lib/pool-layouts';
import { parseBookings } from '@/lib/pool-status';
import { fetchEspooEvents, helsinkiDateString } from '@/lib/reservation-utils';

const REFRESH_MS = 5 * 60 * 1000;

const hallQuery = (layout: HallLayout, date: string) => {
  const resourceIds = getLayoutQueryIds(layout).join(',');
  return {
    queryKey: ['pool-map', resourceIds, date],
    queryFn: () => fetchEspooEvents(resourceIds, date),
    refetchInterval: REFRESH_MS,
  };
};

/** Today's bookings for every lane and part of one hall (shared by the map dialog and kiosk). */
export const useHallBookings = (layout: HallLayout, now: Date) => {
  const query = useQuery(hallQuery(layout, helsinkiDateString(now)));
  const bookings = useMemo(() => parseBookings(query.data ?? []), [query.data]);
  return { bookings, isLoading: query.isLoading, error: query.error };
};

/**
 * Today's bookings for several halls at once, so a slideshow can switch
 * between them instantly. `alsoOn[i]`, when given, adds that day's bookings
 * for hall i (e.g. tomorrow's, while the hall is closed for the night).
 */
export const useHallsBookings = (
  layouts: HallLayout[],
  now: Date,
  alsoOn: (Date | null)[] = [],
) => {
  const date = helsinkiDateString(now);
  const extraDates = layouts.map((_, i) => {
    const extra = alsoOn[i];
    const extraDate = extra ? helsinkiDateString(extra) : null;
    return extraDate && extraDate !== date ? extraDate : null;
  });
  const queries = useQueries({ queries: layouts.map((layout) => hallQuery(layout, date)) });
  const extraQueries = useQueries({
    queries: layouts.map((layout, i) => ({
      ...hallQuery(layout, extraDates[i] ?? date),
      enabled: extraDates[i] !== null,
    })),
  });
  return layouts.map((layout, i) => ({
    layout,
    bookings: parseBookings([
      ...(queries[i]?.data ?? []),
      ...(extraDates[i] ? (extraQueries[i]?.data ?? []) : []),
    ]),
    isLoading: queries[i]?.isLoading ?? true,
    error: queries[i]?.error ?? null,
  }));
};
