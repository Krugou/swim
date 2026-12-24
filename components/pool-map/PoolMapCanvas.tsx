'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { getLayoutBounds, type HallFeature, type HallLayout } from '@/lib/pool-layouts';
import type { CellState, CellStatus } from '@/lib/pool-status';
import { STATUS_COLORS } from '@/components/pool-map/status-colors';
import { createSceneLife } from '@/components/pool-map/scene-life';
import { createPoolDetails, isLanePool, laneCount } from '@/components/pool-map/scene-details';
import { createWater, WATER_COLORS } from '@/components/pool-map/scene-water';
import { createSceneProps } from '@/components/pool-map/scene-props';
import { cafeTables, gymStations } from '@/components/pool-map/hall-geometry';
import type { Precipitation } from '@/lib/weather-service';
import { cn } from '@/lib/utils';

/**
 * The pools as a small 3D scene. Layout metres map to the ground plane:
 * layout x → world x, layout y → world z, height → world y.
 *
 * - '3d': tilted perspective camera; reserved cells rise as solid blocks.
 * - '2d': the same scene seen straight from above (orthographic).
 */
export type PoolMapView = '2d' | '3d';

const DECK_COLOR = '#c3ced9';
const RIM_COLOR = '#f8fafc';
const DECK_GROUT_COLOR = '#a3b1bf';
const PLINTH_COLOR = '#33465c';
const WARM_LIGHT_COLOR = '#ffc98a';
const METAL_COLOR = '#cbd5e1';
const ROOF_TRIM_COLOR = '#e2e8f0';
const DOOR_COLOR = '#334155';
const CHAIR_SEAT_COLOR = '#0f766e';
const PLATE_COLOR = '#0f172a';
const BRIDGE_COLOR = '#475569';
const SELECTED_COLOR = '#facc15';
const ROOM_COLOR = '#64748b';
const ROOM_HEIGHT = 1.4;
const SLIDE_COLOR = '#dc2626';
const GLASS_COLOR = '#bae6fd';
const CHAIR_COLOR = '#f8fafc';
const BOARD_COLOR = '#38bdf8';
const TOWER_COLOR = '#94a3b8';
const CAFE_FLOOR_COLOR = '#b07a4f';
const TABLE_COLOR = '#f8fafc';
const GYM_FLOOR_COLOR = '#334155';
const GYM_MACHINE_COLOR = '#1e293b';
const GYM_ACCENT_COLOR = '#f97316';
const ENTRANCE_COLOR = '#0f766e';
const WINDOW_HEIGHT = 2.6;

const WATER_Y = 0.02;
const RIM_HEIGHT = 0.35;
const RIM_WIDTH = 0.45;
const CELL_GAP = 0.16;
/** Height of a cell by status: reserved lanes stand out of the water. */
const CELL_HEIGHT: Record<CellStatus, number> = { free: 0.06, reserved: 1.1, closed: 0.08 };
const CELL_OPACITY: Record<CellStatus, number> = { free: 0.5, reserved: 0.95, closed: 0.85 };
/** How far the kiosk camera sways to either side, in radians. */
const SWAY = 0.42;
/** Room around the pools in metres; the top leaves space for pool names. */
const PAD = { top: 3.5, right: 1.5, bottom: 1.5, left: 1.5 };

interface PoolMapCanvasProps {
  layout: HallLayout;
  states: Record<string, CellState>;
  view?: PoolMapView;
  selectedCellId?: string | null;
  onSelect?: (cellId: string | null) => void;
  /** Slowly sway the 3D camera (kiosk). Ignored for reduced motion. */
  autoRotate?: boolean;
  /** Fill the parent instead of keeping the layout's aspect ratio. */
  fill?: boolean;
  /** Larger labels for screens viewed from a distance. */
  largeLabels?: boolean;
  /** Tiny swimmers in free lanes and people walking on the deck (kiosk). */
  people?: boolean;
  /** Swimmers per free lane (1–3), from the hall's typical busyness. */
  swimmersPerLane?: number;
  /** Dim, moonlit scene for after dark; the pools keep glowing. */
  night?: boolean;
  /** Snow or rain falling on outdoor pools. */
  weather?: Precipitation;
  className?: string;
}

interface CellObject {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  height: number;
  targetHeight: number;
}

/** Cells glow a little in their own colour, so the status stays clear at night. */
const CELL_GLOW = 0.22;

const setCellGlow = ({ material }: CellObject, hovered = false) => {
  material.emissive.copy(material.color).multiplyScalar(CELL_GLOW);
  if (hovered) {
    material.emissive.addScalar(0.18);
  }
};

/** Colours each cell and sets the height it grows towards. */
const applyStates = (
  cells: Map<string, CellObject>,
  states: Record<string, CellState>,
  view: PoolMapView,
) => {
  for (const [cellId, cell] of cells) {
    const status = states[cellId]?.status ?? 'closed';
    cell.material.color.set(STATUS_COLORS[status]);
    setCellGlow(cell);
    cell.material.opacity = CELL_OPACITY[status];
    cell.targetHeight = view === '3d' ? CELL_HEIGHT[status] : CELL_HEIGHT.free;
  }
};

const isSmallPool = (feature: HallFeature) =>
  feature.kind === 'kidsPool' ||
  feature.kind === 'whirlpool' ||
  feature.kind === 'swirlPool' ||
  feature.kind === 'coldPool';

const featureLabelAnchor = (feature: HallFeature) => {
  if (feature.kind === 'room') {
    if (feature.labelBelow) {
      // On the deck just in front of the room, so it doesn't hide the roof
      return new THREE.Vector3(feature.x + 0.3, 0, feature.y + (feature.h ?? 1) + 0.4);
    }
    // On top of the block, at its front left corner
    return new THREE.Vector3(feature.x + 0.3, ROOM_HEIGHT, feature.y + (feature.h ?? 1) - 0.3);
  }
  const r = feature.r ?? 0;
  return new THREE.Vector3(feature.x - r - RIM_WIDTH, RIM_HEIGHT, feature.y - r - RIM_WIDTH - 0.3);
};

