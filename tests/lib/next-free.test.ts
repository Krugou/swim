import { describe, expect, it } from 'vitest';
import { getFreeStatus, isOutOfSeason } from '@/lib/next-free';
import type { ReservationData } from '@/lib/hooks/use-reservation-data';

const OPENING = 'Mon-Fri: 6:00-21:00, Sat-Sun: 8:00-18:00';

// Tuesday 15 Dec 2026, local time
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);
const booking = (start: Date, end: Date, title = 'Seura'): ReservationData => ({
  start: start.toISOString(),
  end: end.toISOString(),
  title,
});

describe('getFreeStatus', () => {
  it('stops the free time at closing time while open', () => {
    const status = getFreeStatus([], OPENING, at(15, 19, 0));
    expect(status).toEqual({ kind: 'open', freeMinutes: 120 });
  });

  it('stops the free time at the next booking when it comes before closing', () => {
    const status = getFreeStatus([booking(at(15, 19, 30), at(15, 20))], OPENING, at(15, 19));
    expect(status).toEqual({ kind: 'open', freeMinutes: 30 });
  });

  it('is not free during a booking', () => {
    const status = getFreeStatus([booking(at(15, 18), at(15, 20))], OPENING, at(15, 19));
    expect(status).toEqual({ kind: 'open', freeMinutes: null });
  });

  it('gives the next free time after opening while closed', () => {
    const status = getFreeStatus(
      [booking(at(16, 6), at(16, 8)), booking(at(16, 9), at(16, 10))],
      OPENING,
      at(15, 22),
    );
    expect(status.kind).toBe('closed');
    if (status.kind === 'closed') {
      expect(status.opensAt).toEqual(at(16, 6));
      expect(status.next?.start).toEqual(at(16, 8));
      expect(status.next?.end).toEqual(at(16, 9));
    }
  });

  it('is free from opening when nothing is booked in the morning', () => {
    const status = getFreeStatus([], OPENING, at(16, 5));
    expect(status.kind).toBe('closed');
    if (status.kind === 'closed') {
      expect(status.next?.start).toEqual(at(16, 6));
    }
  });

  it('counts as open without opening hours', () => {
    const status = getFreeStatus([], undefined, at(15, 23));
    expect(status).toEqual({ kind: 'open', freeMinutes: null });
  });
});

describe('isOutOfSeason', () => {
  it("is true for Leppävaara's outdoor pool in winter only", () => {
    expect(isOutOfSeason('1390', at(15, 12))).toBe(true);
    expect(isOutOfSeason('1390', new Date(2026, 6, 1))).toBe(false);
  });

  it('is false when an indoor pool is part of the resource', () => {
    expect(isOutOfSeason('1413,1390,1388', at(15, 12))).toBe(false);
  });
});
