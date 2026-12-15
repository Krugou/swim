/**
 * Typical busyness of a hall, from the site's own hourly history
 * (public/data/summary/*.json, written by the hourly data job). Values are
 * the average share of the hall's lanes and pools in use at that hour, 0–1.
 */

type HourlyAverages = Record<string, number>;

export interface CrowdSummary {
  halls: Record<
    string,
    {
      name: string;
      hourlyAverage?: HourlyAverages;
      weekdayAverage?: HourlyAverages;
      weekendAverage?: HourlyAverages;
    }
  >;
}

/** 0 (quiet) – 1 (busy) for the hall at `date`, or null without data. */
export const crowdLevel = (
  summary: CrowdSummary | null | undefined,
  hallName: string,
  date: Date,
): number | null => {
  const hall = Object.values(summary?.halls ?? {}).find((entry) => entry.name === hallName);
  if (!hall) {
    return null;
  }
  const weekend = date.getDay() === 0 || date.getDay() === 6;
  const byHour = (weekend ? hall.weekendAverage : hall.weekdayAverage) ?? hall.hourlyAverage;
  const value = byHour?.[String(date.getHours())];
  return typeof value === 'number' ? Math.min(1, Math.max(0, value)) : null;
};

/** How many swimmers to show in each free lane or pool part: 1–3. */
export const swimmersPerLane = (crowd: number | null) =>
  crowd === null ? 1 : 1 + Math.round(Math.min(1, crowd * 1.6) * 2);
