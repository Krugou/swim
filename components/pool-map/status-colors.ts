import type { CellStatus } from '@/lib/pool-status';

/** Status colours shared by the 3D map and the legend (kept free of three.js). */
export const STATUS_COLORS: Record<CellStatus, string> = {
  free: '#16a34a',
  reserved: '#dc2626',
  closed: '#64748b',
};
