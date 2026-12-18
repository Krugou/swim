'use client';

import { useEffect, useState } from 'react';

const FALLBACK_FAMILY = 'system-ui, sans-serif';

/**
 * Builds a canvas `font` string that uses the page's actual body font.
 * next/font registers fonts under generated family names, so naming the
 * font directly ("Mona Sans") would not match; read the resolved family instead.
 */
export const canvasFont = (spec: string): string => {
  if (typeof document === 'undefined') {
    return `${spec} ${FALLBACK_FAMILY}`;
  }
  const family = getComputedStyle(document.body).fontFamily || FALLBACK_FAMILY;
  return `${spec} ${family}`;
};

/** Becomes true once web fonts have loaded, so canvases can redraw with them. */
export const useFontsReady = (): boolean => {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (!cancelled) {
        setReady(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return ready;
};
