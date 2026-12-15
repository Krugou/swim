'use client';

import { useQuery, useQueries } from '@tanstack/react-query';
import {
  fetchEspooEvents,
  FREE_PRACTICE_TYPE,
  getDatesInWindow,
  isPlaceholderEvent,
  toReservationData,
} from '@/lib/reservation-utils';

export interface ReservationData {
  start: string;
  end: string;
  title: string;
  eventTypeColor?: string;
  eventBorderColor?: string;
  id?: number;
  resourceID?: number;
  editable?: boolean;
  isOwn?: boolean;
  eventID?: number;
  reservationType?: string;
  organization?: string;
  resourceName?: string;
  timeRange?: string;
}

export interface ReservationDetails {
  organization: string;
  resourceName: string;
  timeRange: string;
}

export interface ReservationStatus {
  hasReservationInNext1Hour: boolean;
  hasReservationInNext2Hours: boolean;
  hasReservationInNext3Hours: boolean;
  hasReservationInNext4Hours: boolean;
  hasReservationInNext5Hours: boolean;
  hasReservationInNext6Hours: boolean;
  hasFreeReservation: boolean;
  isLoading: boolean;
  upcomingReservations?: ReservationDetails[];
  nextAvailableSlot?: string;
  currentReservationEnd?: string;
  currentReservationDuration?: number;
  isCurrentlyFreePractice?: boolean;
  error?: string;
  dataUpdatedAt?: number;
}

export type HourSlotStatus = 'free' | 'partial' | 'reserved';

/** One clock hour, e.g. 19:00–20:00, with the parts of it that are booked. */
export interface HourSlot {
  /** Clock hour (0–23) the slot starts at. */
  hour: number;
  status: HourSlotStatus;
  /** Booked parts of the hour as fractions 0–1, e.g. 19:45–20:00 → [0.75, 1]. */
  reservedParts: [number, number][];
  /** A free-practice session (open to everyone) runs during the hour. */
  hasFreePractice: boolean;
}

// Type for the result of analyzeReservations (without loading/error states)
export interface AnalyzedReservationData {
  hasReservationInNext1Hour: boolean;
  hasReservationInNext2Hours: boolean;
  hasReservationInNext3Hours: boolean;
  hasReservationInNext4Hours: boolean;
  hasReservationInNext5Hours: boolean;
  hasReservationInNext6Hours: boolean;
  hasFreeReservation: boolean;
  upcomingReservations?: ReservationDetails[];
  nextAvailableSlot?: string | undefined;
  currentReservationEnd?: string | undefined;
  currentReservationDuration?: number | undefined;
  isCurrentlyFreePractice?: boolean | undefined;
  /** The current hour and the next ones, each with its own booking status. */
  hourSlots: HourSlot[];
  /** The fetched reservations, for working out free times against opening hours. */
  reservations: ReservationData[];
}

// Constants
export const FREE_PRACTICE_TEXT = 'Vapaaharjoitte';
const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
export const HOUR_SLOT_COUNT = 6;
/** Fetch a day ahead, so a closed hall can show its next free time after opening. */
export const FETCH_AHEAD_HOURS = 24;

export const isFreePractice = (reservation: ReservationData): boolean =>
  reservation.reservationType === FREE_PRACTICE_TYPE ||
  reservation.title.includes(FREE_PRACTICE_TEXT);

// Parse reservation title to extract organization and resource details
const parseReservationTitle = (reservation: ReservationData): ReservationDetails => {
  if (reservation.organization !== undefined) {
    return {
      organization: reservation.organization || 'Unknown',
      resourceName: reservation.resourceName || 'Unknown',
      timeRange: reservation.timeRange ?? '',
    };
  }

  const { title } = reservation;
  const parts = title.split('  ').filter((part) => part.trim());

  let organization = 'Unknown';
  let resourceName = 'Unknown';
  let timeRange = '';

  if (parts.length >= 2 && parts[1]) {
    organization = parts[1].trim();
  }

  for (const part of parts) {
    if (part.includes(',')) {
      const resourcePart = part.split(',').slice(1).join(',').trim();
      if (resourcePart) {
        resourceName = resourcePart;
        break;
      }
    }
  }

  const lastPart = parts[parts.length - 1];
  if (lastPart?.includes('-')) {
    timeRange = lastPart.trim();
  }

  return { organization, resourceName, timeRange };
};

