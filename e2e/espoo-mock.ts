/**
 * Fake responses of Espoo's booking API (Enkora getreservationevents) for the
 * end-to-end tests. The real API wraps events in { result: [...] } and gives
 * times as Helsinki wall-clock strings ("2026-12-15 14:30:00").
 */

const HELSINKI = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Helsinki',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

/**
 * Wednesday 16 Dec 2026 at 12:00 in Helsinki (10:00 UTC): every hall is open,
 * in Helsinki and on a UTC test runner alike. Tests whose results depend on
 * opening hours pin the page's clock to this with page.clock.setFixedTime.
 */
export const OPEN_HOURS_NOW = new Date('2026-12-16T10:00:00Z');

/** Helsinki wall-clock time offsetMin minutes from `base`, in the API's format. */
export const helsinkiTime = (offsetMin: number, base: Date = new Date()) =>
  HELSINKI.format(new Date(base.getTime() + offsetMin * 60_000));

/** A free-practice session from 30 minutes before `base` to 90 minutes after it. */
export const freePracticeNow = (base: Date = new Date()) => ({
  result: [
    {
      reservation_type_name: 'Vapaaharjoittelu',
      title: 'ESPOON LIIKUNTA ja URHEILU',
      resource_id: '1443',
      resource_ids_used: '1443',
      start: helsinkiTime(-30, base),
      end: helsinkiTime(90, base),
    },
  ],
});

export const noEvents = () => ({ result: [] });
