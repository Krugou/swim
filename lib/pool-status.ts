import type { HallLayout, PoolArea } from '@/lib/pool-layouts';
import {
  FREE_PRACTICE_TYPE,
  isPlaceholderEvent,
  parseHelsinkiTime,
  type EspooReservationEvent,
} from '@/lib/reservation-utils';

export type CellStatus = 'free' | 'reserved' | 'closed';

export interface CellBooking {
  organization: string;
  type: string;
  start: Date;
  end: Date;
}

export interface CellState {
  status: CellStatus;
  /** The booking occupying the cell at the chosen time. */
  booking?: CellBooking;
  /** Reserved: when it frees up. Free: when the next booking starts (none = rest of day). */
  until?: Date;
}

interface ParsedBooking extends CellBooking {
  used: string[];
}

/**
 * Turns raw events into bookings. Querying several resources returns the same
 * booking once per resource, so duplicates are dropped. Server filler events
 * and free-practice sessions (open to everyone) are not bookings.
 */
export const parseBookings = (events: EspooReservationEvent[]): ParsedBooking[] => {
  const seen = new Set<string>();
  const bookings: ParsedBooking[] = [];
  for (const event of events) {
    if (isPlaceholderEvent(event) || event.reservation_type_name === FREE_PRACTICE_TYPE) {
      continue;
    }
    const used = (event.resource_ids_used || event.resource_id)
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
    const key = `${event.start}|${event.end}|${used.join(',')}|${event.title}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const start = parseHelsinkiTime(event.start);
    const end = parseHelsinkiTime(event.end);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      continue;
    }
    bookings.push({
      organization: event.title.trim(),
      type: event.reservation_type_name,
      start,
      end,
      used,
    });
  }
  return bookings.sort((a, b) => a.start.getTime() - b.start.getTime());
};

export const isInSeason = (pool: PoolArea, at: Date): boolean => {
  if (!pool.season) {
    return true;
  }
  const month = at.getMonth() + 1;
  return month >= pool.season.fromMonth && month <= pool.season.toMonth;
};

/**
 * Works out, for each cell of the layout, whether it is free, reserved or
 * closed at `at`. A cell is reserved when a booking's resource is the cell or
 * one of its parents (a lane, a pool section or the whole pool).
 */
export const computeCellStates = (
  layout: HallLayout,
  bookings: ParsedBooking[],
  at: Date,
  hallOpen: boolean,
): Record<string, CellState> => {
  const time = at.getTime();
  const states: Record<string, CellState> = {};

  for (const pool of layout.pools) {
    const poolOpen = hallOpen && isInSeason(pool, at);
    for (const cell of pool.cells) {
      if (!poolOpen) {
        states[cell.id] = { status: 'closed' };
        continue;
      }
      const covers = new Set(cell.covers);
      const relevant = bookings.filter((b) => b.used.some((id) => covers.has(id)));
      const current = relevant.find((b) => b.start.getTime() <= time && b.end.getTime() > time);

      if (current) {
        // Back-to-back bookings: report when the cell actually frees up
        let until = current.end;
        for (const b of relevant) {
          if (b.start.getTime() <= until.getTime() && b.end.getTime() > until.getTime()) {
            until = b.end;
          }
        }
        states[cell.id] = {
          status: 'reserved',
          booking: {
            organization: current.organization,
            type: current.type,
            start: current.start,
            end: current.end,
          },
          until,
        };
      } else {
        const next = relevant.find((b) => b.start.getTime() > time);
        states[cell.id] = next ? { status: 'free', until: next.start } : { status: 'free' };
      }
    }
  }
  return states;
};

export interface PoolSummary {
  total: number;
  free: number;
  reserved: number;
  closed: number;
  /** Earliest time a currently reserved cell frees up. */
  nextFreeAt?: Date;
  /** Earliest time a currently free cell gets booked. */
  nextBookedAt?: Date;
}

/** Counts a pool's cells by status and finds the next change, for the kiosk view. */
export const summarizePool = (pool: PoolArea, states: Record<string, CellState>): PoolSummary => {
  const summary: PoolSummary = { total: pool.cells.length, free: 0, reserved: 0, closed: 0 };
  for (const cell of pool.cells) {
    const state = states[cell.id];
    const status = state?.status ?? 'closed';
    summary[status] += 1;
    const until = state?.until;
    if (!until) {
      continue;
    }
    if (status === 'reserved' && (!summary.nextFreeAt || until < summary.nextFreeAt)) {
      summary.nextFreeAt = until;
    }
    if (status === 'free' && (!summary.nextBookedAt || until < summary.nextBookedAt)) {
      summary.nextBookedAt = until;
    }
  }
  return summary;
};
