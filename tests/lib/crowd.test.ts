import { describe, expect, it } from 'vitest';
import { crowdLevel, swimmersPerLane, type CrowdSummary } from '@/lib/crowd';

const summary: CrowdSummary = {
  halls: {
    'keski-espoon-uimahalli': {
      name: 'Keski-Espoon uimahalli',
      hourlyAverage: { '9': 0.3 },
      weekdayAverage: { '9': 0.2, '18': 0.6 },
      weekendAverage: { '9': 0.5 },
    },
  },
};

describe('crowdLevel', () => {
  it('uses the weekday or weekend average for the hour', () => {
    // 2026-12-15 is a Tuesday, 2026-12-19 a Saturday
    expect(crowdLevel(summary, 'Keski-Espoon uimahalli', new Date(2026, 11, 15, 9, 30))).toBe(0.2);
    expect(crowdLevel(summary, 'Keski-Espoon uimahalli', new Date(2026, 11, 19, 9, 30))).toBe(0.5);
  });

  it('returns null without data for the hall or the hour', () => {
    expect(crowdLevel(summary, 'Olarin uimahalli', new Date(2026, 11, 15, 9))).toBeNull();
    expect(crowdLevel(summary, 'Keski-Espoon uimahalli', new Date(2026, 11, 15, 3))).toBeNull();
    expect(crowdLevel(null, 'Keski-Espoon uimahalli', new Date(2026, 11, 15, 9))).toBeNull();
  });
});

describe('swimmersPerLane', () => {
  it('shows one swimmer when quiet or unknown and up to three when busy', () => {
    expect(swimmersPerLane(null)).toBe(1);
    expect(swimmersPerLane(0)).toBe(1);
    expect(swimmersPerLane(0.3)).toBe(2);
    expect(swimmersPerLane(0.7)).toBe(3);
  });
});