const formatClock = (date: Date) =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

const box = (w: number, h: number, d: number, material: THREE.Material) =>
  new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);

/** "→ 18:30" after a reserved lane's number: when it frees up. */
const FreeAtTag = ({ state, large }: { state: CellState | undefined; large: boolean }) =>
  state?.status === 'reserved' && state.until ? (
    <span
      className={cn(
        'ml-1 rounded bg-slate-950/75 px-1 font-semibold tabular-nums text-emerald-300',
        large ? 'text-xs' : 'text-[8px] sm:text-[10px]',
      )}
    >
      → {formatClock(state.until)}
    </span>
  ) : null;

export const PoolMapCanvas = ({
  layout,
  states,
  view = '3d',
  selectedCellId = null,
  onSelect,
  autoRotate = false,
  fill = false,
  largeLabels = false,
  people = false,
  swimmersPerLane = 1,
  night = false,
  weather = null,
  className,
}: PoolMapCanvasProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const cellsRef = useRef(new Map<string, CellObject>());
  const statesRef = useRef(states);
  const perLaneRef = useRef(swimmersPerLane);
  const selectedRef = useRef<string | null>(selectedCellId);
  const requestRenderRef = useRef<() => void>(() => {});
  const onSelectRef = useRef(onSelect);
  const labelRefs = useRef(new Map<string, HTMLSpanElement>());

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  const frame = useMemo(() => {
    const bounds = getLayoutBounds(layout);
    return {
      x: bounds.minX - PAD.left,
      y: bounds.minY - PAD.top,
      w: bounds.width + PAD.left + PAD.right,
      h: bounds.height + PAD.top + PAD.bottom,
    };
  }, [layout]);

  const labels = useMemo(
    () => [
      ...layout.pools.map((pool) => ({
        key: `pool:${pool.id}`,
        text: pool.name,
        kind: 'pool' as const,
        cellId: undefined,
        anchor: new THREE.Vector3(pool.x - RIM_WIDTH, RIM_HEIGHT, pool.y - RIM_WIDTH - 0.3),
      })),
      ...(layout.features ?? [])
        .filter((feature) => feature.label)
        .map((feature) => ({
          key: `feature:${feature.id}`,
          text: feature.label ?? '',
          kind: feature.labelBelow ? ('below' as const) : ('pool' as const),
          cellId: undefined,
          anchor: featureLabelAnchor(feature),
        })),
      ...layout.pools.flatMap((pool) =>
        pool.cells
          .filter((cell) => cell.label)
          .map((cell) => ({
            key: `cell:${cell.id}`,
            text: cell.label,
            kind: 'cell' as const,
            cellId: cell.id,
            anchor: new THREE.Vector3(cell.x + 0.35, 0, cell.y + cell.h / 2),
          })),
      ),
    ],
    [layout],
  );

  // Build the scene once per layout and view
  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return undefined;
    }
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const is3d = view === '3d';

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = is3d;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // Neutral keeps the status colours true while softening bright highlights
    renderer.toneMapping = THREE.NeutralToneMapping;
    const canvas = renderer.domElement;
    Object.assign(canvas.style, {
      width: '100%',
      height: '100%',
      display: 'block',
      touchAction: 'manipulation',
    });
    container.prepend(canvas);

    const scene = new THREE.Scene();
    const disposables: { dispose: () => void }[] = [];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    // Soft reflections of a bright room, so steel, glass and tiles don't look flat
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    scene.environment = track(pmrem.fromScene(room, 0.04)).texture;
    scene.environmentIntensity = night ? 0.12 : 0.3;
    room.dispose();
    pmrem.dispose();

    // Light: soft sky light plus a sun that casts shadows from the blocks
    // At night: a dim blue sky and moonlight; the water shader stays bright, so
    // the pools glow like lit pools in a dark hall
    scene.add(
      night
        ? new THREE.HemisphereLight(0x8aa2d8, 0x0b1220, is3d ? 0.6 : 1.3)
        : new THREE.HemisphereLight(0xffffff, 0x5b6b7d, is3d ? 0.8 : 2),
    );
    const sun = new THREE.DirectionalLight(
      night ? 0xa8bcff : 0xfff1dc,
      (is3d ? 2.4 : 0.6) * (night ? 0.3 : 1),
    );
    const cx = frame.x + frame.w / 2;
    const cz = frame.y + frame.h / 2;
    sun.position.set(cx - frame.w * 0.4, 32, cz + frame.h * 0.6);
    sun.target.position.set(cx, 0, cz);
    sun.castShadow = is3d;
    // Just wide enough for the deck from any angle, to keep the shadows sharp
    const extent = Math.hypot(frame.w, frame.h) / 2 + 1;
    Object.assign(sun.shadow.camera, {
      left: -extent,
      right: extent,
      top: extent,
      bottom: -extent,
      near: 1,
      far: 120,
    });
    sun.shadow.mapSize.set(4096, 4096);
    sun.shadow.radius = 2.5;
    sun.shadow.normalBias = 0.03;
    sun.shadow.intensity = 0.8;
    scene.add(sun, sun.target);

    // Deck under everything: 8 × 8 m of 1 m tiles, each a slightly different shade
    const tileCanvas = document.createElement('canvas');
    tileCanvas.width = 512;
    tileCanvas.height = 512;
    const tileContext = tileCanvas.getContext('2d');
    if (tileContext) {
      tileContext.fillStyle = DECK_GROUT_COLOR;
      tileContext.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 64; i += 1) {
        const x = (i % 8) * 64;
        const y = Math.floor(i / 8) * 64;
        tileContext.fillStyle = DECK_COLOR;
        tileContext.fillRect(x + 1.5, y + 1.5, 61, 61);
        const shade = ((i * 37) % 11) / 11;
        tileContext.fillStyle = `rgba(71, 95, 120, ${shade * 0.09})`;
        tileContext.fillRect(x + 1.5, y + 1.5, 61, 61);
      }
    }
    const deckTexture = track(new THREE.CanvasTexture(tileCanvas));
    deckTexture.colorSpace = THREE.SRGBColorSpace;
    deckTexture.wrapS = THREE.RepeatWrapping;
    deckTexture.wrapT = THREE.RepeatWrapping;
    deckTexture.repeat.set(frame.w / 8, frame.h / 8);
    deckTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const deckMaterial = track(
      new THREE.MeshStandardMaterial({ map: deckTexture, roughness: 0.55 }),
    );
    const deck = new THREE.Mesh(new THREE.PlaneGeometry(frame.w, frame.h), deckMaterial);
    deck.rotation.x = -Math.PI / 2;
    deck.position.set(cx, 0, cz);
    deck.receiveShadow = true;
    track(deck.geometry);
    scene.add(deck);
    // A dark plinth under the deck gives the model a solid edge
    const plinth = box(
      frame.w + 0.3,
      0.9,
      frame.h + 0.3,
      track(new THREE.MeshStandardMaterial({ color: PLINTH_COLOR, roughness: 0.6 })),
    );
    plinth.position.set(cx, -0.47, cz);
    track(plinth.geometry);
    scene.add(plinth);

    const rimMaterial = track(new THREE.MeshStandardMaterial({ color: RIM_COLOR, roughness: 0.6 }));
    const metalMaterial = track(
      new THREE.MeshStandardMaterial({ color: METAL_COLOR, metalness: 0.8, roughness: 0.25 }),
    );
    const poolDetails = createPoolDetails({
      scene,
      track,
      castShadow: is3d,
      waterY: WATER_Y,
      rimWidth: RIM_WIDTH,
      rimHeight: RIM_HEIGHT,
    });
    /** Adds a box of size w×h×d centred at x, y, z. */
    const addBox = (
      w: number,
      h: number,
      d: number,
      material: THREE.Material,
      x: number,
      y: number,
      z: number,
      shadow = is3d,
    ) => {
      const mesh = box(w, h, d, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = shadow;
      track(mesh.geometry);
      scene.add(mesh);
      return mesh;
    };
    const bridgeMaterial = track(
      new THREE.MeshStandardMaterial({ color: BRIDGE_COLOR, roughness: 0.7 }),
    );
    const water = createWater({
      scene,
      frame,
      track,
      night,
      waterY: WATER_Y,
      sunDirection: sun.position.clone().sub(sun.target.position).normalize(),
    });
    const smallPoolColor = (kind: HallFeature['kind']) =>
      kind === 'whirlpool' || kind === 'coldPool' ? WATER_COLORS[kind] : WATER_COLORS.pool;
    const rimMaterials = new Map<string, THREE.Material>();
    const rimFor = (color?: string) => {
      if (!color) {
        return rimMaterial;
      }
      const existing = rimMaterials.get(color);
      if (existing) {
        return existing;
      }
      const material = track(new THREE.MeshStandardMaterial({ color, roughness: 0.5 }));
      rimMaterials.set(color, material);
      return material;
    };

    const cells = cellsRef.current;
    cells.clear();
    const cellMeshes: THREE.Mesh[] = [];
    const unitBox = track(new THREE.BoxGeometry(1, 1, 1));

    for (const pool of layout.pools) {
      water.addPool({
        x: pool.x + pool.w / 2,
        z: pool.y + pool.h / 2,
        w: pool.w,
        d: pool.h,
        lanes: laneCount(pool),
      });

      // Raised edge around the pool
      const rims: [number, number, number, number][] = [
        [pool.x - RIM_WIDTH, pool.y - RIM_WIDTH, pool.w + RIM_WIDTH * 2, RIM_WIDTH],
        [pool.x - RIM_WIDTH, pool.y + pool.h, pool.w + RIM_WIDTH * 2, RIM_WIDTH],
        [pool.x - RIM_WIDTH, pool.y, RIM_WIDTH, pool.h],
        [pool.x + pool.w, pool.y, RIM_WIDTH, pool.h],
      ];
      for (const [x, z, w, d] of rims) {
        const rim = box(w, RIM_HEIGHT, d, rimFor(pool.rimColor));
        rim.position.set(x + w / 2, RIM_HEIGHT / 2, z + d / 2);
        rim.castShadow = is3d;
        rim.receiveShadow = true;
        track(rim.geometry);
        scene.add(rim);
      }

      for (const cell of pool.cells) {
        const material = track(
          new THREE.MeshStandardMaterial({
            color: STATUS_COLORS.closed,
            transparent: true,
            opacity: CELL_OPACITY.closed,
            roughness: 0.6,
          }),
        );
        const mesh = new THREE.Mesh(unitBox, material);
        mesh.scale.set(cell.w - CELL_GAP * 2, CELL_HEIGHT.closed, cell.h - CELL_GAP * 2);
        mesh.position.set(
          cell.x + cell.w / 2,
          WATER_Y + CELL_HEIGHT.closed / 2,
          cell.y + cell.h / 2,
        );
        mesh.castShadow = is3d;
        mesh.userData['cellId'] = cell.id;
        cells.set(cell.id, {
          mesh,
          material,
          height: CELL_HEIGHT.closed,
          targetHeight: CELL_HEIGHT.closed,
        });
        cellMeshes.push(mesh);
        scene.add(mesh);
      }

      // Lane ropes with floats, lane lines, blocks, flags, ladders, grating
      poolDetails.addPool(pool);

      for (const divider of pool.dividers ?? []) {
        // A divider across part of the pool stops at the lane rope; a full one
        // reaches over both rims
        const partial = divider.y !== undefined && divider.h !== undefined;
        const dy = partial ? (divider.y ?? pool.y) : pool.y - RIM_WIDTH;
        const dh = partial ? (divider.h ?? pool.h) : pool.h + RIM_WIDTH * 2;
        const reachesFar = partial && dy + dh >= pool.y + pool.h - 0.01;
        const depth = reachesFar ? dh + RIM_WIDTH : dh;
        const bridge = box(divider.w, 0.55, depth, bridgeMaterial);
        bridge.position.set(divider.x + divider.w / 2, 0.275, dy + depth / 2);
        bridge.castShadow = is3d;
        bridge.receiveShadow = true;
        track(bridge.geometry);
        scene.add(bridge);
      }
    }

    // Non-bookable features: round pools, the slide and the window wall
    for (const feature of layout.features ?? []) {
      if (isSmallPool(feature) && feature.r === undefined) {
        // Rectangular small pool (e.g. a wading pool): water with a low rim
        const w = feature.w ?? 1;
        const d = feature.h ?? 1;
        water.addPool({
          x: feature.x + w / 2,
          z: feature.y + d / 2,
          w,
          d,
          color: smallPoolColor(feature.kind),
          depth: feature.kind === 'kidsPool' ? 0.4 : 1,
        });
        const edges: [number, number, number, number][] = [
          [feature.x - RIM_WIDTH, feature.y - RIM_WIDTH, w + RIM_WIDTH * 2, RIM_WIDTH],
          [feature.x - RIM_WIDTH, feature.y + d, w + RIM_WIDTH * 2, RIM_WIDTH],
          [feature.x - RIM_WIDTH, feature.y, RIM_WIDTH, d],
          [feature.x + w, feature.y, RIM_WIDTH, d],
        ];
        for (const [x, z, ew, ed] of edges) {
          const rim = box(ew, RIM_HEIGHT * 0.6, ed, rimFor(feature.rimColor));
          rim.position.set(x + ew / 2, RIM_HEIGHT * 0.3, z + ed / 2);
          rim.castShadow = is3d;
          track(rim.geometry);
          scene.add(rim);
        }
      } else if (isSmallPool(feature)) {
        const r = feature.r ?? 1;
        water.addPool({
          x: feature.x,
          z: feature.y,
          w: r * 2,
          d: r * 2,
          round: true,
          color: smallPoolColor(feature.kind),
          depth: feature.kind === 'kidsPool' ? 0.4 : 1,
        });
        const rim = new THREE.Mesh(
          track(new THREE.TorusGeometry(r + 0.15, 0.28, 12, 64)),
          rimFor(feature.rimColor),
        );
        rim.rotation.x = -Math.PI / 2;
        rim.position.set(feature.x, RIM_HEIGHT * 0.6, feature.y);
        rim.castShadow = is3d;
        scene.add(rim);
        if (feature.joinX !== undefined) {
          // Channel into the neighbouring pool: water drawn over both rims so
          // the two pools read as one body of water, with an edge either side
          const from = feature.x + r * 0.8;
          const length = feature.joinX + 0.3 - from;
          const width = Math.min(2, r);
          const channel = new THREE.Mesh(
            track(new THREE.PlaneGeometry(length, width)),
            water.makeStream(smallPoolColor(feature.kind)),
          );
          channel.rotation.x = -Math.PI / 2;
          channel.position.set(from + length / 2, RIM_HEIGHT + 0.01, feature.y);
          scene.add(channel);
          for (const side of [-1, 1]) {
            const edge = box(length, RIM_HEIGHT + 0.06, RIM_WIDTH * 0.6, rimFor(feature.rimColor));
            edge.position.set(
              from + length / 2,
              (RIM_HEIGHT + 0.06) / 2,
              feature.y + side * (width / 2 + RIM_WIDTH * 0.3),
            );
            edge.castShadow = is3d;
            track(edge.geometry);
            scene.add(edge);
          }
        }
      } else if (feature.kind === 'slide') {
        const w = feature.w ?? 1;
        const h = feature.h ?? 3;
        const slideMaterial = rimFor(SLIDE_COLOR);
        // A short tower at the back and a chute sloping down towards the pool
        const tower = box(w, 1.6, 0.8, slideMaterial);
        tower.position.set(feature.x + w / 2, 0.8, feature.y + 0.4);
        tower.castShadow = is3d;
        track(tower.geometry);
        scene.add(tower);
        // Railing round the top of the tower
        const railY = 1.6 + 0.45;
        for (const px of [0.05, w - 0.05]) {
          addBox(0.06, 0.9, 0.06, metalMaterial, feature.x + px, 1.6 + 0.45, feature.y + 0.05);
        }
        addBox(w, 0.06, 0.06, metalMaterial, feature.x + w / 2, railY + 0.42, feature.y + 0.05);
        for (const px of [0.05, w - 0.05]) {
          addBox(0.06, 0.06, 0.8, metalMaterial, feature.x + px, railY + 0.42, feature.y + 0.4);
        }
        // Chute with raised sides, sloping down towards the pool
        const length = Math.hypot(h, 1.4);
        const chute = new THREE.Group();
        chute.position.set(feature.x + w / 2, 0.85, feature.y + h / 2 + 0.4);
        chute.rotation.x = Math.atan2(1.4, h);
        const bed = box(w * 0.8, 0.15, length, slideMaterial);
        bed.castShadow = is3d;
        track(bed.geometry);
        chute.add(bed);
        for (const side of [-1, 1]) {
          const wall = box(0.08, 0.35, length, slideMaterial);
          wall.position.set((side * w * 0.8) / 2, 0.15, 0);
          wall.castShadow = is3d;
          track(wall.geometry);
          chute.add(wall);
        }
        // Water running down the chute
        const stream = new THREE.Mesh(
          track(new THREE.PlaneGeometry(w * 0.6, length)),
          water.makeStream(),
        );
        stream.rotation.x = -Math.PI / 2;
        stream.position.y = 0.08;
        chute.add(stream);
        scene.add(chute);
        // Steps up the side of the tower
        for (let step = 0; step < 5; step += 1) {
          addBox(
            0.5,
            0.08,
            0.3,
            rimFor(TOWER_COLOR),
            feature.x + w + 0.25,
            0.3 + step * 0.3,
            feature.y + 0.8 + (4 - step) * 0.3,
          );
        }
      } else if (feature.kind === 'room') {
        // Changing rooms, showers etc.: a low block with the label on top
        const w = feature.w ?? 1;
        const d = feature.h ?? 1;
        const room = box(w, ROOM_HEIGHT, d, rimFor(feature.rimColor ?? ROOM_COLOR));
        room.position.set(feature.x + w / 2, ROOM_HEIGHT / 2, feature.y + d / 2);
        room.castShadow = is3d;
        room.receiveShadow = true;
        track(room.geometry);
        scene.add(room);
        // Light trim round the roof edge
        const trim = rimFor(ROOF_TRIM_COLOR);
        const trimY = ROOM_HEIGHT + 0.06;
        addBox(w + 0.06, 0.12, 0.12, trim, feature.x + w / 2, trimY, feature.y + 0.03, false);
        addBox(w + 0.06, 0.12, 0.12, trim, feature.x + w / 2, trimY, feature.y + d - 0.03, false);
        addBox(0.12, 0.12, d, trim, feature.x + 0.03, trimY, feature.y + d / 2, false);
        addBox(0.12, 0.12, d, trim, feature.x + w - 0.03, trimY, feature.y + d / 2, false);
        // Doors on every side, so they show whichever way the room faces
        const doorMaterial = rimFor(DOOR_COLOR);
        const doors = Math.max(1, Math.min(3, Math.floor(w / 4)));
        for (let i = 0; i < doors; i += 1) {
          const dx = feature.x + (w * (i + 1)) / (doors + 1);
          addBox(0.9, 1.05, 0.04, doorMaterial, dx, 0.525, feature.y + d + 0.02, false);
          addBox(0.9, 1.05, 0.04, doorMaterial, dx, 0.525, feature.y - 0.02, false);
        }
        addBox(0.04, 1.05, 0.9, doorMaterial, feature.x - 0.02, 0.525, feature.y + d / 2, false);
        addBox(
          0.04,
          1.05,
          0.9,
          doorMaterial,
          feature.x + w + 0.02,
          0.525,
          feature.y + d / 2,
          false,
        );
      } else if (feature.kind === 'lifeguard') {
        // A tall white chair; the lifeguard on it is drawn with the people
        const w = feature.w ?? 1;
        const d = feature.h ?? 1;
        const chair = rimFor(CHAIR_COLOR);
        const parts: [number, number, number, number, number, number][] = [
          // w, h, d, x, y, z (centre)
          [0.12, 1.6, 0.12, 0.1, 0.8, 0.1],
          [0.12, 1.6, 0.12, w - 0.1, 0.8, 0.1],
          [0.12, 1.6, 0.12, 0.1, 0.8, d - 0.1],
          [0.12, 1.6, 0.12, w - 0.1, 0.8, d - 0.1],
          [w, 0.1, d, w / 2, 1.6, d / 2],
          [w, 0.7, 0.1, w / 2, 1.95, 0.05],
          [w, 0.06, 0.06, w / 2, 0.7, d - 0.1],
        ];
        for (const [pw, ph, pd, px, py, pz] of parts) {
          const part = box(pw, ph, pd, chair);
          part.position.set(feature.x + px, py, feature.y + pz);
          part.castShadow = is3d;
          track(part.geometry);
          scene.add(part);
        }
      } else if (feature.kind === 'divingBoard') {
        // Board or platform over the water, on a tower standing on the deck
        const w = feature.w ?? 4;
        const d = feature.h ?? 0.6;
        const height = (feature.elevation ?? 1) + RIM_HEIGHT;
        const platform = d > 1;
        const towerW = Math.min(1.8, w * 0.3);
        const tower = box(towerW, height, d + 0.2, rimFor(TOWER_COLOR));
        tower.position.set(feature.x + w - towerW / 2, height / 2, feature.y + d / 2);
        const board = box(w, platform ? 0.25 : 0.12, d, rimFor(BOARD_COLOR));
        board.position.set(
          feature.x + w / 2,
          height + (platform ? 0.125 : 0.06),
          feature.y + d / 2,
        );
        for (const part of [tower, board]) {
          part.castShadow = is3d;
          part.receiveShadow = true;
          track(part.geometry);
          scene.add(part);
        }
        // Ladder up the back of the tower
        const backX = feature.x + w + 0.12;
        const ladderTop = height + 0.9;
        for (const dz of [-0.25, 0.25]) {
          addBox(
            0.06,
            ladderTop,
            0.06,
            metalMaterial,
            backX,
            ladderTop / 2,
            feature.y + d / 2 + dz,
          );
        }
        for (let rung = 0.3; rung < height; rung += 0.35) {
          addBox(0.05, 0.05, 0.5, metalMaterial, backX, rung, feature.y + d / 2, false);
        }
        // Handrails along both sides above the tower
        const railLength = towerW + 0.3;
        const railX = feature.x + w - railLength / 2;
        for (const z of [feature.y - 0.05, feature.y + d + 0.05]) {
          addBox(railLength, 0.05, 0.05, metalMaterial, railX, height + 0.9, z);
          for (const px of [railX - railLength / 2 + 0.05, railX + railLength / 2 - 0.05]) {
            addBox(0.05, 0.9, 0.05, metalMaterial, px, height + 0.45, z, false);
          }
        }
        if (!platform) {
          // Fulcrum under a springboard
          addBox(
            0.3,
            0.2,
            d * 0.9,
            rimFor(TOWER_COLOR),
            feature.x + w - towerW - 0.6,
            height - 0.1,
            feature.y + d / 2,
          );
        }
      } else if (feature.kind === 'cafe') {
        // Wooden floor with a counter and a few round tables
        const w = feature.w ?? 4;
        const d = feature.h ?? 3;
        const floor = box(w, 0.08, d, rimFor(CAFE_FLOOR_COLOR));
        floor.position.set(feature.x + w / 2, 0.04, feature.y + d / 2);
        floor.receiveShadow = true;
        track(floor.geometry);
        scene.add(floor);
        const counterW = Math.min(5, w * 0.4);
        const counterX = feature.x + w - counterW / 2 - 0.4;
        addBox(counterW, 1, 0.7, rimFor(TOWER_COLOR), counterX, 0.5, feature.y + 0.6);
        addBox(
          counterW + 0.1,
          0.06,
          0.8,
          rimFor(CAFE_FLOOR_COLOR),
          counterX,
          1.03,
          feature.y + 0.6,
        );
        // Coffee machine and a display case on the counter
        addBox(
          0.5,
          0.5,
          0.4,
          rimFor(PLATE_COLOR),
          counterX + counterW / 2 - 0.5,
          1.31,
          feature.y + 0.5,
        );
        const caseMaterial = track(
          new THREE.MeshStandardMaterial({
            color: GLASS_COLOR,
            transparent: true,
            opacity: 0.5,
            roughness: 0.1,
          }),
        );
        addBox(1.2, 0.4, 0.5, caseMaterial, counterX - counterW / 4, 1.26, feature.y + 0.6, false);
        const tableGeometry = track(new THREE.CylinderGeometry(0.45, 0.45, 0.08, 16));
        const legGeometry = track(new THREE.CylinderGeometry(0.06, 0.06, 0.72, 6));
        const seatGeometry = track(new THREE.BoxGeometry(0.42, 0.06, 0.42));
        const backGeometry = track(new THREE.BoxGeometry(0.42, 0.42, 0.05));
        const chairLegGeometry = track(new THREE.CylinderGeometry(0.04, 0.04, 0.45, 6));
        for (const [t, table] of cafeTables(feature).entries()) {
          const tx = table.x;
          const tz = table.z;
          const top = new THREE.Mesh(tableGeometry, rimFor(TABLE_COLOR));
          top.position.set(tx, 0.8, tz);
          const leg = new THREE.Mesh(legGeometry, rimFor(TOWER_COLOR));
          leg.position.set(tx, 0.4, tz);
          top.castShadow = is3d;
          scene.add(top, leg);
          // A cup on every other table
          if (t % 2 === 0) {
            addBox(0.12, 0.12, 0.12, rimFor(CHAIR_COLOR), tx + 0.15, 0.9, tz - 0.1, false);
          }
          // Two chairs facing each other across the table
          for (const side of [-1, 1]) {
            const chair = new THREE.Group();
            chair.position.set(tx + side * 0.75, 0, tz);
            chair.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
            const seat = new THREE.Mesh(seatGeometry, rimFor(CHAIR_SEAT_COLOR));
            seat.position.y = 0.48;
            const back = new THREE.Mesh(backGeometry, rimFor(CHAIR_SEAT_COLOR));
            back.position.set(0, 0.72, -0.2);
            const chairLeg = new THREE.Mesh(chairLegGeometry, rimFor(TOWER_COLOR));
            chairLeg.position.y = 0.225;
            seat.castShadow = is3d;
            back.castShadow = is3d;
            chair.add(seat, back, chairLeg);
            scene.add(chair);
          }
        }
      } else if (feature.kind === 'gym') {
        // Dark rubber floor with rows of machines and a weight rack
        const w = feature.w ?? 6;
        const d = feature.h ?? 4;
        const floor = box(w, 0.08, d, rimFor(GYM_FLOOR_COLOR));
        floor.position.set(feature.x + w / 2, 0.04, feature.y + d / 2);
        floor.receiveShadow = true;
        track(floor.geometry);
        scene.add(floor);
        // Machines in rows: treadmills, weight machines and benches with a barbell
        const machine = track(new THREE.BoxGeometry(0.7, 0.9, 1.6));
        const handle = track(new THREE.BoxGeometry(0.75, 0.08, 0.1));
        const belt = track(new THREE.BoxGeometry(0.7, 0.18, 1.6));
        const consoleGeometry = track(new THREE.BoxGeometry(0.7, 0.3, 0.12));
        const upright = track(new THREE.BoxGeometry(0.06, 1.2, 0.06));
        const bench = track(new THREE.BoxGeometry(0.35, 0.12, 1.3));
        const bar = track(new THREE.CylinderGeometry(0.025, 0.025, 1.3, 6));
        const plate = track(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 14));
        const machineMaterial = rimFor(GYM_MACHINE_COLOR);
        const accentMaterial = rimFor(GYM_ACCENT_COLOR);
        const plateMaterial = rimFor(PLATE_COLOR);
        const add = (
          geometry: THREE.BufferGeometry,
          mat: THREE.Material,
          x: number,
          y: number,
          z: number,
        ) => {
          const mesh = new THREE.Mesh(geometry, mat);
          mesh.position.set(x, y, z);
          mesh.castShadow = is3d;
          scene.add(mesh);
          return mesh;
        };
        for (const { x: mx, z: mz, type } of gymStations(feature)) {
          if (type === 'treadmill') {
            // Treadmill: a low belt with a console on two uprights
            add(belt, machineMaterial, mx, 0.09, mz);
            add(upright, metalMaterial, mx - 0.32, 0.6, mz - 0.7);
            add(upright, metalMaterial, mx + 0.32, 0.6, mz - 0.7);
            add(consoleGeometry, accentMaterial, mx, 1.2, mz - 0.7).rotation.x = -0.4;
          } else if (type === 'machine') {
            add(machine, machineMaterial, mx, 0.45, mz);
            add(handle, accentMaterial, mx, 1.0, mz - 0.7);
          } else {
            // Bench with a barbell on a rack
            add(bench, machineMaterial, mx, 0.45, mz + 0.1);
            add(upright, metalMaterial, mx - 0.3, 0.6, mz - 0.55);
            add(upright, metalMaterial, mx + 0.3, 0.6, mz - 0.55);
            add(bar, metalMaterial, mx, 1.15, mz - 0.55).rotation.z = Math.PI / 2;
            for (const side of [-1, 1]) {
              add(plate, plateMaterial, mx + side * 0.55, 1.15, mz - 0.55).rotation.z = Math.PI / 2;
            }
          }
        }
        // Dumbbell rack along the back wall
        const rackW = Math.min(4, w - 1);
        addBox(
          rackW,
          0.5,
          0.4,
          machineMaterial,
          feature.x + w - rackW / 2 - 0.4,
          0.25,
          feature.y + 0.3,
        );
        const bells = Math.floor(rackW / 0.4);
        for (let i = 0; i < bells; i += 1) {
          // A short rod lying across the rack
          const dumbbell = add(
            plate,
            i % 2 ? accentMaterial : plateMaterial,
            feature.x + w - rackW - 0.4 + (i + 0.5) * 0.4,
            0.58,
            feature.y + 0.3,
          );
          dumbbell.scale.set(0.4, 5, 0.4);
          dumbbell.rotation.x = Math.PI / 2;
        }
      } else if (feature.kind === 'entrance') {
        // Doorway: a frame with glass doors and a mat in front
        const w = feature.w ?? 4;
        const d = feature.h ?? 2;
        const mat = box(w, 0.04, d, rimFor(ENTRANCE_COLOR));
        mat.position.set(feature.x + w / 2, 0.02, feature.y + d / 2);
        track(mat.geometry);
        scene.add(mat);
        const frameMaterial = rimFor(TOWER_COLOR);
        const posts: [number, number, number, number, number][] = [
          [0.2, 2.4, 0.2, 0.1, 1.2],
          [0.2, 2.4, 0.2, w - 0.1, 1.2],
          [w, 0.25, 0.25, w / 2, 2.45],
        ];
        for (const [pw, ph, pd, px, py] of posts) {
          const post = box(pw, ph, pd, frameMaterial);
          post.position.set(feature.x + px, py, feature.y + 0.1);
          post.castShadow = is3d;
          track(post.geometry);
          scene.add(post);
        }
        const doors = box(
          w - 0.3,
          2.2,
          0.06,
          track(
            new THREE.MeshStandardMaterial({
              color: GLASS_COLOR,
              transparent: true,
              opacity: 0.45,
              roughness: 0.1,
            }),
          ),
        );
        doors.position.set(feature.x + w / 2, 1.1, feature.y + 0.1);
        track(doors.geometry);
        scene.add(doors);
      } else if (feature.kind === 'windows') {
        const w = feature.w ?? 1;
        const d = feature.h ?? 0.3;
        const glass = box(
          w,
          WINDOW_HEIGHT,
          d,
          track(
            new THREE.MeshStandardMaterial({
              color: GLASS_COLOR,
              transparent: true,
              opacity: 0.35,
              roughness: 0.1,
              metalness: 0.3,
            }),
          ),
        );
        glass.position.set(feature.x + w / 2, WINDOW_HEIGHT / 2, feature.y + d / 2);
        track(glass.geometry);
        scene.add(glass);
        // Window frames every 3 m
        for (let fx = 0; fx <= w + 0.01; fx += 3) {
          const frame = box(0.12, WINDOW_HEIGHT, d + 0.05, bridgeMaterial);
          frame.position.set(feature.x + Math.min(fx, w), WINDOW_HEIGHT / 2, feature.y + d / 2);
          track(frame.geometry);
          scene.add(frame);
        }
      }
    }

    // After dark, warm lamps over the café, gym and entrance
    if (night && is3d) {
      for (const feature of layout.features ?? []) {
        if (feature.kind !== 'cafe' && feature.kind !== 'gym' && feature.kind !== 'entrance') {
          continue;
        }
        const lamp = new THREE.PointLight(WARM_LIGHT_COLOR, 45, 14);
        lamp.position.set(
          feature.x + (feature.w ?? 4) / 2,
          3.6,
          feature.y + (feature.h ?? 3) / 2 + 0.5,
        );
        scene.add(lamp);
      }
    }

    const props = createSceneProps({
      scene,
      layout,
      frame,
      track,
      castShadow: is3d,
      night,
      waterY: WATER_Y,
      rimWidth: RIM_WIDTH,
      isLanePool,
    });

    const life = createSceneLife({
      seats: props.seats,
      scene,
      layout,
      frame,
      track,
      people,
      weather,
      castShadow: is3d,
      waterY: WATER_Y,
      rimWidth: RIM_WIDTH,
      roomHeight: ROOM_HEIGHT,
      rimHeight: RIM_HEIGHT,
    });

    const outline = new THREE.LineSegments(
      track(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1))),
      track(new THREE.LineBasicMaterial({ color: SELECTED_COLOR })),
    );
    outline.visible = false;
    scene.add(outline);

    // Cameras
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    ortho.position.set(cx, 100, cz);
    ortho.up.set(0, 0, -1);
    ortho.lookAt(cx, 0, cz);
    const perspective = new THREE.PerspectiveCamera(38, 1, 0.5, 400);
    const camera: THREE.Camera = is3d ? perspective : ortho;
    const target = new THREE.Vector3(cx, 0, cz);
    const corners = [frame.x, frame.x + frame.w].flatMap((x) =>
      [frame.y, frame.y + frame.h].flatMap((z) =>
        [
          0,
          layout.features?.some((f) => f.kind === 'windows') ? WINDOW_HEIGHT : CELL_HEIGHT.reserved,
        ].map((y) => new THREE.Vector3(x, y, z)),
      ),
    );
    const projected = new THREE.Vector3();
    const elevation = THREE.MathUtils.degToRad(52);
    let distance = 50;

    const placePerspective = (azimuth: number) => {
      const horizontal = distance * Math.cos(elevation);
      perspective.position.set(
        target.x + horizontal * Math.sin(azimuth),
        distance * Math.sin(elevation),
        target.z + horizontal * Math.cos(azimuth),
      );
      perspective.lookAt(target);
    };

    const fitCameras = (width: number, height: number) => {
      const aspect = width / Math.max(height, 1);
      // Orthographic: contain the frame, centred
      const halfH = frame.w / aspect > frame.h ? frame.w / aspect / 2 : frame.h / 2;
      const halfW = halfH * aspect;
      Object.assign(ortho, { left: -halfW, right: halfW, top: halfH, bottom: -halfH });
      ortho.updateProjectionMatrix();
      // Perspective: back off until the whole frame fits
      perspective.aspect = aspect;
      perspective.updateProjectionMatrix();
      // Move the camera until the frame's corners just fit on screen, also at
      // both ends of the sway
      const margin = 0.94;
      const azimuths = autoRotate && !reducedMotion ? [-SWAY, 0, SWAY] : [0];
      for (let i = 0; i < 6; i += 1) {
        let extent = 0;
        for (const azimuth of azimuths) {
          placePerspective(azimuth);
          perspective.updateMatrixWorld();
          for (const corner of corners) {
            projected.copy(corner).project(perspective);
            extent = Math.max(extent, Math.abs(projected.x), Math.abs(projected.y));
          }
        }
        distance *= extent / margin;
      }
    };

    let width = 1;
    let height = 1;
    const placeLabels = () => {
      for (const label of labels) {
        const element = labelRefs.current.get(label.key);
        if (!element) {
          continue;
        }
        projected.copy(label.anchor);
        if (label.cellId) {
          projected.y = WATER_Y + (cells.get(label.cellId)?.height ?? 0) + 0.05;
        }
        projected.project(camera);
        const x = ((projected.x + 1) / 2) * width;
        const y = ((1 - projected.y) / 2) * height;
        element.style.transform = `translate(${x}px, ${y}px)`;
      }
    };

    const updateOutline = () => {
      const id = selectedRef.current;
      const cell = id ? cells.get(id) : undefined;
      outline.visible = Boolean(cell);
      if (cell) {
        outline.scale.set(cell.mesh.scale.x + 0.1, cell.height + 0.1, cell.mesh.scale.z + 0.1);
        outline.position.set(cell.mesh.position.x, WATER_Y + cell.height / 2, cell.mesh.position.z);
      }
    };

    const timer = new THREE.Timer();
    let animationFrame = 0;

    const tick = () => {
      animationFrame = 0;
      timer.update();
      const elapsed = timer.getElapsed();
      let growing = false;

      // Grow and shrink cells towards their status height
      for (const cell of cells.values()) {
        const diff = cell.targetHeight - cell.height;
        if (Math.abs(diff) > 0.002 && !reducedMotion) {
          cell.height += diff * 0.12;
          growing = true;
        } else {
          cell.height = cell.targetHeight;
        }
        cell.mesh.scale.y = cell.height;
        cell.mesh.position.y = WATER_Y + cell.height / 2;
      }

      if (is3d) {
        placePerspective(autoRotate && !reducedMotion ? Math.sin(elapsed * 0.12) * SWAY : 0);
      }
      if (!reducedMotion) {
        water.update(elapsed);
      }
      life.update(reducedMotion ? 0 : elapsed, statesRef.current, perLaneRef.current);
      props.update(new Date());
      updateOutline();
      renderer.render(scene, camera);
      placeLabels();

      // Water and camera keep moving; with reduced motion render only on demand
      if (!reducedMotion || growing) {
        animationFrame = requestAnimationFrame(tick);
      }
    };

    const requestRender = () => {
      if (!animationFrame) {
        animationFrame = requestAnimationFrame(tick);
      }
    };
    requestRenderRef.current = requestRender;

    const resize = () => {
      width = container.clientWidth;
      height = container.clientHeight;
      renderer.setSize(width, height, false);
      fitCameras(width, height);
      requestRender();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();

    // Picking
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let hovered: string | null = null;
    const pick = (event: PointerEvent): string | null => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(cellMeshes, false)[0];
      return (hit?.object.userData['cellId'] as string | undefined) ?? null;
    };
    const setHover = (cellId: string | null) => {
      if (hovered === cellId) {
        return;
      }
      const previous = cells.get(hovered ?? '');
      if (previous) {
        setCellGlow(previous);
      }
      hovered = cellId;
      const next = cells.get(cellId ?? '');
      if (next) {
        setCellGlow(next, true);
      }
      canvas.style.cursor = cellId ? 'pointer' : 'default';
      requestRender();
    };
    const onPointerMove = (event: PointerEvent) => {
      if (onSelectRef.current) {
        setHover(pick(event));
      }
    };
    const onPointerLeave = () => setHover(null);
    const onPointerUp = (event: PointerEvent) => onSelectRef.current?.(pick(event));
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('pointerup', onPointerUp);

    return () => {
      cancelAnimationFrame(animationFrame);
      observer.disconnect();
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('pointerup', onPointerUp);
      disposables.forEach((item) => item.dispose());
      renderer.dispose();
      canvas.remove();
      cells.clear();
      requestRenderRef.current = () => {};
    };
  }, [layout, view, frame, labels, autoRotate, people, night, weather]);

  // Recolour and resize cells when the states change (also after a rebuild)
  useEffect(() => {
    applyStates(cellsRef.current, states, view);
    statesRef.current = states;
    requestRenderRef.current();
  }, [states, view, layout, autoRotate, people]);

  useEffect(() => {
    perLaneRef.current = swimmersPerLane;
    requestRenderRef.current();
  }, [swimmersPerLane]);

  useEffect(() => {
    selectedRef.current = selectedCellId;
    requestRenderRef.current();
  }, [selectedCellId]);

  return (
    <div
      ref={containerRef}
      className={cn(
        'relative w-full overflow-hidden rounded-xl bg-slate-900/40',
        fill ? 'h-full' : 'max-h-[62vh]',
        className,
      )}
      style={
        fill ? undefined : { aspectRatio: `${frame.w} / ${frame.h * (view === '3d' ? 0.8 : 1)}` }
      }
    >
      {/* Labels are HTML so they stay sharp; positions follow the camera */}
      <div className="pointer-events-none absolute inset-0 select-none" aria-hidden="true">
        {labels.map((label) => (
          <span
            key={label.key}
            ref={(element) => {
              if (element) {
                labelRefs.current.set(label.key, element);
              } else {
                labelRefs.current.delete(label.key);
              }
            }}
            className="absolute left-0 top-0 will-change-transform"
          >
            <span
              className={cn(
                'block whitespace-nowrap font-bold leading-none',
                label.kind !== 'cell'
                  ? cn(
                      'rounded bg-slate-900/70 px-1.5 py-0.5 text-white',
                      label.kind === 'pool' && '-translate-y-full',
                      largeLabels ? 'text-lg' : 'text-[10px] sm:text-xs',
                    )
                  : cn(
                      '-translate-y-1/2 pl-0.5 text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)]',
                      largeLabels ? 'text-sm' : 'text-[9px] sm:text-[11px]',
                    ),
              )}
            >
              {label.text}
              {label.cellId ? <FreeAtTag state={states[label.cellId]} large={largeLabels} /> : null}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
};

export default PoolMapCanvas;
