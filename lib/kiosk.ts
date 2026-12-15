/** Kiosk mode: a full-screen slideshow of the pool maps for a screen nobody touches. */

/** Inactivity before kiosk mode starts by itself (desktop only). */
export const KIOSK_IDLE_MS = 60_000;
/** How long each hall stays on screen. */
export const KIOSK_SLIDE_MS = 15_000;
/** Ignore input right after kiosk mode starts (the click that started it, a settling mouse). */
export const KIOSK_EXIT_GRACE_MS = 1_500;
/** Mouse movement smaller than this does not count as activity. */
export const KIOSK_MOVE_THRESHOLD_PX = 24;

/**
 * Only large screens with a mouse start kiosk mode by themselves. Phones and
 * tablets often sit idle while someone reads, and they have no "screen on the wall" use.
 */
export const KIOSK_DESKTOP_QUERY = '(min-width: 1024px) and (hover: hover) and (pointer: fine)';

export const ACTIVITY_EVENTS = [
  'pointerdown',
  'pointermove',
  'keydown',
  'wheel',
  'touchstart',
  'scroll',
] as const;

export const isKioskDesktop = (matchMedia: ((query: string) => { matches: boolean }) | undefined) =>
  Boolean(matchMedia?.(KIOSK_DESKTOP_QUERY).matches);

export const nextSlide = (index: number, count: number) => (count > 0 ? (index + 1) % count : 0);

/**
 * Calls onIdle once after timeoutMs without activity on target. Any activity
 * event restarts the wait. Returns a function that stops watching.
 */
export const watchIdle = (
  target: EventTarget,
  timeoutMs: number,
  onIdle: () => void,
): (() => void) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const restart = () => {
    clearTimeout(timer);
    timer = setTimeout(onIdle, timeoutMs);
  };
  for (const name of ACTIVITY_EVENTS) {
    target.addEventListener(name, restart, { passive: true });
  }
  restart();
  return () => {
    clearTimeout(timer);
    for (const name of ACTIVITY_EVENTS) {
      target.removeEventListener(name, restart);
    }
  };
};

/**
 * Calls onActivity when someone uses the screen after the grace period: a key,
 * a click, a touch, scrolling or a real mouse move (small jitter is ignored).
 */
export const watchActivity = (
  target: EventTarget,
  onActivity: () => void,
  graceMs = KIOSK_EXIT_GRACE_MS,
  clock: () => number = Date.now,
): (() => void) => {
  const startedAt = clock();
  let origin: { x: number; y: number } | null = null;

  const handle = (event: Event) => {
    if (clock() - startedAt < graceMs) {
      return;
    }
    if (event.type === 'pointermove') {
      const { clientX, clientY } = event as PointerEvent;
      if (!origin) {
        origin = { x: clientX, y: clientY };
        return;
      }
      if (Math.hypot(clientX - origin.x, clientY - origin.y) < KIOSK_MOVE_THRESHOLD_PX) {
        return;
      }
    }
    onActivity();
  };
  const names = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;
  for (const name of names) {
    target.addEventListener(name, handle, { passive: true });
  }
  return () => {
    for (const name of names) {
      target.removeEventListener(name, handle);
    }
  };
};

/**
 * True when the page URL asks to start kiosk mode at once, e.g. `?kiosk` or
 * `?kiosk=1` (for wall screens). `?kiosk=0` and `?kiosk=false` don't.
 */
export const wantsKioskFromUrl = (search: string) => {
  const value = new URLSearchParams(search).get('kiosk');
  return value !== null && !['0', 'false', 'no', 'off'].includes(value.toLowerCase());
};
