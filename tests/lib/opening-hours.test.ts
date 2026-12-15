import { describe, expect, it } from 'vitest';
import type { ReservationData } from '@/lib/hooks/use-reservation-data';
import { checkIsOpen, getOpeningHours } from '@/lib/opening-hours';
import { findNextSlot } from '@/lib/therapy-slot';

const OPENING = 'Mon-Fri: 6:00-21:00, Sat-Sun: 8:00-18:00';
// Local times: 2026-12-15 is a Tuesday, 2026-12-19 a Saturday
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m);
const res = (from: Date, to: Date, title = 'Harjoitusvaraus  Seura'): ReservationData => ({
  start: from.toISOString(),
  end: to.toISOString(),
  title,
});

describe('getOpeningHours', () => {
  it('reads weekday and weekend hours', () => {
    expect(getOpeningHours(OPENING, at(15, 12))).toEqual({ open: at(15, 6), close: at(15, 21) });
    expect(getOpeningHours(OPENING, at(19, 12))).toEqual({ open: at(19, 8), close: at(19, 18) });
  });

  it('returns null on closed days', () => {
    expect(getOpeningHours('Mon-Fri: 6:00-21:00, Sat-Sun: closed', at(19, 12))).toBeNull();
  });

  it('checks whether the hall is open at a time', () => {
    expect(checkIsOpen(OPENING, at(15, 20, 59))).toBe(true);
    expect(checkIsOpen(OPENING, at(15, 21))).toBe(false);
    expect(checkIsOpen(undefined, at(15, 3))).toBe(true);
  });
});

describe('findNextSlot with opening hours', () => {
  it('ends a free slot at closing time and says so', () => {
    const slot = findNextSlot([], at(15, 16, 42), undefined, undefined, OPENING);

    expect(slot).toMatchObject({ kind: 'available', start: at(15, 18, 42), end: at(15, 21) });
    expect(slot?.hours).toEqual({ open: at(15, 6), close: at(15, 21) });
    expect(slot?.startsAtOpening).toBe(false);
  });

  it('starts at opening when the hall is closed at the wanted time', () => {
    const slot = findNextSlot(
      [res(at(16, 6), at(16, 7))],
      at(15, 20),
      undefined,
      undefined,
      OPENING,
    );

    // Closed 21–06; first booking 06–07, so the slot starts at 07:00 the next day
    expect(slot).toMatchObject({ kind: 'available', start: at(16, 7), end: null });
    expect(slot?.startsAtOpening).toBe(false);

    const empty = findNextSlot([], at(15, 20), undefined, undefined, OPENING);
    expect(empty).toMatchObject({ start: at(16, 6), end: null, startsAtOpening: true });
  });

  it('skips a booked evening and finds the next day within the window', () => {
    const slot = findNextSlot(
      [res(at(15, 18), at(15, 21))],
      at(15, 16),
      undefined,
      undefined,
      OPENING,
    );

    expect(slot).toMatchObject({ start: at(16, 6), startsAtOpening: true });
  });

  it('returns nothing when the next opening is past the fetched window', () => {
    expect(findNextSlot([], at(15, 19, 30), undefined, 6, OPENING)).toBeNull();
  });
});
