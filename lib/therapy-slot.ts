import {
  isFreePractice as isFreePracticeReservation,
  type ReservationData,
} from '@/lib/hooks/use-reservation-data';
import { getOpeningHours, type OpeningHours } from '@/lib/opening-hours';

export const MIN_OFFSET_MS = 2 * 60 * 60 * 1000;
/** Far enough to reach the next morning's opening from an evening search. */
export const LOOKAHEAD_HOURS = 24;
const MIN_FREE_GAP_MS = 30 * 60 * 1000;

export type SlotKind = 'free-practice' | 'available';

export interface TherapySlot {
  kind: SlotKind;
  start: Date;
  /** When the slot ends; null when it runs past the fetched data. */
  end: Date | null;
  /** The hall's opening hours on the slot's day (when known). */
  hours?: OpeningHours | undefined;
  /** The hall is closed at the earliest wanted time; the slot starts at opening. */
  startsAtOpening?: boolean;
}

export interface TherapyCandidate extends TherapySlot {
  hallName: string;
  linkName: string;
  resourceId: string;
  latitude: number;
  longitude: number;
  distanceKm?: number | undefined;
  opening?: string | undefined;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Opening windows from the target's day until the horizon's day. */
const openWindows = (opening: string, from: number, to: number): OpeningHours[] => {
  const windows: OpeningHours[] = [];
  const day = new Date(from);
  day.setHours(12, 0, 0, 0);
  for (; day.getTime() - DAY_MS / 2 <= to; day.setTime(day.getTime() + DAY_MS)) {
    const hours = getOpeningHours(opening, day);
    if (hours && hours.close.getTime() > from) {
      windows.push(hours);
    }
  }
  return windows;
};

const isFreePractice = (r: ReservationData): boolean => isFreePracticeReservation(r);

/**
 * Finds the earliest usable slot starting at or after `now + minOffsetMs`.
 * Free-practice sessions win; otherwise the first gap of at least 30 minutes
 * between regular reservations is returned. Gaps are only trusted within the
 * fetched window (`now + lookaheadHours`).
 */
export const findNextSlot = (
  data: ReservationData[],
  now: Date = new Date(),
  minOffsetMs: number = MIN_OFFSET_MS,
  lookaheadHours: number = LOOKAHEAD_HOURS,
  opening?: string,
): TherapySlot | null => {
  if (opening) {
    return findNextSlotInOpeningHours(data, now, minOffsetMs, lookaheadHours, opening);
  }
  const target = now.getTime() + minOffsetMs;
  const horizon = now.getTime() + lookaheadHours * 60 * 60 * 1000;

  const items = data
    .map((r) => ({ r, start: new Date(r.start).getTime(), end: new Date(r.end).getTime() }))
    .filter((x) => !Number.isNaN(x.start) && !Number.isNaN(x.end))
    .sort((a, b) => a.start - b.start);

  const free = items.find((x) => isFreePractice(x.r) && x.end > target);
  if (free) {
    return {
      kind: 'free-practice',
      start: new Date(Math.max(free.start, target)),
      end: new Date(free.end),
    };
  }

  const busy = items.filter((x) => !isFreePractice(x.r));
  let cursor = target;
  for (const b of busy) {
    if (b.end <= cursor) {
      continue;
    }
    if (b.start - cursor >= MIN_FREE_GAP_MS) {
      return { kind: 'available', start: new Date(cursor), end: new Date(b.start) };
    }
    cursor = Math.max(cursor, b.end);
  }

  if (cursor + MIN_FREE_GAP_MS <= horizon) {
    return { kind: 'available', start: new Date(cursor), end: null };
  }
  return null;
};

/**
 * Like findNextSlot, but only inside the hall's opening hours: a slot never
 * runs past closing time, and when the hall is closed at the wanted time the
 * slot starts when it opens (if that is still within the fetched window).
 */
const findNextSlotInOpeningHours = (
  data: ReservationData[],
  now: Date,
  minOffsetMs: number,
  lookaheadHours: number,
  opening: string,
): TherapySlot | null => {
  const target = now.getTime() + minOffsetMs;
  const horizon = now.getTime() + lookaheadHours * 60 * 60 * 1000;
  const items = data
    .map((r) => ({ r, start: new Date(r.start).getTime(), end: new Date(r.end).getTime() }))
    .filter((x) => !Number.isNaN(x.start) && !Number.isNaN(x.end))
    .sort((a, b) => a.start - b.start);
  const busy = items.filter((x) => !isFreePractice(x.r));
  const freePractice = items.filter((x) => isFreePractice(x.r));

  for (const hours of openWindows(opening, target, horizon)) {
    const open = hours.open.getTime();
    const close = hours.close.getTime();
    const from = Math.max(open, target);
    if (from >= horizon) {
      break;
    }
    const startsAtOpening = open > target;

    const free = freePractice.find((x) => x.end > from && x.start < close);
    if (free) {
      return {
        kind: 'free-practice',
        start: new Date(Math.max(free.start, from)),
        end: new Date(Math.min(free.end, close)),
        hours,
        startsAtOpening: startsAtOpening && free.start <= open,
      };
    }

    let cursor = from;
    for (const b of busy) {
      if (b.end <= cursor || b.start >= close) {
        continue;
      }
      if (b.start - cursor >= MIN_FREE_GAP_MS) {
        return {
          kind: 'available',
          start: new Date(cursor),
          end: new Date(b.start),
          hours,
          startsAtOpening: startsAtOpening && cursor === open,
        };
      }
      cursor = Math.max(cursor, b.end);
    }
    // Free until closing, if the data reaches that far
    if (close - cursor >= MIN_FREE_GAP_MS && cursor < horizon) {
      return {
        kind: 'available',
        start: new Date(cursor),
        end: close <= horizon ? new Date(close) : null,
        hours,
        startsAtOpening: startsAtOpening && cursor === open,
      };
    }
  }
  return null;
};

export const pickBestCandidate = (candidates: TherapyCandidate[]): TherapyCandidate | null => {
  const sorted = [...candidates].sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === 'free-practice' ? -1 : 1;
    }
    const diff = a.start.getTime() - b.start.getTime();
    if (diff !== 0) {
      return diff;
    }
    return (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity);
  });
  return sorted[0] ?? null;
};
