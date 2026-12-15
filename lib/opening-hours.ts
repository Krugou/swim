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
