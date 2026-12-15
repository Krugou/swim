import type { ReservationData } from '@/lib/hooks/use-reservation-data';

/**
 * Client for Espoo's booking system (Enkora, espoovaraukset.espoo.fi).
 *
 * The public calendar loads events from `call/asiointi/getReservationEvents`.
 * The endpoint accepts GET with the same parameters as the page's POST, which
 * lets the existing CORS proxy forward it unchanged. One request returns one
 * day of events for any number of comma-separated resource IDs.
 */

export const ESPOO_API_BASE = 'https://espoovaraukset.espoo.fi/espoovaraukset/call/';
export const ESPOO_SERVICE_ID = '10'; // "Liikuntatilat" (sports facilities)
export const PROXY_BASE = 'https://proxy.aleksi-nokelainen.workers.dev/?url=';
export const FREE_PRACTICE_TYPE = 'Vapaaharjoittelu';
/** Filler events the server adds for gaps and closed hours. Never real bookings. */
const PLACEHOLDER_TITLE = 'Fake Event';
const TIME_ZONE = 'Europe/Helsinki';

export interface EspooReservationEvent {
  reservation_type_name: string;
  title: string;
  resource_id: string;
  /** Every resource the booking occupies, including parents and children. */
  resource_ids?: string[];
  /** The resource(s) actually booked, comma-separated. */
  resource_ids_used?: string;
  resource_name_html?: string;
  start: string; // "YYYY-MM-DD HH:MM:SS", Helsinki local time
  end: string;
}

interface EspooResponse<T> {
  result: T | false;
  errors: string[];
}

export const buildEventsUrl = (resourceIds: string, date: string): string => {
  const content = JSON.stringify([
    { service_id: ESPOO_SERVICE_ID, resource_id: resourceIds, date },
  ]);
  const params = new URLSearchParams({ input_format: 'json', output_format: 'json', content });
  return `${ESPOO_API_BASE}asiointi/getreservationevents?${params.toString()}`;
};

// Using the worker proxy to bypass CORS (Espoo sends no CORS headers)
export const buildProxyUrl = (resourceIds: string, date: string): string =>
  `${PROXY_BASE}${encodeURIComponent(buildEventsUrl(resourceIds, date))}`;

interface DateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const helsinkiParts = (date: Date): DateParts => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((p) => p.type === type)?.value);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  };
};

/** Calendar date (YYYY-MM-DD) in Helsinki for the given instant. */
export const helsinkiDateString = (date: Date = new Date()): string => {
  const p = helsinkiParts(date);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
};

/** Converts the API's Helsinki wall-clock time ("2026-12-15 14:30:00") to an instant. */
export const parseHelsinkiTime = (value: string): Date => {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(value);
  if (!match) {
    return new Date(Number.NaN);
  }
  const [, y, mo, d, h, mi, s] = match.map(Number) as number[];
  const asUtc = Date.UTC(y!, mo! - 1, d!, h!, mi!, s ?? 0);
  // Offset of Helsinki from UTC around that moment (handles DST)
  const p = helsinkiParts(new Date(asUtc));
  const offset = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - asUtc;
  return new Date(asUtc - offset);
};

/** Helsinki dates covering [from, to], so windows that cross midnight fetch both days. */
export const getDatesInWindow = (from: Date, to: Date): string[] => {
  const dates: string[] = [];
  for (let t = from.getTime(); t <= to.getTime() + 1; t += 6 * 60 * 60 * 1000) {
    const date = helsinkiDateString(new Date(t));
    if (!dates.includes(date)) {
      dates.push(date);
    }
  }
  const last = helsinkiDateString(to);
  if (!dates.includes(last)) {
    dates.push(last);
  }
  return dates;
};

const stripHtml = (html: string): string =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const formatTime = (date: Date): string => {
  const p = helsinkiParts(date);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
};

export const isPlaceholderEvent = (event: EspooReservationEvent): boolean =>
  event.title === PLACEHOLDER_TITLE || event.reservation_type_name === PLACEHOLDER_TITLE;

export const toReservationData = (event: EspooReservationEvent): ReservationData => {
  const start = parseHelsinkiTime(event.start);
  const end = parseHelsinkiTime(event.end);
  const fullResourceName = stripHtml(event.resource_name_html ?? '');
  // "Keski-Espoon uimahalli, terapia-allas" → "terapia-allas"
  const resourceName = fullResourceName.split(',').slice(1).join(',').trim() || fullResourceName;
  const type = event.reservation_type_name;
  const organization = event.title.trim();
  const timeRange = `${formatTime(start)} - ${formatTime(end)}`;
  return {
    start: start.toISOString(),
    end: end.toISOString(),
    // Type first, so a title check for free practice keeps working
    title: [type, organization, resourceName, timeRange].filter(Boolean).join('  '),
    reservationType: type,
    organization,
    resourceName,
    timeRange,
    resourceID: Number(event.resource_id),
  };
};

export const fetchEspooEvents = async (
  resourceIds: string,
  date: string,
  fetchImpl: typeof fetch = fetch,
): Promise<EspooReservationEvent[]> => {
  const response = await fetchImpl(buildProxyUrl(resourceIds, date));
  if (!response.ok) {
    throw new Error(`Failed to fetch reservation data: ${response.statusText}`);
  }
  const body = (await response.json()) as EspooResponse<EspooReservationEvent[]>;
  if (!Array.isArray(body.result)) {
    throw new Error(`Reservation API error: ${body.errors?.join('; ') || 'no result'}`);
  }
  return body.result;
};
