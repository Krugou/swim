'use client';

import { useMemo } from 'react';
import { encode } from 'uqr';

interface KioskQrCodeProps {
  url: string;
  label: string;
}

/** A QR code for the site, drawn as one SVG path (dark modules on white). */
export const KioskQrCode = ({ url, label }: KioskQrCodeProps) => {
  const { path, size } = useMemo(() => {
    const qr = encode(url, { border: 1 });
    const parts: string[] = [];
    qr.data.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (dark) {
          parts.push(`M${x} ${y}h1v1h-1z`);
        }
      }),
    );
    return { path: parts.join(''), size: qr.size };
  }, [url]);

  return (
    <figure className="flex items-center gap-3">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="h-16 w-16 rounded-md bg-white p-0.5"
        shapeRendering="crispEdges"
        role="img"
        aria-label={label}
      >
        <path d={path} fill="#0f172a" />
      </svg>
      <figcaption className="max-w-[7rem] text-xs text-white/70">{label}</figcaption>
    </figure>
  );
};

export default KioskQrCode;
