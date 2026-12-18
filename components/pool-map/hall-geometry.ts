import { getFeatureRect, type HallFeature, type HallLayout } from '@/lib/pool-layouts';

/**
 * Where things stand in a hall, shared by the static scene, the props and
 * the people: gym stations, café tables, walking paths and free deck space.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export type GymStationType = 'treadmill' | 'machine' | 'bench';

/** Gym equipment in rows; a treadmill's runner faces -z (layout up). */
export const gymStations = (feature: HallFeature) => {
  const w = feature.w ?? 6;
  const d = feature.h ?? 4;
  const types: GymStationType[] = ['treadmill', 'machine', 'bench'];
  const rows = Math.max(1, Math.floor((d - 0.6) / 2.4));
  const columns = Math.max(1, Math.floor((w - 0.6) / 1.3));
  const stations: { x: number; z: number; type: GymStationType }[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      stations.push({
        x: feature.x + 0.8 + column * 1.3,
        z: feature.y + 1.1 + row * 2.4,
        type: types[(column + row) % 3] ?? 'machine',
      });
    }
  }
  return stations;
};

/** Café tables along the front, each with a chair either side (facing it). */
export const cafeTables = (feature: HallFeature) => {
  const w = feature.w ?? 4;
  const d = feature.h ?? 3;
  const count = Math.max(1, Math.floor((w - 1) / 2.4));
  return Array.from({ length: count }, (_, t) => {
    const x = feature.x + 1 + t * 2.4;
    const z = feature.y + d - 1.1;
    return {
      x,
      z,
      chairs: [-1, 1].map((side) => ({
        x: x + side * 0.75,
        z,
        /** Rotation of a figure facing +x so that it faces the table. */
        facing: side > 0 ? Math.PI : 0,
      })),
    };
  });
};

/** Pools (with rims) and features: nothing else may stand there. */
export const getObstacles = (layout: HallLayout, rimWidth: number): Rect[] => [
  ...layout.pools.map((p) => ({
    x: p.x - rimWidth,
    y: p.y - rimWidth,
    w: p.w + rimWidth * 2,
    h: p.h + rimWidth * 2,
  })),
  ...(layout.features ?? []).map(getFeatureRect),
];

const insideFrame = (frame: Rect, r: Rect, margin = 0.3) =>
  r.x >= frame.x + margin &&
  r.y >= frame.y + margin &&
  r.x + r.w <= frame.x + frame.w - margin &&
  r.y + r.h <= frame.y + frame.h - margin;

/** One walking path along a free side of each pool, just beyond the rim. */
export const findWalkerPaths = (layout: HallLayout, frame: Rect, rimWidth: number) => {
  const obstacles = getObstacles(layout, rimWidth);
  const paths: { x1: number; x2: number; y: number }[] = [];
  for (const pool of layout.pools) {
    for (const y of [pool.y + pool.h + rimWidth + 0.75, pool.y - rimWidth - 0.75]) {
      const strip = { x: pool.x, y: y - 0.35, w: pool.w, h: 0.7 };
      if (insideFrame(frame, strip) && !obstacles.some((o) => overlaps(o, strip))) {
        paths.push({ x1: pool.x + 0.5, x2: pool.x + pool.w - 0.5, y });
        break;
      }
    }
  }
  return paths;
};

/**
 * Free deck space for props: `take` claims a rectangle if it is inside the
 * deck and clear of pools, features, walking paths and earlier props.
 */
export const createDeckSpace = (layout: HallLayout, frame: Rect, rimWidth: number) => {
  const taken: Rect[] = [
    ...getObstacles(layout, rimWidth),
    ...findWalkerPaths(layout, frame, rimWidth).map((path) => ({
      x: path.x1 - 0.6,
      y: path.y - 0.5,
      w: path.x2 - path.x1 + 1.2,
      h: 1,
    })),
  ];
  return {
    take: (rect: Rect) => {
      if (!insideFrame(frame, rect, 0.15) || taken.some((o) => overlaps(o, rect))) {
        return false;
      }
      taken.push(rect);
      return true;
    },
  };
};