/**
 * Splits the coming hours into clock hours (the current one first) and works
 * out which parts of each are booked. Free-practice sessions are open to
 * everyone, so they do not make an hour reserved. For the current hour only
 * the time from now on counts when deciding between partial and reserved.
 */
export const buildHourSlots = (
  data: ReservationData[],
  now: Date = new Date(),
  count: number = HOUR_SLOT_COUNT,
): HourSlot[] => {
  const items = data
    .map((r) => ({ start: new Date(r.start).getTime(), end: new Date(r.end).getTime(), r }))
    .filter((x) => !Number.isNaN(x.start) && !Number.isNaN(x.end) && x.end > x.start);
  const firstSlot = new Date(now);
  firstSlot.setMinutes(0, 0, 0);

  return Array.from({ length: count }, (_, i) => {
    const slotStart = new Date(firstSlot);
    slotStart.setHours(firstSlot.getHours() + i);
    const start = slotStart.getTime();
    const end = start + HOUR_MS;

    // Booked intervals clipped to the hour, merged where they overlap
    const booked = items
      .filter((x) => !isFreePractice(x.r) && x.start < end && x.end > start)
      .map((x) => [Math.max(x.start, start), Math.min(x.end, end)] as [number, number])
      .sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const interval of booked) {
      const last = merged[merged.length - 1];
      if (last && interval[0] <= last[1]) {
        last[1] = Math.max(last[1], interval[1]);
      } else {
        merged.push([...interval]);
      }
    }

    const from = Math.max(start, now.getTime());
    const remaining = end - from;
    const bookedRemaining = merged.reduce(
      (sum, [a, b]) => sum + Math.max(0, Math.min(b, end) - Math.max(a, from)),
      0,
    );
    const status: HourSlotStatus =
      bookedRemaining <= 0
        ? 'free'
        : bookedRemaining >= remaining - 60 * 1000
          ? 'reserved'
          : 'partial';

    return {
      hour: slotStart.getHours(),
      status,
      reservedParts: merged.map(([a, b]) => [(a - start) / HOUR_MS, (b - start) / HOUR_MS]),
      hasFreePractice: items.some((x) => isFreePractice(x.r) && x.start < end && x.end > from),
    };
  });
};

