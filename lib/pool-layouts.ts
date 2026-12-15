/**
 * Rough 2D floor plans of the pools in each hall, for the pool map.
 *
 * Sizes come from the City of Espoo's unit pages (espoo.fi/en/units/…); where
 * a width is not published it is estimated from the lane count (2.5 m a lane).
 * The split of the 50 m pools into 25 m and 23 m parts follows the parent/child
 * links of the booking system's resources: the movable bridge divides each
 * lane, and a booking on a lane, a section or the whole pool blocks every cell
 * under it.
 *
 * Coordinates are metres: x to the right, y downwards, origin at the top left.
 */

export interface PoolCell {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Resource IDs whose booking (`resource_ids_used`) occupies this cell. */
  covers: string[];
  /** Booking-system resource to open in the public calendar. */
  resourceId: string;
}

export interface PoolArea {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Top-level resource of the pool (the "koko allas" booking). */
  resourceId: string;
  cells: PoolCell[];
  /** Short lines across the pool, e.g. the bridge of a 50 m pool. */
  /** y/h limit a divider to some lanes (default: the whole pool width). */
  dividers?: { x: number; w: number; y?: number; h?: number }[];
  /** Outdoor pools: only in use during these months (1–12, inclusive). */
  season?: { fromMonth: number; toMonth: number };
  /** Colour of the pool edge when the real pool has a distinctive one (e.g. yellow tiles). */
  rimColor?: string;
}

/**
 * Things in the hall that cannot be booked but help people recognise the
 * place: small pools, slides and the window wall. Circles use x/y as the
 * centre and r as the radius; everything else is a rectangle.
 */
export interface HallFeature {
  id: string;
  kind:
    | 'whirlpool'
    | 'swirlPool'
    | 'kidsPool'
    | 'coldPool'
    | 'slide'
    | 'windows'
    | 'room'
    | 'lifeguard'
    | 'divingBoard'
    | 'cafe'
    | 'gym'
    | 'entrance';
  label?: string;
  x: number;
  y: number;
  w?: number;
  h?: number;
  r?: number;
  rimColor?: string;
  /** Rooms: how many (dry) saunas to draw on the roof (default 1). */
  saunas?: number;
  /** Rooms: how many steam saunas (höyrysauna) to draw next to them. */
  steamSaunas?: number;
  /** Diving boards: height above the water in metres (the board runs from x to x + w). */
  elevation?: number;
  /** Round pools: a water channel to the right, joining the pool that starts at this x. */
  joinX?: number;
  /** Rooms: put the label on the deck in front instead of on the roof. */
  labelBelow?: boolean;
}

export interface HallLayout {
  hallName: string;
  pools: PoolArea[];
  features?: HallFeature[];
}

const LANE = 2.5;

/**
 * Resource IDs to query for a hall. Every lane and part is queried: asking only
 * for a whole pool returns just one of several parallel lane bookings.
 */
export const getLayoutQueryIds = (layout: HallLayout): string[] => [
  ...new Set(layout.pools.flatMap((pool) => pool.cells.flatMap((cell) => cell.covers))),
];

/** Rectangle covered by a feature, in metres. */
export const getFeatureRect = (feature: HallFeature) =>
  feature.r === undefined
    ? { x: feature.x, y: feature.y, w: feature.w ?? 0, h: feature.h ?? 0 }
    : { x: feature.x - feature.r, y: feature.y - feature.r, w: feature.r * 2, h: feature.r * 2 };

/** Bounding box of all pools and features, in metres. */
export const getLayoutBounds = (layout: HallLayout) => {
  const rects = [...layout.pools, ...(layout.features ?? []).map(getFeatureRect)];
  const minX = Math.min(...rects.map((r) => r.x));
  const minY = Math.min(...rects.map((r) => r.y));
  const maxX = Math.max(...rects.map((r) => r.x + r.w));
  const maxY = Math.max(...rects.map((r) => r.y + r.h));
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
};

