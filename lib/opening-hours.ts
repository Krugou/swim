const DAY_INDEX: Record<string, number> = {
  sun: 0,
  mon: 1,
  tue: 2,
  wed: 3,
  thu: 4,
  fri: 5,
  sat: 6,
};

/** Whether a "Mon-Fri" / "Sat-Sun" / "Mon" day spec covers the weekday (0 = Sun). */
const coversDay = (daysSpec: string, day: number): boolean => {
  const lower = daysSpec.toLowerCase();
  if (lower.includes('-')) {
    const [from, to] = lower.split('-').map((d) => DAY_INDEX[d.trim().slice(0, 3)]);
    if (from === undefined || to === undefined) {
      return false;
    }
    return from <= to ? day >= from && day <= to : day >= from || day <= to;
  }
  return DAY_INDEX[lower.trim().slice(0, 3)] === day;
};

const parseMinutes = (time: string): number | null => {
  const [h, m] = time.trim().split(':').map(Number);
  if (h === undefined || Number.isNaN(h)) {
    return null;
  }
  return h * 60 + (m === undefined || Number.isNaN(m) ? 0 : m);
};

export interface OpeningHours {
  open: Date;
  close: Date;
}

/**
 * The hall's opening and closing time on the given day, from a string like
 * "Mon-Fri: 6:00-21:00, Sat-Sun: 8:00-18:00". Returns null when the hall is
 * closed that day (or no part of the string covers it).
 */
export const getOpeningHours = (opening: string, date: Date): OpeningHours | null => {
  for (const part of opening.split(',').map((p) => p.trim())) {
    const colon = part.indexOf(':');
    if (colon === -1 || !coversDay(part.slice(0, colon), date.getDay())) {
      continue;
    }
    const times = part.slice(colon + 1).trim();
    if (times.toLowerCase() === 'closed') {
      return null;
    }
    const [startStr, endStr] = times.split('-');
    const start = startStr ? parseMinutes(startStr) : null;
    const end = endStr ? parseMinutes(endStr) : null;
    if (start === null || end === null) {
      continue;
    }
    const at = (minutes: number) => {
      const d = new Date(date);
      d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
      return d;
    };
    return { open: at(start), close: at(end) };
  }
  return null;
};

export const checkIsOpen = (opening?: string, at: Date = new Date()): boolean => {
  if (!opening) {
    return true; // Default to open if no data
  }
  const hours = getOpeningHours(opening, at);
  return hours !== null && at >= hours.open && at < hours.close;
};

export type HallDay =
  { open: true; opensAt: Date; closesAt: Date } | { open: false; opensAt: Date | null };

/**
 * Whether the hall is open now, and when it closes or next opens (looking up
 * to a week ahead). Without opening hours the hall counts as closed with no
 * known opening, so callers can fall back to their own default.
 */
export const getHallDay = (opening: string | undefined, now: Date): HallDay => {
  if (!opening) {
    return { open: false, opensAt: null };
  }
  const today = getOpeningHours(opening, now);
  if (today && now >= today.open && now < today.close) {
    return { open: true, opensAt: today.open, closesAt: today.close };
  }
  if (today && now < today.open) {
    return { open: false, opensAt: today.open };
  }
  for (let days = 1; days <= 7; days += 1) {
    const day = new Date(now);
    day.setDate(day.getDate() + days);
    const hours = getOpeningHours(opening, day);
    if (hours) {
      return { open: false, opensAt: hours.open };
    }
  }
  return { open: false, opensAt: null };
};
