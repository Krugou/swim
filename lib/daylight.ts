/**
 * Rough sunrise and sunset in Espoo by month, in local time (hours), averaged
 * over the month. Good enough to switch the kiosk map between day and night.
 */
const SUN_BY_MONTH: [number, number][] = [
  [9.2, 15.6], // Jan
  [8.1, 17.0],
  [6.6, 18.3],
  [6.6, 20.4], // Apr (summer time)
  [5.0, 21.7],
  [4.0, 22.8],
  [4.4, 22.6],
  [5.6, 21.2],
  [7.0, 19.5],
  [8.2, 17.8],
  [8.5, 15.9],
  [9.3, 15.2], // Dec
];

/** True between sunset and sunrise in Espoo. */
export const isDark = (date: Date): boolean => {
  const [sunrise, sunset] = SUN_BY_MONTH[date.getMonth()] ?? [7, 19];
  const hour = date.getHours() + date.getMinutes() / 60;
  return hour < sunrise || hour >= sunset;
};
