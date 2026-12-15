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

/** Helsinki wall-clock time offsetMin minutes from now, in the API's format. */
export const helsinkiTime = (offsetMin: number) =>
  HELSINKI.format(new Date(Date.now() + offsetMin * 60_000));

/** A free-practice session from 30 minutes ago to 90 minutes from now. */
export const freePracticeNow = () => ({
  result: [
    {
      reservation_type_name: 'Vapaaharjoittelu',
      title: 'ESPOON LIIKUNTA ja URHEILU',
      resource_id: '1443',
      resource_ids_used: '1443',
      start: helsinkiTime(-30),
      end: helsinkiTime(90),
    },
  ],
});

export const noEvents = () => ({ result: [] });
