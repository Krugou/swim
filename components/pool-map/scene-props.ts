import * as THREE from 'three';
import type { HallLayout, PoolArea } from '@/lib/pool-layouts';
import { createDeckSpace, type Rect } from '@/components/pool-map/hall-geometry';
import { canvasFont } from '@/lib/canvas-font';

/**
 * Props around the pools: underwater lights, pace clocks, rescue rings,
 * benches, plants, kickboards, sun loungers and parasols by outdoor pools,
 * light poles, and a lit sign and turnstiles at the entrance. Everything is
 * placed only where the deck is free.
 */

const WOOD_COLOR = '#b45309';
const BENCH_LEG_COLOR = '#475569';
const METAL_COLOR = '#cbd5e1';
const RING_RED = '#dc2626';
const RING_WHITE = '#f8fafc';
const POT_COLORS = ['#c2410c', '#f8fafc', '#334155'];
const LEAF_COLORS = ['#15803d', '#16a34a', '#166534'];
const KICKBOARD_COLORS = ['#facc15', '#38bdf8', '#f472b6', '#22c55e', '#f97316', '#a855f7'];
const LOUNGER_COLOR = '#f8fafc';
const CUSHION_COLORS = ['#38bdf8', '#f97316', '#facc15'];
const PARASOL_COLORS = ['#ef4444', '#0ea5e9', '#f59e0b'];
const SIGN_COLOR = '#0f766e';
const UNDERWATER_LIGHT_COLOR = '#e0f2fe';
const LAMP_COLOR = '#fef3c7';

type Track = <T extends { dispose: () => void }>(item: T) => T;

/** A free seat on a bench; `facing` turns a figure that faces +x to face away from the bench back. */
export interface Seat {
  x: number;
  y: number;
  z: number;
  facing: number;
}

export interface ScenePropsOptions {
  scene: THREE.Scene;
  layout: HallLayout;
  frame: Rect;
  track: Track;
  castShadow: boolean;
  night: boolean;
  waterY: number;
  rimWidth: number;
  isLanePool: (pool: PoolArea) => boolean;
}

export interface SceneProps {
  /** Seats on benches and loungers for people to sit on. */
  seats: Seat[];
  /** Moves the clock hands. */
  update: (now: Date) => void;
}

