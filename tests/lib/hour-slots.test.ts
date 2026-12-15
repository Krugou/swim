import { describe, expect, it } from 'vitest';
import { buildHourSlots, type ReservationData } from '@/lib/hooks/use-reservation-data';

// Local times, so the test reads the same in any time zone
const at = (h: number, m = 0) => new Date(2026, 11, 15, h, m);
const res = (from: Date, to: Date, title = 'Harjoitusvaraus  Seura'): ReservationData => ({
  start: from.toISOString(),
  end: to.toISOString(),
  title,
});

describe('buildHourSlots', () => {
  // Keski-Espoo therapy pool on 15.12.2026: 14:30–15:30, 16:00–17:00, 19:45–20:30
  const therapyPool = [
    res(at(14, 30), at(15, 30)),
    res(at(16), at(17)),
    res(at(19, 45), at(20, 30)),
  ];

  it('gives each clock hour its own status instead of "anything booked so far"', () => {
    const slots = buildHourSlots(therapyPool, at(16, 2));

    expect(slots.map((s) => [s.hour, s.status])).toEqual([
      [16, 'reserved'],
      [17, 'free'],
      [18, 'free'],
      [19, 'partial'],
      [20, 'partial'],
      [21, 'free'],
    ]);
  });

  it('records which part of a partly booked hour is taken', () => {
    const slots = buildHourSlots(therapyPool, at(16, 2));

    expect(slots[3]?.reservedParts).toEqual([[0.75, 1]]);
    expect(slots[4]?.reservedParts).toEqual([[0, 0.5]]);
  });

  it('judges the current hour only from now on', () => {
    // 16:40, booking ends 17:00: the rest of the hour is fully booked
    expect(buildHourSlots(therapyPool, at(16, 40))[0]?.status).toBe('reserved');
    // 15:10, booking ends 15:30: the rest of the hour is partly free
    expect(buildHourSlots(therapyPool, at(15, 10))[0]?.status).toBe('partial');
    // 15:40: the 14:30–15:30 booking is over
    expect(buildHourSlots(therapyPool, at(15, 40))[0]?.status).toBe('free');
  });

  it('merges back-to-back bookings into a fully reserved hour', () => {
    const slots = buildHourSlots([res(at(18), at(18, 30)), res(at(18, 30), at(19))], at(17, 5));

    expect(slots[1]).toMatchObject({ hour: 18, status: 'reserved', reservedParts: [[0, 1]] });
  });

  it('does not count free practice as reserved, but flags it', () => {
    const slots = buildHourSlots(
      [res(at(7), at(20), 'Vapaaharjoittelu  ESPOON LIIKUNTA ja URHEILU')],
      at(16, 2),
    );

    expect(slots.every((s) => s.status === 'free')).toBe(true);
    // The session ends at 20:00
    expect(slots.map((s) => s.hasFreePractice)).toEqual([true, true, true, true, false, false]);
  });

  it('continues past midnight', () => {
    const slots = buildHourSlots([], at(22, 30));

    expect(slots.map((s) => s.hour)).toEqual([22, 23, 0, 1, 2, 3]);
  });
});