interface LanePoolOptions {
  id: string;
  name: string;
  x: number;
  y: number;
  length: number;
  poolId: string;
  /** Lane resource IDs, lane 1 first (at the top unless `lane1Front`). */
  laneIds: string[];
  laneLabels?: string[];
  /** Draw lane 1 at the front (bottom of the map) instead of the back. */
  lane1Front?: boolean;
}

const lanePool = ({
  id,
  name,
  x,
  y,
  length,
  poolId,
  laneIds,
  laneLabels,
  lane1Front = false,
}: LanePoolOptions): PoolArea => ({
  id,
  name,
  x,
  y,
  w: length,
  h: laneIds.length * LANE,
  resourceId: poolId,
  cells: laneIds.map((laneId, i) => ({
    id: `${id}-lane-${i + 1}`,
    label: laneLabels?.[i] ?? `${i + 1}`,
    x,
    y: y + (lane1Front ? laneIds.length - 1 - i : i) * LANE,
    w: length,
    h: LANE,
    covers: [laneId, poolId],
    resourceId: laneId,
  })),
});

interface BridgePoolOptions {
  id: string;
  name: string;
  x: number;
  y: number;
  poolId: string;
  /** 50 m lane IDs, lane 1 first. */
  laneIds: string[];
  /** "25 m, koko allas" and its lane IDs (index = lane - 1; undefined = none). */
  short25: { id: string; laneIds: (string | undefined)[] };
  /** "23 m, koko allas" and its lane IDs with their letters. */
  short23: { id: string; laneIds: (string | undefined)[]; letters: (string | undefined)[] };
  /** Draw lane 1 at the front (bottom of the map) instead of the back. */
  lane1Front?: boolean;
}

/**
 * A 50 m pool with a movable bridge: each lane is split into a 25 m part (left)
 * and a 23 m part (right) with the 2 m bridge between them.
 */
const bridgePool = ({
  id,
  name,
  x,
  y,
  poolId,
  laneIds,
  short25,
  short23,
  lane1Front = false,
}: BridgePoolOptions): PoolArea => {
  const cells: PoolCell[] = [];
  laneIds.forEach((laneId, i) => {
    const laneY = y + (lane1Front ? laneIds.length - 1 - i : i) * LANE;
    const id25 = short25.laneIds[i];
    const id23 = short23.laneIds[i];
    cells.push({
      id: `${id}-25-${i + 1}`,
      label: `${i + 1}`,
      x,
      y: laneY,
      w: 25,
      h: LANE,
      covers: [...(id25 ? [id25, short25.id] : [short25.id]), laneId, poolId],
      resourceId: id25 ?? laneId,
    });
    cells.push({
      id: `${id}-23-${i + 1}`,
      label: short23.letters[i] ?? `${i + 1}`,
      x: x + 27,
      y: laneY,
      w: 23,
      h: LANE,
      covers: [...(id23 ? [id23, short23.id] : []), laneId, poolId],
      resourceId: id23 ?? laneId,
    });
  });
  return {
    id,
    name,
    x,
    y,
    w: 50,
    h: laneIds.length * LANE,
    resourceId: poolId,
    cells,
    dividers: [{ x: x + 25, w: 2 }],
  };
};

interface PartsPoolOptions {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  poolId: string;
  parts: { id: string; label: string }[];
  /** Split along the length (side by side) or the width (stacked). */
  direction?: 'columns' | 'rows';
}

const partsPool = ({
  id,
  name,
  x,
  y,
  w,
  h,
  poolId,
  parts,
  direction = 'columns',
}: PartsPoolOptions): PoolArea => ({
  id,
  name,
  x,
  y,
  w,
  h,
  resourceId: poolId,
  cells: parts.map((part, i) => {
    const pw = direction === 'columns' ? w / parts.length : w;
    const ph = direction === 'rows' ? h / parts.length : h;
    return {
      id: `${id}-part-${i + 1}`,
      label: part.label,
      x: direction === 'columns' ? x + i * pw : x,
      y: direction === 'rows' ? y + i * ph : y,
      w: pw,
      h: ph,
      covers: [part.id, poolId],
      resourceId: part.id,
    };
  }),
});