export const analyzeReservations = (data: ReservationData[]): AnalyzedReservationData => {
  const currentTime = new Date();
  const oneHourFromNow = new Date(currentTime.getTime() + 60 * 60 * 1000);
  const twoHoursFromNow = new Date(currentTime.getTime() + 2 * 60 * 60 * 1000);
  const threeHoursFromNow = new Date(currentTime.getTime() + 3 * 60 * 60 * 1000);
  const fourHoursFromNow = new Date(currentTime.getTime() + 4 * 60 * 60 * 1000);
  const fiveHoursFromNow = new Date(currentTime.getTime() + 5 * 60 * 60 * 1000);
  const sixHoursFromNow = new Date(currentTime.getTime() + 6 * 60 * 60 * 1000);

  let hasReservationInNext1Hour = false;
  let hasReservationInNext2Hours = false;
  let hasReservationInNext3Hours = false;
  let hasReservationInNext4Hours = false;
  let hasReservationInNext5Hours = false;
  let hasReservationInNext6Hours = false;
  let hasFreeReservation = false;
  const upcomingReservations: ReservationDetails[] = [];
  let nextAvailableSlot: string | undefined;
  let currentReservationEnd: string | undefined;
  let currentReservationDuration: number | undefined;
  let isCurrentlyFreePractice = false;

  const sortedData = [...data].sort(
    (a, b) => new Date(a.start).getTime() - new Date(b.start).getTime(),
  );

  const currentReservation = sortedData.find((reservation) => {
    const reservationStart = new Date(reservation.start);
    const reservationEnd = new Date(reservation.end);
    return reservationStart <= currentTime && reservationEnd > currentTime;
  });

  if (currentReservation) {
    const reservationEnd = new Date(currentReservation.end);
    const minutesRemaining = Math.floor(
      (reservationEnd.getTime() - currentTime.getTime()) / (60 * 1000),
    );

    const hours = reservationEnd.getHours().toString().padStart(2, '0');
    const minutes = reservationEnd.getMinutes().toString().padStart(2, '0');
    currentReservationEnd = `${hours}:${minutes}`;
    currentReservationDuration = minutesRemaining;
    isCurrentlyFreePractice = isFreePractice(currentReservation);
  }

  sortedData.forEach((reservation) => {
    const reservationStart = new Date(reservation.start);
    const reservationEnd = new Date(reservation.end);

    if (reservationStart <= oneHourFromNow && reservationEnd > currentTime) {
      hasReservationInNext1Hour = true;
    }

    if (reservationStart <= twoHoursFromNow && reservationEnd > currentTime) {
      hasReservationInNext2Hours = true;
    }

    if (reservationStart <= threeHoursFromNow && reservationEnd > currentTime) {
      hasReservationInNext3Hours = true;
    }

    if (reservationStart <= fourHoursFromNow && reservationEnd > currentTime) {
      hasReservationInNext4Hours = true;
    }

    if (reservationStart <= fiveHoursFromNow && reservationEnd > currentTime) {
      hasReservationInNext5Hours = true;
    }

    if (reservationStart <= sixHoursFromNow && reservationEnd > currentTime) {
      hasReservationInNext6Hours = true;
    }

    // Only free practice that is running now or starts within six hours counts
    if (
      isFreePractice(reservation) &&
      reservationEnd > currentTime &&
      reservationStart <= sixHoursFromNow
    ) {
      hasFreeReservation = true;
    }

    if (
      reservationStart > currentTime &&
      reservationStart <= sixHoursFromNow &&
      upcomingReservations.length < 3
    ) {
      upcomingReservations.push(parseReservationTitle(reservation));
    }
  });

  if (sortedData.length > 0) {
    const firstFutureReservation = sortedData.find((r) => new Date(r.start) > currentTime);
    if (firstFutureReservation) {
      const minutesUntil = Math.floor(
        (new Date(firstFutureReservation.start).getTime() - currentTime.getTime()) / (60 * 1000),
      );
      if (minutesUntil > 15) {
        nextAvailableSlot = `${minutesUntil} min`;
      }
    }
  }

  return {
    hasReservationInNext1Hour,
    hasReservationInNext2Hours,
    hasReservationInNext3Hours,
    hasReservationInNext4Hours,
    hasReservationInNext5Hours,
    hasReservationInNext6Hours,
    hasFreeReservation,
    upcomingReservations,
    nextAvailableSlot,
    currentReservationEnd,
    currentReservationDuration,
    isCurrentlyFreePractice,
    hourSlots: buildHourSlots(data, currentTime),
    reservations: data,
  };
};

/**
 * Fetches reservations for one or more comma-separated resource IDs, covering
 * the last four hours up to `futureHours` ahead (one request per Helsinki day).
 */
export const fetchReservationData = async (
  resourceId: string,
  futureHours = FETCH_AHEAD_HOURS,
): Promise<ReservationData[]> => {
  const now = Date.now();
  const dates = getDatesInWindow(
    new Date(now - FOUR_HOURS_MS),
    new Date(now + futureHours * 60 * 60 * 1000),
  );

  const days = await Promise.all(dates.map((date) => fetchEspooEvents(resourceId, date)));

  return days
    .flat()
    .filter((event) => !isPlaceholderEvent(event))
    .map(toReservationData);
};

export const useReservationData = (resourceId: string) =>
  useQuery({
    queryKey: ['reservations', resourceId],
    queryFn: () => fetchReservationData(resourceId),
    select: (data) => analyzeReservations(data),
  });

// Hook for multiple resources (combines all resource data for a hall)
export const useMultipleReservationData = (resourceIds: string[]) => {
  const queries = useQueries({
    queries: resourceIds.map((id) => ({
      queryKey: ['reservations', id],
      queryFn: () => fetchReservationData(id),
    })),
  });

  const isLoading = queries.some((q) => q.isLoading);
  const error = queries.find((q) => q.error)?.error;
  const dataUpdatedAt = Math.min(...queries.map((q) => q.dataUpdatedAt || Date.now()));

  // Combine all reservation data
  const allReservations = queries.flatMap((q) => q.data || []);

  if (isLoading) {
    return {
      isLoading: true,
      error: undefined,
      data: undefined,
      dataUpdatedAt: undefined,
    };
  }

  if (error) {
    return {
      isLoading: false,
      error: error instanceof Error ? error.message : 'Failed to fetch reservations',
      data: undefined,
      dataUpdatedAt,
    };
  }

  return {
    isLoading: false,
    error: undefined,
    data: analyzeReservations(allReservations),
    dataUpdatedAt,
  };
};
