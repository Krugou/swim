import { describe, expect, it } from 'vitest';
import { getFeatureRect, getHallLayout, getLayoutQueryIds, hallLayouts } from '@/lib/pool-layouts';
import { computeCellStates, parseBookings, summarizePool } from '@/lib/pool-status';
import type { EspooReservationEvent } from '@/lib/reservation-utils';
import { swimmingHallData } from '@/lib/swimming-halls-data';

const event = (
  start: string,
  end: string,
  used: string,
  title = 'CETUS ESPOO RY',
  type = 'Harjoitusvaraus',
): EspooReservationEvent => ({
  reservation_type_name: type,
  title,
  resource_id: '1428',
  resource_ids_used: used,
  start: `2026-12-15 ${start}:00`,
  end: `2026-12-15 ${end}:00`,
});

// 17:00 in Helsinki (UTC+2 in December)
const at = new Date('2026-12-15T15:00:00.000Z');
const matinkyla = getHallLayout('Matinkylän uimahalli')!;

describe('pool layouts', () => {
  it('belong to known halls and have unique cell ids', () => {
    const hallNames = swimmingHallData.map((h) => h.swimmingHallName);
    const ids = hallLayouts.flatMap((l) => l.pools.flatMap((p) => p.cells.map((c) => c.id)));

    for (const layout of hallLayouts) {
      expect(hallNames).toContain(layout.hallName);
    }
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps every cell inside its pool and covered by the whole-pool booking', () => {
    for (const pool of hallLayouts.flatMap((l) => l.pools)) {
      for (const cell of pool.cells) {
        expect(cell.covers).toContain(pool.resourceId);
        expect(cell.x).toBeGreaterThanOrEqual(pool.x);
        expect(cell.y).toBeGreaterThanOrEqual(pool.y);
        expect(cell.x + cell.w).toBeLessThanOrEqual(pool.x + pool.w + 1e-9);
        expect(cell.y + cell.h).toBeLessThanOrEqual(pool.y + pool.h + 1e-9);
      }
    }
  });

  it('keeps pools and hall features from overlapping', () => {
    for (const layout of hallLayouts) {
      const rects = [
        ...layout.pools.map((p) => ({ id: p.id, x: p.x, y: p.y, w: p.w, h: p.h })),
        ...(layout.features ?? [])
          // Windows run along the wall and diving boards hang over the water
          .filter((f) => f.kind !== 'windows' && f.kind !== 'divingBoard')
          .map((f) => ({ id: f.id, ...getFeatureRect(f) })),
      ];
      for (const [i, a] of rects.entries()) {
        for (const b of rects.slice(i + 1)) {
          const overlaps = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
          expect(overlaps, `${a.id} overlaps ${b.id}`).toBe(false);
        }
      }
    }
  });

  it('queries every lane, section and pool once', () => {
    const ids = getLayoutQueryIds(matinkyla);

    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining(['1428', '1429', '1436', '1414', '1419', '1443']));
  });
});

describe('computeCellStates', () => {
  it('blocks only the 25 m part of a lane for a 25 m lane booking', () => {
    const bookings = parseBookings([event('16:00', '18:00', '1420')]);
    const states = computeCellStates(matinkyla, bookings, at, true);

    expect(states['mk-50-25-1']).toMatchObject({ status: 'reserved' });
    expect(states['mk-50-23-1']).toMatchObject({ status: 'free' });
    expect(states['mk-50-25-2']).toMatchObject({ status: 'free' });
  });

  it('blocks both parts of a lane booked for 50 m', () => {
    const states = computeCellStates(
      matinkyla,
      parseBookings([event('16:00', '18:00', '1429')]),
      at,
      true,
    );

    expect(states['mk-50-25-1']?.status).toBe('reserved');
    expect(states['mk-50-23-1']?.status).toBe('reserved');
  });

  it('blocks every lane for a whole-pool booking, but not the other pools', () => {
    const states = computeCellStates(
      matinkyla,
      parseBookings([event('16:30', '17:30', '1428')]),
      at,
      true,
    );

    const laneCells = matinkyla.pools
      .find((p) => p.id === 'mk-50')!
      .cells.map((c) => states[c.id]?.status);
    expect(new Set(laneCells)).toEqual(new Set(['reserved']));
    expect(states['mk-therapy-all']?.status).toBe('free');
  });

  it('reports when a reserved cell frees up across back-to-back bookings', () => {
    const bookings = parseBookings([
      event('16:00', '17:30', '1443'),
      event('17:30', '18:15', '1443', 'Another club'),
    ]);
    const state = computeCellStates(matinkyla, bookings, at, true)['mk-therapy-all'];

    expect(state?.status).toBe('reserved');
    expect(state?.booking?.organization).toBe('CETUS ESPOO RY');
    expect(state?.until?.toISOString()).toBe('2026-12-15T16:15:00.000Z');
  });

  it('reports when a free cell gets booked next', () => {
    const state = computeCellStates(
      matinkyla,
      parseBookings([event('19:00', '20:00', '1440')]),
      at,
      true,
    )['mk-teach-part-1'];

    expect(state).toEqual({ status: 'free', until: new Date('2026-12-15T17:00:00.000Z') });
  });

  it('ignores filler events, free practice and duplicates', () => {
    const bookings = parseBookings([
      event('16:00', '18:00', '1443', 'Fake Event', 'Fake Event'),
      event('16:00', '18:00', '1440', 'Espoo', 'Vapaaharjoittelu'),
      event('19:00', '20:00', '1441'),
      event('19:00', '20:00', '1441'),
    ]);

    expect(bookings).toHaveLength(1);
  });

  it('marks everything closed when the hall is closed', () => {
    const states = computeCellStates(matinkyla, [], at, false);

    expect(new Set(Object.values(states).map((s) => s.status))).toEqual(new Set(['closed']));
  });

  it('marks outdoor pools closed out of season', () => {
    const leppavaara = getHallLayout('Leppävaaran uimahalli')!;
    const winter = computeCellStates(leppavaara, [], at, true);
    const summer = computeCellStates(leppavaara, [], new Date('2026-07-01T09:00:00.000Z'), true);

    expect(winter['lv-outdoor-lane-1']?.status).toBe('closed');
    expect(winter['lv-big-lane-1']?.status).toBe('free');
    expect(summer['lv-outdoor-lane-1']?.status).toBe('free');
  });
});

describe('summarizePool', () => {
  it('counts free and reserved cells and finds the next changes', () => {
    const bookings = parseBookings([
      event('16:00', '18:00', '1429'), // 50 m lane 1, both halves
      event('17:30', '19:00', '1433'), // 50 m lane 5 later
    ]);
    const states = computeCellStates(matinkyla, bookings, at, true);
    const pool = matinkyla.pools.find((p) => p.id === 'mk-50')!;
    const summary = summarizePool(pool, states);

    expect(summary).toMatchObject({ total: 16, reserved: 2, free: 14, closed: 0 });
    expect(summary.nextFreeAt?.toISOString()).toBe('2026-12-15T16:00:00.000Z');
    expect(summary.nextBookedAt?.toISOString()).toBe('2026-12-15T15:30:00.000Z');
  });

  it('counts everything closed when the hall is closed', () => {
    const pool = matinkyla.pools.find((p) => p.id === 'mk-50')!;
    const summary = summarizePool(pool, computeCellStates(matinkyla, [], at, false));

    expect(summary).toMatchObject({ free: 0, reserved: 0, closed: pool.cells.length });
  });
});
