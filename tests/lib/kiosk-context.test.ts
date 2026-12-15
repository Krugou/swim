import { describe, expect, it } from 'vitest';
import { isDark } from '@/lib/daylight';
import { getHallDay } from '@/lib/opening-hours';
import { precipitationFrom } from '@/lib/weather-service';

const OPENING = 'Mon-Fri: 6:00-21:00, Sat-Sun: 8:00-18:00';

describe('getHallDay', () => {
  it('gives the closing time while open', () => {
    const day = getHallDay(OPENING, new Date(2026, 11, 15, 12));
    expect(day).toMatchObject({ open: true });
    expect(day.open && day.closesAt.getHours()).toBe(21);
  });

  it('gives the next opening before opening and after closing', () => {
    const early = getHallDay(OPENING, new Date(2026, 11, 15, 5));
    expect(early.opensAt?.getDate()).toBe(15);
    expect(early.opensAt?.getHours()).toBe(6);

    // Friday night → Saturday 8:00
    const late = getHallDay(OPENING, new Date(2026, 11, 18, 22));
    expect(late).toMatchObject({ open: false });
    expect(late.opensAt?.getDate()).toBe(19);
    expect(late.opensAt?.getHours()).toBe(8);
  });

  it('knows no opening without opening hours', () => {
    expect(getHallDay(undefined, new Date(2026, 11, 15, 12))).toEqual({
      open: false,
      opensAt: null,
    });
  });
});

describe('isDark', () => {
  it('is dark on a December afternoon and light at noon', () => {
    expect(isDark(new Date(2026, 11, 15, 17))).toBe(true);
    expect(isDark(new Date(2026, 11, 15, 12))).toBe(false);
  });

  it('is light on a June evening', () => {
    expect(isDark(new Date(2026, 5, 20, 21))).toBe(false);
  });
});

describe('precipitationFrom', () => {
  it('reads snow, sleet and rain from the symbol code', () => {
    expect(precipitationFrom('lightsnowshowers_night')).toBe('snow');
    expect(precipitationFrom('sleet')).toBe('snow');
    expect(precipitationFrom('rainshowers_day')).toBe('rain');
    expect(precipitationFrom('cloudy')).toBeNull();
    expect(precipitationFrom(undefined)).toBeNull();
  });
});