export const createSceneProps = (options: ScenePropsOptions): SceneProps => {
  const { scene, layout, frame, track, castShadow, night, waterY, rimWidth } = options;
  const space = createDeckSpace(layout, frame, rimWidth);
  const materials = new Map<string, THREE.Material>();
  const material = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) => {
    const key = `${color}:${JSON.stringify(extra)}`;
    const existing = materials.get(key);
    if (existing) {
      return existing;
    }
    const created = track(new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...extra }));
    materials.set(key, created);
    return created;
  };
  const metal = material(METAL_COLOR, { metalness: 0.7, roughness: 0.3 });
  const geometries = new Map<string, THREE.BufferGeometry>();
  const boxGeometry = (w: number, h: number, d: number) => {
    const key = `box:${w}:${h}:${d}`;
    const existing = geometries.get(key);
    if (existing) {
      return existing;
    }
    const created = track(new THREE.BoxGeometry(w, h, d));
    geometries.set(key, created);
    return created;
  };
  const add = <T extends THREE.Object3D>(object: T, parent: THREE.Object3D = scene) => {
    object.traverse((child) => {
      child.castShadow = castShadow;
    });
    parent.add(object);
    return object;
  };
  const addBox = (
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    parent: THREE.Object3D = scene,
  ) => {
    const mesh = new THREE.Mesh(boxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    return add(mesh, parent);
  };
  const seats: Seat[] = [];
  const clockHands: { second: THREE.Object3D; minute: THREE.Object3D }[] = [];
  const random = (() => {
    let seed = layout.hallName.length * 9301 + 49297;
    return () => {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    };
  })();
  const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)] as T;

  // ---- Underwater lights along both long walls of every pool --------------
  const glowGeometry = track(new THREE.CircleGeometry(0.28, 16));
  const glowMaterial = track(
    new THREE.MeshBasicMaterial({
      color: UNDERWATER_LIGHT_COLOR,
      transparent: true,
      opacity: night ? 0.85 : 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  for (const pool of layout.pools) {
    const count = Math.max(1, Math.round(pool.w / 5));
    for (let i = 0; i < count; i += 1) {
      for (const z of [pool.y + 0.35, pool.y + pool.h - 0.35]) {
        const glow = new THREE.Mesh(glowGeometry, glowMaterial);
        glow.rotation.x = -Math.PI / 2;
        glow.position.set(pool.x + ((i + 0.5) * pool.w) / count, waterY + 0.004, z);
        glow.scale.set(1.6, 1, 1);
        scene.add(glow);
      }
    }
  }

  // ---- Pace clocks at the end of lane pools -------------------------------
  const clockFace = track(new THREE.CylinderGeometry(0.55, 0.55, 0.06, 32));
  const clockRim = track(new THREE.TorusGeometry(0.56, 0.05, 8, 32));
  const addClock = (x: number, z: number) => {
    const clock = new THREE.Group();
    clock.position.set(x, 0, z);
    const post = new THREE.Mesh(track(new THREE.CylinderGeometry(0.05, 0.07, 1.5, 8)), metal);
    post.position.y = 0.75;
    add(post, clock);
    // The face leans back so it reads from above
    const head = new THREE.Group();
    head.position.y = 1.9;
    head.rotation.x = -0.75;
    clock.add(head);
    const face = new THREE.Mesh(clockFace, material('#f8fafc'));
    face.rotation.x = Math.PI / 2;
    const rim = new THREE.Mesh(clockRim, material('#0f172a'));
    head.add(face, rim);
    for (let tick = 0; tick < 12; tick += 1) {
      const angle = (tick / 12) * Math.PI * 2;
      const mark = new THREE.Mesh(
        boxGeometry(tick % 3 === 0 ? 0.06 : 0.035, 0.12, 0.02),
        material('#0f172a'),
      );
      mark.position.set(Math.sin(angle) * 0.44, Math.cos(angle) * 0.44, 0.04);
      mark.rotation.z = -angle;
      head.add(mark);
    }
    const hand = (length: number, width: number, color: string) => {
      const pivot = new THREE.Group();
      pivot.position.z = 0.05;
      const mesh = new THREE.Mesh(boxGeometry(width, length, 0.02), material(color));
      mesh.position.y = length / 2 - 0.06;
      pivot.add(mesh);
      head.add(pivot);
      return pivot;
    };
    clockHands.push({ minute: hand(0.36, 0.05, '#0f172a'), second: hand(0.46, 0.025, RING_RED) });
    scene.add(clock);
  };
  for (const pool of layout.pools) {
    if (!options.isLanePool(pool)) {
      continue;
    }
    const z = pool.y + pool.h / 2;
    const right = { x: pool.x + pool.w + rimWidth + 0.15, y: z - 0.6, w: 1.1, h: 1.2 };
    const left = { x: pool.x - rimWidth - 1.6, y: z - 0.6, w: 1.1, h: 1.2 };
    for (const spot of [right, left]) {
      if (space.take(spot)) {
        addClock(spot.x + spot.w / 2, spot.y + spot.h / 2);
        break;
      }
    }
  }

  // ---- Rescue rings on posts near each pool -------------------------------
  const ringArc = track(new THREE.TorusGeometry(0.3, 0.08, 8, 12, Math.PI / 2));
  const addRing = (x: number, z: number) => {
    const stand = new THREE.Group();
    stand.position.set(x, 0, z);
    addBox(0.08, 1.3, 0.08, metal, 0, 0.65, 0, stand);
    const ring = new THREE.Group();
    ring.position.set(0, 0.95, 0.12);
    ring.rotation.x = -0.4;
    for (let i = 0; i < 4; i += 1) {
      const arc = new THREE.Mesh(ringArc, material(i % 2 ? RING_WHITE : RING_RED));
      arc.rotation.z = (i * Math.PI) / 2;
      ring.add(arc);
    }
    stand.add(ring);
    add(stand);
  };
  for (const pool of layout.pools) {
    const candidates = [
      { x: pool.x - rimWidth - 0.6, y: pool.y + pool.h + rimWidth + 0.15 },
      { x: pool.x + pool.w + rimWidth + 0.2, y: pool.y + pool.h + rimWidth + 0.15 },
      { x: pool.x + pool.w + rimWidth + 0.2, y: pool.y - rimWidth - 0.75 },
      { x: pool.x - rimWidth - 0.6, y: pool.y - rimWidth - 0.75 },
    ];
    for (const c of candidates) {
      if (space.take({ ...c, w: 0.5, h: 0.5 })) {
        addRing(c.x + 0.25, c.y + 0.25);
        break;
      }
    }
  }

  // ---- Benches along the pools, further out than the walking path ---------
  const addBench = (x: number, z: number, facing: 1 | -1) => {
    // facing: 1 = seat faces +z, -1 = faces -z (towards the pool)
    const bench = new THREE.Group();
    bench.position.set(x, 0, z);
    for (let slat = 0; slat < 3; slat += 1) {
      addBox(2, 0.05, 0.13, material(WOOD_COLOR), 0, 0.45, (slat - 1) * 0.16, bench);
    }
    addBox(2, 0.3, 0.05, material(WOOD_COLOR), 0, 0.72, -facing * 0.26, bench);
    for (const lx of [-0.85, 0.85]) {
      addBox(0.08, 0.45, 0.45, material(BENCH_LEG_COLOR), lx, 0.22, 0, bench);
      addBox(0.06, 0.4, 0.06, material(BENCH_LEG_COLOR), lx, 0.65, -facing * 0.26, bench);
    }
    add(bench);
    for (const sx of [-0.5, 0.5]) {
      seats.push({ x: x + sx, y: 0.48, z, facing: facing > 0 ? -Math.PI / 2 : Math.PI / 2 });
    }
  };
  for (const pool of layout.pools) {
    let benches = 0;
    for (const side of [1, -1] as const) {
      const z = side > 0 ? pool.y + pool.h + rimWidth + 1.9 : pool.y - rimWidth - 1.9;
      for (let x = pool.x + 2; x + 2 <= pool.x + pool.w && benches < 3; x += 7) {
        if (space.take({ x: x - 0.2, y: z - 0.4, w: 2.4, h: 0.8 })) {
          addBench(x + 1, z, side > 0 ? -1 : 1);
          benches += 1;
        }
      }
    }
  }

  // ---- Potted plants in the corners and along the edges of the deck -------
  const leafGeometry = track(new THREE.IcosahedronGeometry(0.35, 0));
  const addPlant = (x: number, z: number) => {
    const plant = new THREE.Group();
    plant.position.set(x, 0, z);
    const pot = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.32, 0.24, 0.55, 12)),
      material(pick(POT_COLORS)),
    );
    pot.position.y = 0.275;
    plant.add(pot);
    for (let i = 0; i < 4; i += 1) {
      const leaf = new THREE.Mesh(leafGeometry, material(pick(LEAF_COLORS)));
      const angle = (i / 4) * Math.PI * 2 + random();
      leaf.position.set(Math.cos(angle) * 0.18, 0.8 + i * 0.18, Math.sin(angle) * 0.18);
      leaf.scale.setScalar(0.8 + random() * 0.5);
      leaf.rotation.set(random() * 3, random() * 3, 0);
      plant.add(leaf);
    }
    add(plant);
  };
  const inset = 0.8;
  const plantSpots = [
    [frame.x + inset, frame.y + inset],
    [frame.x + frame.w - inset, frame.y + inset],
    [frame.x + inset, frame.y + frame.h - inset],
    [frame.x + frame.w - inset, frame.y + frame.h - inset],
    [frame.x + frame.w / 2, frame.y + inset],
    [frame.x + frame.w / 2, frame.y + frame.h - inset],
    [frame.x + inset, frame.y + frame.h / 2],
    [frame.x + frame.w - inset, frame.y + frame.h / 2],
  ];
  for (const [x = 0, z = 0] of plantSpots) {
    if (space.take({ x: x - 0.4, y: z - 0.4, w: 0.8, h: 0.8 })) {
      addPlant(x, z);
    }
  }

  // ---- Kickboards and pool noodles by the smaller pools -------------------
  const kickboard = boxGeometry(0.42, 0.035, 0.3);
  const noodle = track(new THREE.CylinderGeometry(0.06, 0.06, 1.3, 8));
  for (const pool of layout.pools) {
    if (options.isLanePool(pool)) {
      continue;
    }
    const spots = [
      { x: pool.x + pool.w + rimWidth + 0.2, y: pool.y },
      { x: pool.x - rimWidth - 1.5, y: pool.y },
      { x: pool.x + pool.w - 1.3, y: pool.y - rimWidth - 1.6 },
      { x: pool.x, y: pool.y + pool.h + rimWidth + 1.1 },
    ];
    const spot = spots.find((s) => space.take({ ...s, w: 1.3, h: 0.7 }));
    if (!spot) {
      continue;
    }
    for (let i = 0; i < 7; i += 1) {
      const board = new THREE.Mesh(kickboard, material(pick(KICKBOARD_COLORS)));
      board.position.set(spot.x + 0.3, 0.02 + i * 0.04, spot.y + 0.35);
      board.rotation.y = (random() - 0.5) * 0.3;
      add(board);
    }
    // Noodles standing in a bin
    const bin = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.22, 0.2, 0.5, 12, 1, true)),
      material('#64748b', { side: THREE.DoubleSide }),
    );
    bin.position.set(spot.x + 0.95, 0.25, spot.y + 0.35);
    add(bin);
    for (let i = 0; i < 5; i += 1) {
      const n = new THREE.Mesh(noodle, material(pick(KICKBOARD_COLORS)));
      const angle = (i / 5) * Math.PI * 2;
      n.position.set(
        spot.x + 0.95 + Math.cos(angle) * 0.1,
        0.65,
        spot.y + 0.35 + Math.sin(angle) * 0.1,
      );
      n.rotation.set(Math.sin(angle) * 0.15, 0, -Math.cos(angle) * 0.15);
      add(n);
    }
  }

  // ---- Outdoor pools: light poles, and loungers and parasols in season ----
  const month = new Date().getMonth() + 1;
  const lampMaterial = track(
    new THREE.MeshStandardMaterial({
      color: LAMP_COLOR,
      emissive: LAMP_COLOR,
      emissiveIntensity: night ? 1.6 : 0.2,
    }),
  );
  for (const pool of layout.pools) {
    if (!pool.season) {
      continue;
    }
    // Light poles at the corners
    for (const [x, z] of [
      [pool.x - rimWidth - 0.9, pool.y - rimWidth - 0.9],
      [pool.x + pool.w + rimWidth + 0.5, pool.y - rimWidth - 0.9],
      [pool.x - rimWidth - 0.9, pool.y + pool.h + rimWidth + 0.5],
      [pool.x + pool.w + rimWidth + 0.5, pool.y + pool.h + rimWidth + 0.5],
    ] as const) {
      if (!space.take({ x: x - 0.2, y: z - 0.2, w: 0.4, h: 0.4 })) {
        continue;
      }
      const pole = new THREE.Group();
      pole.position.set(x, 0, z);
      const shaft = new THREE.Mesh(track(new THREE.CylinderGeometry(0.06, 0.09, 4, 8)), metal);
      shaft.position.y = 2;
      const lamp = new THREE.Mesh(boxGeometry(0.6, 0.15, 0.35), lampMaterial);
      lamp.position.set(0, 4, 0);
      pole.add(shaft, lamp);
      add(pole);
    }
    const inSeason = month >= pool.season.fromMonth && month <= pool.season.toMonth;
    if (!inSeason) {
      continue;
    }
    let placed = 0;
    for (const side of [1, -1]) {
      const z = side > 0 ? pool.y + pool.h + rimWidth + 2.2 : pool.y - rimWidth - 2.2;
      for (let x = pool.x + 1; x + 2.5 <= pool.x + pool.w && placed < 8; x += 3.2) {
        if (!space.take({ x, y: z - 1, w: 2.8, h: 2 })) {
          continue;
        }
        placed += 1;
        // A lounger facing the pool, a parasol beside it
        const lounger = new THREE.Group();
        lounger.position.set(x + 0.9, 0, z);
        // Backrest on the far side, so the lounger faces the pool
        lounger.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
        addBox(1.6, 0.08, 0.6, material(LOUNGER_COLOR), -0.2, 0.32, 0, lounger);
        addBox(1.1, 0.06, 0.55, material(pick(CUSHION_COLORS)), -0.4, 0.38, 0, lounger);
        const back = addBox(0.7, 0.08, 0.6, material(LOUNGER_COLOR), 0.75, 0.55, 0, lounger);
        back.rotation.z = 0.7;
        for (const lx of [-0.9, 0.5]) {
          addBox(0.06, 0.3, 0.5, material(BENCH_LEG_COLOR), lx, 0.15, 0, lounger);
        }
        add(lounger);
        const parasol = new THREE.Group();
        parasol.position.set(x + 2.2, 0, z);
        const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.04, 0.04, 2.3, 6)), metal);
        pole.position.y = 1.15;
        const canopy = new THREE.Mesh(
          track(new THREE.ConeGeometry(1.1, 0.45, 8)),
          material(pick(PARASOL_COLORS), { side: THREE.DoubleSide }),
        );
        canopy.position.y = 2.3;
        parasol.add(pole, canopy);
        add(parasol);
      }
    }
  }

  // ---- Entrance: a lit sign over the doors and turnstiles behind them -----
  for (const feature of layout.features ?? []) {
    if (feature.kind !== 'entrance') {
      continue;
    }
    const w = feature.w ?? 4;
    const d = feature.h ?? 2;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 96;
    const context = canvas.getContext('2d');
    if (context) {
      context.fillStyle = SIGN_COLOR;
      context.fillRect(0, 0, 512, 96);
      context.fillStyle = '#ffffff';
      context.font = canvasFont('bold 40px');
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(layout.hallName.toUpperCase(), 256, 50, 480);
    }
    const texture = track(new THREE.CanvasTexture(canvas));
    texture.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(
      boxGeometry(Math.min(w, 5), 0.55, 0.1),
      track(
        new THREE.MeshStandardMaterial({
          map: texture,
          emissive: '#ffffff',
          emissiveMap: texture,
          emissiveIntensity: night ? 0.9 : 0.25,
        }),
      ),
    );
    sign.position.set(feature.x + w / 2, 2.95, feature.y + 0.1);
    sign.rotation.x = -0.35;
    add(sign);
    const gates = Math.max(2, Math.min(4, Math.floor(w / 1.3)));
    for (let i = 0; i <= gates; i += 1) {
      const gx = feature.x + 0.4 + (i * (w - 0.8)) / gates;
      addBox(
        0.18,
        0.95,
        0.7,
        material('#334155', { metalness: 0.4 }),
        gx,
        0.475,
        feature.y + d - 0.8,
      );
      if (i < gates) {
        const arm = addBox(
          (w - 0.8) / gates - 0.3,
          0.04,
          0.04,
          metal,
          gx + (w - 0.8) / gates / 2,
          0.8,
          feature.y + d - 0.8,
        );
        arm.castShadow = false;
      }
    }
  }

  return {
    seats,
    update: (now) => {
      const seconds = now.getSeconds() + now.getMilliseconds() / 1000;
      for (const hands of clockHands) {
        hands.second.rotation.z = -(seconds / 60) * Math.PI * 2;
        hands.minute.rotation.z = -((now.getMinutes() + seconds / 60) / 60) * Math.PI * 2;
      }
    },
  };
};
