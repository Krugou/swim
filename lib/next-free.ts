import type { ReservationData } from '@/lib/hooks/use-reservation-data';
import { getHallDay, getOpeningHours } from '@/lib/opening-hours';
import { findNextSlot, type TherapySlot } from '@/lib/therapy-slot';

/** How far ahead to look for the next free time while the hall is closed. */
export const NEXT_FREE_LOOKAHEAD_HOURS = 24;
/** A free stretch shorter than this is not worth showing. */
const MIN_FREE_MINUTES = 15;

export type FreeStatus =
  /** Open now; free for this many minutes (until a booking or closing time). */
  | { kind: 'open'; freeMinutes: number | null }
  /** Closed now; the next free time during opening hours, if the data reaches it. */
  | { kind: 'closed'; next: TherapySlot | null; opensAt: Date | null };

/**
 * Whether a resource is usable now, taking the hall's opening hours into
 * account: while the hall is open the free time stops at closing time, and
 * while it is closed the next free time inside opening hours is given instead.
 * Without opening hours the hall counts as open, as elsewhere in the app.
 */
export const getFreeStatus = (
  data: ReservationData[],
  opening: string | undefined,
  now: Date = new Date(),
): FreeStatus => {
  const day = opening ? getHallDay(opening, now) : null;
  if (opening && day && !day.open) {
    return {
      kind: 'closed',
      next: findNextSlot(data, now, 0, NEXT_FREE_LOOKAHEAD_HOURS, opening),
      opensAt: day.opensAt,
    };
  }

  const t = now.getTime();
  const items = data
    .map((r) => ({ r, start: new Date(r.start).getTime(), end: new Date(r.end).getTime() }))
    .filter((x) => !Number.isNaN(x.start) && !Number.isNaN(x.end));
  if (items.some((x) => x.start <= t && x.end > t)) {
    return { kind: 'open', freeMinutes: null };
  }
  const nextStart = Math.min(...items.filter((x) => x.start > t).map((x) => x.start));
  const close = opening ? getOpeningHours(opening, now)?.close.getTime() : undefined;
  const until = Math.min(nextStart, close ?? Infinity);
  if (!Number.isFinite(until)) {
    return { kind: 'open', freeMinutes: null };
  }
  const minutes = Math.floor((until - t) / 60000);
  return { kind: 'open', freeMinutes: minutes > MIN_FREE_MINUTES ? minutes : null };
};
