import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkIsOpen } from '@/lib/opening-hours';
import {
  buildProxyUrl,
  getDatesInWindow,
  helsinkiDateString,
  isPlaceholderEvent,
  parseHelsinkiTime,
  toReservationData,
} from '@/lib/reservation-utils';
import { slugify } from '@/lib/slugify';

afterEach(() => {
  vi.useRealTimers();
});

describe('slugify', () => {
  it('creates stable URL slugs from hall names', () => {
    expect(slugify('Matinkylän uimahalli')).toBe('matinkyln-uimahalli');
    expect(slugify('  Espoo   Hall!!  ')).toBe('espoo-hall');
  });
});

describe('checkIsOpen', () => {
  it('checks a weekday schedule at the current local time', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 26, 10, 30));

    expect(checkIsOpen('Mon-Fri: 06:00-21:00')).toBe(true);
  });

  it('treats the closing time as exclusive', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 26, 21, 0));

    expect(checkIsOpen('Mon-Fri: 06:00-21:00')).toBe(false);
  });

  it('uses the existing default when opening hours are unavailable', () => {
    expect(checkIsOpen()).toBe(true);
  });
});

describe('Espoo reservation API', () => {
  it('encodes the events request for the proxy', () => {
    const proxyUrl = new URL(buildProxyUrl('1443,1428', '2026-12-15'));
    const cityUrl = new URL(proxyUrl.searchParams.get('url') ?? '');

    expect(proxyUrl.origin).toBe('https://proxy.aleksi-nokelainen.workers.dev');
    expect(cityUrl.pathname).toBe('/espoovaraukset/call/asiointi/getreservationevents');
    expect(cityUrl.searchParams.get('output_format')).toBe('json');
    expect(JSON.parse(cityUrl.searchParams.get('content') ?? '')).toEqual([
      { service_id: '10', resource_id: '1443,1428', date: '2026-12-15' },
    ]);
  });

  it('reads API times as Helsinki time in winter and summer', () => {
    expect(parseHelsinkiTime('2026-12-15 14:30:00').toISOString()).toBe('2026-12-15T12:30:00.000Z');
    expect(parseHelsinkiTime('2026-07-01 08:00:00').toISOString()).toBe('2026-07-01T05:00:00.000Z');
  });

  it('uses the Helsinki calendar date', () => {
    expect(helsinkiDateString(new Date('2026-12-15T22:30:00.000Z'))).toBe('2026-12-16');
  });

  it('covers both days when the window crosses midnight', () => {
    expect(
      getDatesInWindow(new Date('2026-12-15T16:00:00.000Z'), new Date('2026-12-16T04:00:00.000Z')),
    ).toEqual(['2026-12-15', '2026-12-16']);
    expect(
      getDatesInWindow(new Date('2026-12-15T06:00:00.000Z'), new Date('2026-12-15T14:00:00.000Z')),
    ).toEqual(['2026-12-15']);
  });

  it('maps API events and recognises filler events', () => {
    const event = {
      reservation_type_name: 'Vapaaharjoittelu',
      title: 'ESPOON LIIKUNTA ja URHEILU',
      resource_id: '1373',
      resource_name_html:
        '<div class="event_resources_block"><span class="resource_name">Espoonlahden uimahalli, vapaaharjoittelukuntosali</span></div>',
      start: '2026-12-15 07:00:00',
      end: '2026-12-15 20:00:00',
    };

    expect(toReservationData(event)).toMatchObject({
      start: '2026-12-15T05:00:00.000Z',
      end: '2026-12-15T18:00:00.000Z',
      reservationType: 'Vapaaharjoittelu',
      organization: 'ESPOON LIIKUNTA ja URHEILU',
      resourceName: 'vapaaharjoittelukuntosali',
      timeRange: '07:00 - 20:00',
    });
    expect(isPlaceholderEvent(event)).toBe(false);
    expect(
      isPlaceholderEvent({ ...event, title: 'Fake Event', reservation_type_name: 'Fake Event' }),
    ).toBe(true);
  });
});
