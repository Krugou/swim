import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  KIOSK_DESKTOP_QUERY,
  KIOSK_EXIT_GRACE_MS,
  isKioskDesktop,
  nextSlide,
  wantsKioskFromUrl,
  watchActivity,
  watchIdle,
} from '@/lib/kiosk';

const move = (target: EventTarget, x: number, y: number) => {
  const event = new Event('pointermove') as Event & { clientX: number; clientY: number };
  Object.assign(event, { clientX: x, clientY: y });
  target.dispatchEvent(event);
};

describe('kiosk mode', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('starts after the idle time and restarts the wait on activity', () => {
    const target = new EventTarget();
    const onIdle = vi.fn();
    const stop = watchIdle(target, 60_000, onIdle);

    vi.advanceTimersByTime(59_000);
    target.dispatchEvent(new Event('keydown'));
    vi.advanceTimersByTime(59_000);
    expect(onIdle).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1_000);
    expect(onIdle).toHaveBeenCalledTimes(1);

    stop();
    target.dispatchEvent(new Event('keydown'));
    vi.advanceTimersByTime(120_000);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('exits on input after the grace period and ignores mouse jitter', () => {
    const target = new EventTarget();
    const onActivity = vi.fn();
    let now = 0;
    watchActivity(target, onActivity, KIOSK_EXIT_GRACE_MS, () => now);

    target.dispatchEvent(new Event('pointerdown'));
    expect(onActivity).not.toHaveBeenCalled();

    now = KIOSK_EXIT_GRACE_MS;
    move(target, 100, 100);
    move(target, 110, 105);
    expect(onActivity).not.toHaveBeenCalled();

    move(target, 160, 140);
    expect(onActivity).toHaveBeenCalledTimes(1);

    target.dispatchEvent(new Event('keydown'));
    expect(onActivity).toHaveBeenCalledTimes(2);
  });

  it('starts by itself only on desktop screens', () => {
    expect(isKioskDesktop((query) => ({ matches: query === KIOSK_DESKTOP_QUERY }))).toBe(true);
    expect(isKioskDesktop(() => ({ matches: false }))).toBe(false);
    expect(isKioskDesktop(undefined)).toBe(false);
  });

  it('loops through the slides', () => {
    expect([0, 1, 2, 3].map((i) => nextSlide(i, 4))).toEqual([1, 2, 3, 0]);
    expect(nextSlide(0, 0)).toBe(0);
  });
});

describe('wantsKioskFromUrl', () => {
  it('starts kiosk mode for ?kiosk and ?kiosk=1', () => {
    expect(wantsKioskFromUrl('?kiosk')).toBe(true);
    expect(wantsKioskFromUrl('?kiosk=1')).toBe(true);
    expect(wantsKioskFromUrl('?lang=fi&kiosk=true')).toBe(true);
  });

  it('ignores a missing or switched-off parameter', () => {
    expect(wantsKioskFromUrl('')).toBe(false);
    expect(wantsKioskFromUrl('?kiosk=0')).toBe(false);
    expect(wantsKioskFromUrl('?kiosk=false')).toBe(false);
  });
});