const singlePool = (
  id: string,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  poolId: string,
): PoolArea => ({
  id,
  name,
  x,
  y,
  w,
  h,
  resourceId: poolId,
  cells: [{ id: `${id}-all`, label: '', x, y, w, h, covers: [poolId], resourceId: poolId }],
});

const range = (from: number, count: number): string[] =>
  Array.from({ length: count }, (_, i) => String(from + i));

export const hallLayouts: HallLayout[] = [
  {
    hallName: 'Matinkylän uimahalli',
    // From the architects' cut-away drawing (Lehto Peltonen Valkama, via HS):
    // - The 8-lane 50 m pool fills the front; a raisable platform splits it
    //   into two 25 m pools (booked as the 25 m and 23 m sections).
    // - Behind it, towards the left end, are the teaching pool and the small
    //   wading pool (kahluuallas) in the corner.
    // - The multi-purpose pool (monitoimiallas = the bookable terapia-allas)
    //   lies under the café at the right end, by the main entrance.
    // Sizes from espoo.fi; positions and gaps are estimates.
    pools: [
      // Teaching pool 14 x 10 m, two parts
      partsPool({
        id: 'mk-teach',
        name: 'Opetusallas',
        x: 13,
        y: 0,
        w: 14,
        h: 10,
        poolId: '1439',
        parts: [
          { id: '1440', label: '1' },
          { id: '1441', label: '2' },
        ],
      }),
      // 50 m, 8 lanes, two-part bridge. 23 m lanes A–D lie on lanes 1–4.
      bridgePool({
        id: 'mk-50',
        name: '50 m allas',
        x: 0,
        y: 14,
        poolId: '1428',
        // Lane 1 (with the 23 m parts A–D) is on the front side
        lane1Front: true,
        laneIds: range(1429, 8),
        short25: { id: '1419', laneIds: range(1420, 8) },
        short23: {
          id: '1414',
          laneIds: [...range(1415, 4), undefined, undefined, undefined, undefined],
          letters: ['A', 'B', 'C', 'D'],
        },
      }),
      // Multi-purpose pool 15 x 10 m under the café (booked as terapia-allas)
      singlePool('mk-therapy', 'Monitoimiallas (terapia)', 54, 19, 15, 10, '1443'),
    ],
    features: [
      { id: 'mk-wading', kind: 'kidsPool', label: 'Kahluuallas', x: 0, y: 2, w: 6, h: 8 },
      // Lifeguard chair at the end of the 50 m pool
      { id: 'mk-guard', kind: 'lifeguard', x: 53, y: 15, w: 1, h: 1 },
      // The café is upstairs above the multi-purpose pool; drawn beside it
      { id: 'mk-cafe', kind: 'cafe', label: 'Kahvio (yläkerta)', x: 54, y: 31.5, w: 15, h: 4.5 },
      // Cold pool just behind the multi-purpose pool (placement from the site owner)
      { id: 'mk-cold', kind: 'coldPool', label: 'Kylmäallas', x: 59.5, y: 12, w: 4, h: 3 },
      // Changing rooms and showers along the back wall (marked W and M), each
      // with two saunas
      {
        id: 'mk-women',
        kind: 'room',
        label: 'Naisten pukuhuone',
        x: 30,
        y: -7,
        w: 14,
        h: 5,
        saunas: 2,
        labelBelow: true,
      },
      {
        id: 'mk-men',
        kind: 'room',
        label: 'Miesten pukuhuone',
        x: 50,
        y: -7,
        w: 14,
        h: 5,
        saunas: 2,
        labelBelow: true,
      },
      // Entrance right of the café, gym right of the men's changing room
      // (site owner's placement)
      { id: 'mk-entrance', kind: 'entrance', label: 'Sisäänkäynti', x: 71, y: 31.5, w: 5, h: 4.5 },
      { id: 'mk-gym', kind: 'gym', label: 'Kuntosali', x: 66, y: -7, w: 10, h: 5 },
    ],
  },
  {
    hallName: 'Leppävaaran uimahalli',
    // Back row from left to right, from the site owner: diving pool, therapy
    // pool, cold pool, two whirlpools, teaching pool. The 25 m pool is in
    // front of the teaching pool and the outdoor pool in front of the diving
    // pool. Gaps are estimates.
    pools: [
      // Diving pool 15 x 25 m: aqua-jogging strip, platforms, springboards
      partsPool({
        id: 'lv-dive',
        name: 'Hyppyallas',
        x: 0,
        y: 0,
        w: 25,
        h: 15,
        poolId: '1387',
        direction: 'rows',
        parts: [
          { id: '1384', label: 'A · vesijuoksu' },
          { id: '1385', label: 'B · telineet 3/5 m' },
          { id: '1386', label: 'C · laudat 1/3 m' },
        ],
      }),
      // Therapy pool 10 x 17 m
      singlePool('lv-therapy', 'Terapia-allas', 29, 0, 17, 10, '1413'),
      // Teaching pool 8 x 16 m, two parts
      partsPool({
        id: 'lv-teach',
        name: 'Opetusallas',
        x: 65,
        y: 0,
        w: 16,
        h: 8,
        poolId: '1401',
        parts: [
          { id: '1402', label: '1' },
          { id: '1403', label: '2' },
        ],
      }),
      // Large pool 25 m, 8 lanes, in front of the teaching pool
      lanePool({
        id: 'lv-big',
        name: 'Iso allas 25 m',
        x: 56,
        y: 13,
        length: 25,
        poolId: '1388',
        laneIds: range(1405, 8),
      }),
      // Outdoor pool, summer only. Lane IDs follow the booking system's
      // numbering (rata 7 = 1398, rata 8 = 1399); only 7 and 8 are public.
      {
        ...lanePool({
          id: 'lv-outdoor',
          name: 'Maauimala',
          x: 0,
          y: 21,
          length: 50,
          poolId: '1390',
          laneIds: range(1391, 10),
          laneLabels: range(0, 10),
        }),
        season: { fromMonth: 5, toMonth: 8 },
      },
    ],
    features: [
      // Between the therapy and teaching pools: a cold pool and two whirlpools
      { id: 'lv-cold', kind: 'coldPool', label: 'Kylmäallas', x: 49, y: 2, w: 4, h: 3 },
      // One shared label so the pair's names don't run together
      { id: 'lv-whirl-1', kind: 'whirlpool', x: 56.5, y: 3.5, r: 1.8 },
      { id: 'lv-whirl-2', kind: 'whirlpool', label: 'Porealtaat', x: 61, y: 3.5, r: 1.8 },
      // Lifeguard chairs by the 25 m pool and the diving pool
      { id: 'lv-guard', kind: 'lifeguard', x: 82.5, y: 13, w: 1, h: 1 },
      { id: 'lv-guard-dive', kind: 'lifeguard', x: 25.7, y: 15.6, w: 1, h: 1 },
      // Diving boards from the deck at the end of the diving pool: 1 m and 3 m
      // springboards over part C, 3 m and 5 m platforms over part B
      { id: 'lv-board-1', kind: 'divingBoard', x: 21.5, y: 10.9, w: 6, h: 0.6, elevation: 1 },
      { id: 'lv-board-3', kind: 'divingBoard', x: 21, y: 13.1, w: 6.5, h: 0.6, elevation: 3 },
      { id: 'lv-platform-3', kind: 'divingBoard', x: 22, y: 5.6, w: 5.5, h: 1.6, elevation: 3 },
      { id: 'lv-platform-5', kind: 'divingBoard', x: 21.5, y: 7.8, w: 6, h: 1.8, elevation: 5 },
      // Changing rooms, each with a steam sauna and two saunas: men's right of
      // the 25 m pool, women's behind the teaching pool (site owner's placement)
      {
        id: 'lv-men',
        kind: 'room',
        label: 'Miesten pukuhuone',
        x: 85,
        y: 15,
        w: 10,
        h: 13,
        saunas: 2,
        steamSaunas: 1,
      },
      {
        id: 'lv-women',
        kind: 'room',
        label: 'Naisten pukuhuone',
        x: 67,
        y: -9.5,
        w: 14,
        h: 6.5,
        saunas: 2,
        steamSaunas: 1,
      },
      // Entrance right of the men's changing room, gym under the 25 m pool
      // (site owner's placement)
      { id: 'lv-entrance', kind: 'entrance', label: 'Sisäänkäynti', x: 97, y: 18, w: 5, h: 6 },
      { id: 'lv-gym', kind: 'gym', label: 'Kuntosali', x: 56, y: 36.5, w: 25, h: 5.5 },
    ],
  },
  {
    hallName: 'Espoonlahden uimahalli',
    // From photos of the hall (see docs/pool-map.md):
    // - The movable bridge only spans lanes 5–8 (the spectator side), which is
    //   why only those lanes have 23 m parts A–D; lanes 1–4 run the full 50 m.
    // - The teaching pool lies behind the far side (lanes 1–4) at the left
    //   (25 m) end, behind a railing (placement confirmed by the site owner).
    // Sizes from espoo.fi; the gap and the teaching pool's position are estimates.
    pools: [
      // Teaching pool 20 x 10 m, three parts
      partsPool({
        id: 'el-teach',
        name: 'Opetusallas',
        x: 0,
        y: 0,
        w: 20,
        h: 10,
        poolId: '1369',
        parts: [
          { id: '1370', label: '1' },
          { id: '1371', label: '2' },
          { id: '1372', label: '3' },
        ],
      }),
      // 50 m, 8 lanes; lane 1 on the far side. 23 m lanes A–D lie on lanes 5–8.
      {
        ...bridgePool({
          id: 'el-50',
          name: '50 m allas',
          x: 0,
          y: 14,
          poolId: '1356',
          laneIds: range(1357, 8),
          short25: { id: '1346', laneIds: range(1348, 8) },
          short23: {
            id: '1341',
            laneIds: [undefined, undefined, undefined, undefined, ...range(1342, 4)],
            letters: [undefined, undefined, undefined, undefined, 'A', 'B', 'C', 'D'],
          },
        }),
        // The bridge crosses lanes 5–8 only
        dividers: [{ x: 25, w: 2, y: 14 + 4 * 2.5, h: 4 * 2.5 }],
      },
    ],
    // Changing rooms and showers left of the 50 m pool: men's at the top,
    // women's below (placement from the site owner)
    features: [
      // Lifeguard chair at the end of the 50 m pool
      { id: 'el-guard', kind: 'lifeguard', x: 53, y: 20, w: 1, h: 1 },
      { id: 'el-men', kind: 'room', label: 'Miesten pukuhuone', x: -15, y: 14, w: 9, h: 9 },
      { id: 'el-women', kind: 'room', label: 'Naisten pukuhuone', x: -15, y: 25, w: 9, h: 9 },
      // Entrance at the bottom between the two gyms: downstairs (HUR) and
      // upstairs (site owner's placement)
      { id: 'el-entrance', kind: 'entrance', label: 'Sisäänkäynti', x: 22, y: 37, w: 7, h: 3 },
      { id: 'el-gym-down', kind: 'gym', label: 'Kuntosali (alakerta)', x: 2, y: 37, w: 17, h: 5 },
      { id: 'el-gym-up', kind: 'gym', label: 'Kuntosali (yläkerta)', x: 32, y: 37, w: 17, h: 5 },
    ],
  },
  {
    hallName: 'Keski-Espoon uimahalli',
    // Worked out from photos of the hall (see docs/pool-map.md):
    // - One long line of water along the window wall: the teaching pool at one
    //   end, then the 4-lane 25 m pool, then the yellow-tiled therapy pool.
    // - The children's pool (round, yellow rim) and its small red slide sit
    //   by the windows between the teaching pool and the start of the lanes
    //   (placement confirmed by the site owner). The round whirlpool is in
    //   the same gap, above the children's pool, by the windows.
    // Sizes: 25 m x 4 lanes, teaching and therapy pools 12.5 m long (espoo.fi);
    // widths and gaps are estimates.
    pools: [
      // Teaching pool 12.5 m across the end of the lane pool, two parts
      partsPool({
        id: 'ke-teach',
        name: 'Opetusallas',
        x: 0,
        y: 4,
        w: 8,
        h: 12.5,
        poolId: '1376',
        parts: [
          { id: '1377', label: '1' },
          { id: '1378', label: '2' },
        ],
        direction: 'rows',
      }),
      // Large pool 25 m, 4 lanes; lane 1 by the windows
      lanePool({
        id: 'ke-big',
        name: 'Iso allas 25 m',
        x: 18,
        y: 5.25,
        length: 25,
        poolId: '1374',
        // Lane 1 is on the front side (site owner's correction)
        lane1Front: true,
        laneIds: range(1379, 4),
      }),
      // Therapy pool 12.5 m, yellow tiles, at the other end of the lane pool
      {
        ...singlePool('ke-therapy', 'Terapia-allas', 45, 4, 8, 12.5, '1383'),
        rimColor: '#facc15',
      },
    ],
    features: [
      { id: 'ke-windows', kind: 'windows', x: -1.5, y: -0.6, w: 56, h: 0.4 },
      // Round wading pool with its small slide, in front of the teaching pool
      // (site owner's correction)
      {
        id: 'ke-wading',
        kind: 'kidsPool',
        label: 'Kahluuallas',
        x: 4,
        y: 19.8,
        r: 2.3,
        rimColor: '#facc15',
      },
      { id: 'ke-slide', kind: 'slide', x: 7, y: 17.4, w: 1.2, h: 3 },
      // In the gap between the teaching pool and the lanes: a small whirlpool
      // by the windows and a larger round swirl pool next to the lanes
      // (site owner's sketch)
      { id: 'ke-whirl', kind: 'whirlpool', label: 'Poreallas', x: 11.3, y: 2.4, r: 1.8 },
      // Lifeguard chair behind the middle of the big pool
      { id: 'ke-guard', kind: 'lifeguard', x: 30, y: 3.3, w: 1, h: 1 },
      // Joined to the big pool by a short channel (site owner)
      {
        id: 'ke-swirl',
        kind: 'swirlPool',
        label: 'Pyörreallas',
        x: 13,
        y: 10.2,
        r: 2.8,
        joinX: 18,
      },
      // Changing rooms under the big pool: men's on the left, women's on the
      // right, each with three saunas
      // (placement from the site owner)
      {
        id: 'ke-men',
        kind: 'room',
        label: 'Miesten pukuhuone',
        x: 18,
        y: 19,
        w: 11.5,
        h: 6,
        saunas: 3,
      },
      {
        id: 'ke-women',
        kind: 'room',
        label: 'Naisten pukuhuone',
        x: 31.5,
        y: 19,
        w: 11.5,
        h: 6,
        saunas: 3,
      },
      // Entrance at the bottom, gym right of the therapy pool
      // (site owner's placement)
      { id: 'ke-entrance', kind: 'entrance', label: 'Sisäänkäynti', x: 27.5, y: 27, w: 6, h: 3 },
      { id: 'ke-gym', kind: 'gym', label: 'Kuntosali', x: 56, y: 4, w: 9, h: 12.5 },
    ],
  },
];

export const getHallLayout = (hallName: string): HallLayout | undefined =>
  hallLayouts.find((layout) => layout.hallName === hallName);
