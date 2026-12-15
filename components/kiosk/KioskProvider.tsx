'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { KIOSK_DESKTOP_QUERY, KIOSK_IDLE_MS, wantsKioskFromUrl, watchIdle } from '@/lib/kiosk';

// three.js only loads when kiosk mode actually starts
const KioskSlideshow = dynamic(() => import('@/components/kiosk/KioskSlideshow'), { ssr: false });

interface KioskContextValue {
  active: boolean;
  start: () => void;
  stop: () => void;
}

const KioskContext = createContext<KioskContextValue>({
  active: false,
  start: () => {},
  stop: () => {},
});

export const useKiosk = () => useContext(KioskContext);

const enterFullscreen = () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  }
};

const leaveFullscreen = () => {
  if (document.fullscreenElement) {
    document.exitFullscreen?.().catch(() => {});
  }
};

/**
 * Owns kiosk mode for the whole site: the header button starts it, on
 * desktop screens it also starts after a minute without any input, and
 * `?kiosk` in the URL starts it straight away on any screen.
 */
export const KioskProvider = ({ children }: { children: React.ReactNode }) => {
  const [active, setActive] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);

  useEffect(() => {
    const query = window.matchMedia(KIOSK_DESKTOP_QUERY);
    const update = () => setIsDesktop(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  // Fast start from the URL. Browsers only allow full screen after a click,
  // so this shows the slideshow in the window (F11 makes it full screen).
  useEffect(() => {
    if (!wantsKioskFromUrl(window.location.search)) {
      return undefined;
    }
    const timer = window.setTimeout(() => setActive(true), 0);
    return () => window.clearTimeout(timer);
  }, []);

  // Idle start: desktop only, and not while kiosk mode is already showing
  useEffect(() => {
    if (!isDesktop || active) {
      return undefined;
    }
    return watchIdle(window, KIOSK_IDLE_MS, () => {
      if (document.visibilityState === 'visible') {
        setActive(true);
      }
    });
  }, [isDesktop, active]);

  // Started by hand: the click allows full screen
  const start = useCallback(() => {
    enterFullscreen();
    setActive(true);
  }, []);

  const stop = useCallback(() => {
    leaveFullscreen();
    setActive(false);
  }, []);

  const value = useMemo(() => ({ active, start, stop }), [active, start, stop]);

  return (
    <KioskContext.Provider value={value}>
      {children}
      {active ? <KioskSlideshow onExit={stop} /> : null}
    </KioskContext.Provider>
  );
};
