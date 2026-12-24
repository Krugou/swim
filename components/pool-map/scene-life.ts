import * as THREE from 'three';
import { getFeatureRect, type HallLayout } from '@/lib/pool-layouts';
import type { CellState } from '@/lib/pool-status';
import type { Precipitation } from '@/lib/weather-service';
import { cafeTables, findWalkerPaths, gymStations } from '@/components/pool-map/hall-geometry';
import type { Seat } from '@/components/pool-map/scene-props';

/**
 * Miniature life for the pool map: saunas with rising steam and showers
 * with falling water on the changing rooms, and (in kiosk mode) tiny swimmers in free lanes and people walking
 * on the deck. Figures are drawn larger than life so they read at map scale.
 */

const SKIN_COLORS = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];
const CAP_COLORS = ['#facc15', '#f97316', '#ef4444', '#ec4899', '#a855f7', '#22c55e', '#ffffff'];
const HAIR_COLORS = ['#1c1917', '#44403c', '#78350f', '#a16207', '#e7e5e4'];
const TOWEL_COLORS = ['#ffffff', '#38bdf8', '#f472b6', '#facc15'];
const OUTFIT_COLORS = ['#1d4ed8', '#be123c', '#0f766e', '#7c3aed', '#ea580c', '#334155'];
const SAUNA_COLOR = '#a16207';
const SAUNA_DOOR_COLOR = '#713f12';
const STEAM_COLOR = '#f8fafc';
const STEAM_SAUNA_COLOR = '#e2e8f0';
const STEAM_SAUNA_DOOR_COLOR = '#38bdf8';
const SHOWER_TILE_COLOR = '#bae6fd';
const SHOWER_POLE_COLOR = '#94a3b8';
const SHOWER_WATER_COLOR = '#38bdf8';

const SWIM_SPEED = 2.2;
const WALK_SPEED = 1.3;
const SAUNA_HEIGHT = 0.9;
const STEAM_PUFFS = 6;
const STEAM_RISE = 3.6;
const SHOWER_HEIGHT = 1;
const SHOWER_DROPS = 3;
/** People are drawn this much larger than life so they show at map scale. */
const FIGURE_SCALE = 1.8;
/** Most swimmers per lane and walkers per path (shown by busyness). */
const MAX_PER_LANE = 3;

type Track = <T extends { dispose: () => void }>(item: T) => T;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SceneLifeOptions {
  scene: THREE.Scene;
  layout: HallLayout;
  /** Deck area in layout metres; walkers stay inside it. */
  frame: Rect;
  track: Track;
  /** Add swimmers and walkers (kiosk); saunas are always shown. */
  people: boolean;
  /** Snow or rain over outdoor (seasonal) pools. */
  weather?: Precipitation;
  castShadow: boolean;
  waterY: number;
  rimWidth: number;
  roomHeight: number;
  rimHeight?: number;
  /** Bench seats from the props, some of which get someone sitting on them. */
  seats?: Seat[];
}

export interface SceneLife {
  /**
   * Moves everything to `elapsed` seconds and hides swimmers in lanes that
   * aren't free. `perLane` (1–3) is how many swimmers each free lane shows,
   * from the hall's typical busyness; it also scales the walkers.
   */
  update: (elapsed: number, states: Record<string, CellState>, perLane?: number) => void;
}

/** Small deterministic random generator so figures don't jump between renders. */
const seeded = (text: string) => {
  let seed = 2166136261;
  for (const char of text) {
    seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  }
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const pick = <T>(items: T[], random: () => number): T =>
  items[Math.floor(random() * items.length)] as T;

/** 0 → 1 → 0 as `t` runs over one period, with the direction of travel. */
const pingPong = (t: number) => {
  const phase = ((t % 2) + 2) % 2;
  return phase < 1 ? { at: phase, dir: 1 } : { at: 2 - phase, dir: -1 };
};

interface Mover {
  object: THREE.Object3D;
  /** 0 = always shown; higher slots only show when the hall is busier. */
  slot: number;
  update: (elapsed: number) => void;
}

interface Swimmer extends Mover {
  cellId: string;
}

export const createSceneLife = (options: SceneLifeOptions): SceneLife => {
  const {
    scene,
    layout,
    frame,
    track,
    people,
    weather = null,
    castShadow,
    waterY,
    rimWidth,
    roomHeight,
    rimHeight = 0.35,
    seats = [],
  } = options;
  const random = seeded(layout.hallName);
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  const material = (color: string) => {
    const existing = materials.get(color);
    if (existing) {
      return existing;
    }
    const created = track(new THREE.MeshStandardMaterial({ color, roughness: 0.7 }));
    materials.set(color, created);
    return created;
  };
  const shadowed = <T extends THREE.Object3D>(object: T) => {
    object.traverse((child) => {
      child.castShadow = castShadow;
    });
    return object;
  };

  // ---- Saunas with steam on every changing room -------------------------
  // Soft round puffs that always face the camera
  const steamCanvas = document.createElement('canvas');
  steamCanvas.width = 64;
  steamCanvas.height = 64;
  const steamContext = steamCanvas.getContext('2d');
  if (steamContext) {
    const gradient = steamContext.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
    gradient.addColorStop(0.4, 'rgba(255, 255, 255, 0.5)');
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
    steamContext.fillStyle = gradient;
    steamContext.fillRect(0, 0, 64, 64);
  }
  const steamTexture = track(new THREE.CanvasTexture(steamCanvas));
  const makePuff = () => {
    const puffMaterial = track(
      new THREE.SpriteMaterial({
        map: steamTexture,
        color: STEAM_COLOR,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    );
    const mesh = new THREE.Sprite(puffMaterial);
    scene.add(mesh);
    return { mesh, material: puffMaterial };
  };
  const puffs: {
    mesh: THREE.Sprite;
    material: THREE.SpriteMaterial;
    x: number;
    y: number;
    z: number;
    offset: number;
    size: number;
    strength: number;
  }[] = [];
  const addSauna = (
    cabinX: number,
    cabinZ: number,
    cabinW: number,
    cabinD: number,
    puffCount: number,
    phase: number,
    steam: boolean,
  ) => {
    const cabin = new THREE.Mesh(
      track(new THREE.BoxGeometry(cabinW, SAUNA_HEIGHT, cabinD)),
      material(steam ? STEAM_SAUNA_COLOR : SAUNA_COLOR),
    );
    cabin.position.set(cabinX, roomHeight + SAUNA_HEIGHT / 2, cabinZ);
    const door = new THREE.Mesh(
      track(new THREE.BoxGeometry(cabinW * 0.25, SAUNA_HEIGHT * 0.75, 0.06)),
      material(steam ? STEAM_SAUNA_DOOR_COLOR : SAUNA_DOOR_COLOR),
    );
    door.position.set(
      cabinX - cabinW * 0.2,
      roomHeight + SAUNA_HEIGHT * 0.375,
      cabinZ + cabinD / 2 + 0.03,
    );
    // Plank lines on wooden walls, tile lines on a steam sauna
    for (let i = 1; i < 4; i += 1) {
      const plank = new THREE.Mesh(
        track(new THREE.BoxGeometry(cabinW + 0.02, 0.03, cabinD + 0.02)),
        material(steam ? '#cbd5e1' : SAUNA_DOOR_COLOR),
      );
      plank.position.set(cabinX, roomHeight + (SAUNA_HEIGHT * i) / 4, cabinZ);
      scene.add(plank);
    }
    scene.add(shadowed(cabin), door);
    if (!steam) {
      // Stove chimney at the back corner of the roof
      const chimney = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.1, 0.1, 0.5, 8)),
        material('#292524'),
      );
      chimney.position.set(
        cabinX + cabinW / 2 - 0.25,
        roomHeight + SAUNA_HEIGHT + 0.25,
        cabinZ - cabinD / 2 + 0.25,
      );
      scene.add(shadowed(chimney));
    }

    for (let i = 0; i < puffCount; i += 1) {
      puffs.push({
        ...makePuff(),
        x: cabinX + (random() - 0.5) * cabinW * 0.5,
        y: roomHeight + SAUNA_HEIGHT,
        z: cabinZ + (random() - 0.5) * cabinD * 0.4,
        offset: (i + phase) / puffCount,
        // A steam sauna leaks thicker steam
        size: steam ? 1.35 : 1,
        strength: 1,
      });
    }
  };
  // Showers: a row along the front of the roof, from the right, each with a
  // tiled floor, a pole and drops falling from the head
  const dropGeometry = track(new THREE.SphereGeometry(0.05, 6, 4));
  const dropMaterial = track(
    new THREE.MeshStandardMaterial({ color: SHOWER_WATER_COLOR, transparent: true, opacity: 0.85 }),
  );
  const poleGeometry = track(new THREE.CylinderGeometry(0.04, 0.04, SHOWER_HEIGHT, 6));
  const showerHeadGeometry = track(new THREE.CylinderGeometry(0.13, 0.05, 0.08, 10));
  const tileGeometry = track(new THREE.BoxGeometry(0.8, 0.03, 0.8));
  const drops: { mesh: THREE.Mesh; y: number; offset: number }[] = [];
  const addShowers = (x: number, y: number, w: number, d: number) => {
    const count = Math.max(2, Math.min(5, Math.floor((w * 0.45) / 1)));
    const z = y + d - 0.9;
    for (let i = 0; i < count; i += 1) {
      const sx = x + w - 0.7 - i;
      const tile = new THREE.Mesh(tileGeometry, material(SHOWER_TILE_COLOR));
      tile.position.set(sx, roomHeight + 0.015, z);
      const pole = new THREE.Mesh(poleGeometry, material(SHOWER_POLE_COLOR));
      pole.position.set(sx, roomHeight + SHOWER_HEIGHT / 2, z - 0.35);
      const head = new THREE.Mesh(showerHeadGeometry, material(SHOWER_POLE_COLOR));
      head.position.set(sx, roomHeight + SHOWER_HEIGHT, z - 0.15);
      scene.add(tile, shadowed(pole), head);
      for (let k = 0; k < SHOWER_DROPS; k += 1) {
        const mesh = new THREE.Mesh(dropGeometry, dropMaterial);
        mesh.scale.set(1, 2.2, 1);
        mesh.position.set(sx + (random() - 0.5) * 0.12, roomHeight + SHOWER_HEIGHT * 0.5, z - 0.15);
        scene.add(mesh);
        drops.push({ mesh, y: roomHeight, offset: k / SHOWER_DROPS + random() * 0.2 });
      }
    }
  };

  for (const feature of layout.features ?? []) {
    if (feature.kind !== 'room') {
      continue;
    }
    const w = feature.w ?? 1;
    const d = feature.h ?? 1;
    const steamCount = Math.max(0, Math.round(feature.steamSaunas ?? 0));
    const count = Math.max(1, Math.round(feature.saunas ?? 1)) + steamCount;
    // Cabins in a row along the back of the roof, from the right, clear of
    // the label at the front left
    const cabinW = Math.min(3.2, w * 0.4, (w - 0.8) / count - 0.3);
    const cabinD = Math.min(2.6, d * 0.45);
    const puffsPerCabin = count > 1 ? 4 : STEAM_PUFFS;
    for (let c = 0; c < count; c += 1) {
      const cabinX = feature.x + w - 0.4 - cabinW / 2 - c * (cabinW + 0.3);
      const cabinZ = feature.y + cabinD / 2 + 0.4;
      addSauna(cabinX, cabinZ, cabinW, cabinD, puffsPerCabin, c / count, c < steamCount);
    }
    addShowers(feature.x, feature.y, w, d);
  }

  // ---- Swirl pools: white foam arcs turning round the centre -------------
  const swirls: THREE.Group[] = [];
  const foamMaterial = track(
    new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.75 }),
  );
  for (const feature of layout.features ?? []) {
    if (feature.kind !== 'swirlPool' || feature.r === undefined) {
      continue;
    }
    const group = new THREE.Group();
    group.position.set(feature.x, waterY + 0.03, feature.y);
    for (const [i, radius] of [0.35, 0.6, 0.85].entries()) {
      const arc = new THREE.Mesh(
        track(new THREE.TorusGeometry(feature.r * radius, 0.07, 4, 24, Math.PI * 0.9)),
        foamMaterial,
      );
      arc.rotation.x = -Math.PI / 2;
      arc.rotation.z = (i * Math.PI * 2) / 3;
      group.add(arc);
    }
    scene.add(group);
    swirls.push(group);
  }

  // ---- Whirlpools: bubbles that rise and pop all over the water -----------
  const bubbleGeometry = track(new THREE.SphereGeometry(0.12, 8, 6));
  const bubbleMaterial = track(
    new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.8 }),
  );
  const bubbles: { mesh: THREE.Mesh; offset: number; speed: number }[] = [];
  for (const feature of layout.features ?? []) {
    if (feature.kind !== 'whirlpool' || feature.r === undefined) {
      continue;
    }
    for (let i = 0; i < 14; i += 1) {
      const angle = random() * Math.PI * 2;
      const distance = Math.sqrt(random()) * feature.r * 0.85;
      const mesh = new THREE.Mesh(bubbleGeometry, bubbleMaterial);
      mesh.position.set(
        feature.x + Math.cos(angle) * distance,
        waterY + 0.02,
        feature.y + Math.sin(angle) * distance,
      );
      scene.add(mesh);
      bubbles.push({ mesh, offset: random(), speed: 0.8 + random() * 0.8 });
    }
    // Faint steam over the warm water
    for (let i = 0; i < 4; i += 1) {
      puffs.push({
        ...makePuff(),
        x: feature.x + (random() - 0.5) * feature.r,
        y: waterY,
        z: feature.y + (random() - 0.5) * feature.r,
        offset: i / 4,
        size: 0.9,
        strength: 0.35,
      });
    }
  }

  // ---- Kids' pools: a mushroom fountain with water falling from its cap ---
  const fountainDrops: { mesh: THREE.Mesh; angle: number; offset: number; x: number; z: number }[] =
    [];
  for (const feature of layout.features ?? []) {
    if (feature.kind !== 'kidsPool') {
      continue;
    }
    const rect = getFeatureRect(feature);
    const fx = rect.x + rect.w / 2;
    const fz = rect.y + rect.h / 2;
    const stem = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.12, 0.16, 1.1, 10)),
      material('#f8fafc'),
    );
    stem.position.set(fx, waterY + 0.55, fz);
    const cap = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.7, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2)),
      material('#ef4444'),
    );
    cap.position.set(fx, waterY + 1.05, fz);
    scene.add(shadowed(stem), shadowed(cap));
    // White spots on the cap
    const spotGeometry = track(new THREE.SphereGeometry(0.09, 8, 6));
    for (let spot = 0; spot < 5; spot += 1) {
      const dot = new THREE.Mesh(spotGeometry, material('#ffffff'));
      const a = (spot / 5) * Math.PI * 2;
      dot.position.set(fx + Math.cos(a) * 0.42, waterY + 1.05 + 0.55, fz + Math.sin(a) * 0.42);
      dot.scale.set(1, 0.45, 1);
      scene.add(dot);
    }
    for (let i = 0; i < 16; i += 1) {
      const mesh = new THREE.Mesh(dropGeometry, dropMaterial);
      mesh.scale.set(1, 2.2, 1);
      scene.add(mesh);
      fountainDrops.push({ mesh, angle: (i / 16) * Math.PI * 2, offset: random(), x: fx, z: fz });
    }
  }

  // ---- Snow or rain over outdoor pools ------------------------------------
  const FALL_TOP = 7;
  const falls: { points: THREE.Points; base: Float32Array; speed: number; drift: number }[] = [];
  if (weather) {
    for (const pool of layout.pools) {
      if (!pool.season) {
        continue;
      }
      const count = Math.min(600, Math.round(pool.w * pool.h * (weather === 'snow' ? 0.5 : 0.8)));
      const base = new Float32Array(count * 3);
      for (let i = 0; i < count; i += 1) {
        base[i * 3] = pool.x - 1 + random() * (pool.w + 2);
        base[i * 3 + 1] = random() * FALL_TOP;
        base[i * 3 + 2] = pool.y - 1 + random() * (pool.h + 2);
      }
      const geometry = track(new THREE.BufferGeometry());
      geometry.setAttribute('position', new THREE.BufferAttribute(base.slice(), 3));
      const points = new THREE.Points(
        geometry,
        track(
          new THREE.PointsMaterial({
            color: weather === 'snow' ? '#ffffff' : '#93c5fd',
            size: weather === 'snow' ? 0.35 : 0.16,
            transparent: true,
            opacity: weather === 'snow' ? 0.95 : 0.7,
            depthWrite: false,
          }),
        ),
      );
      scene.add(points);
      falls.push({
        points,
        base,
        speed: weather === 'snow' ? 1.1 : 9,
        drift: weather === 'snow' ? 0.4 : 0,
      });
    }
  }

  const updateSteam = (elapsed: number) => {
    for (const fall of falls) {
      const position = fall.points.geometry.getAttribute('position') as THREE.BufferAttribute;
      const array = position.array as Float32Array;
      for (let i = 0; i < array.length; i += 3) {
        const startY = fall.base[i + 1] ?? 0;
        // Falls from the top and wraps round at the ground
        array[i] = (fall.base[i] ?? 0) + Math.sin(elapsed * 0.7 + i) * fall.drift;
        array[i + 1] = FALL_TOP - ((FALL_TOP - startY + elapsed * fall.speed) % FALL_TOP);
      }
      position.needsUpdate = true;
    }
    for (const swirl of swirls) {
      swirl.rotation.y = -elapsed * 1.4;
    }
    for (const puff of puffs) {
      // Each puff rises, swells, drifts and fades, then starts again
      const p = (elapsed * 0.3 + puff.offset) % 1;
      puff.mesh.position.set(
        puff.x + Math.sin(elapsed * 0.8 + puff.offset * 9) * 0.25 * p,
        puff.y + p * STEAM_RISE,
        puff.z + p * 0.4,
      );
      puff.mesh.scale.setScalar((0.8 + p * 2.2) * puff.size);
      puff.material.opacity = 0.85 * puff.strength * (1 - p) * Math.min(1, p * 6);
    }
    for (const bubble of bubbles) {
      // Swells at the surface, then pops and starts again
      const p = (elapsed * bubble.speed + bubble.offset) % 1;
      bubble.mesh.scale.set(0.4 + p, 0.5 + p * 0.4, 0.4 + p);
      bubble.mesh.visible = p < 0.92;
    }
    for (const drop of fountainDrops) {
      // Falls off the cap's edge in an arc down to the water
      const p = (elapsed * 1.2 + drop.offset) % 1;
      const out = 0.7 + p * 0.35;
      drop.mesh.position.set(
        drop.x + Math.cos(drop.angle) * out,
        waterY + 1.05 - p * p * 1.05,
        drop.z + Math.sin(drop.angle) * out,
      );
    }
    for (const drop of drops) {
      // Falls from the shower head to the floor, then starts again
      const p = (elapsed * 1.6 + drop.offset) % 1;
      drop.mesh.position.y = drop.y + SHOWER_HEIGHT * 0.95 * (1 - p);
    }
  };

  if (!people) {
    return {
      update: (elapsed) => updateSteam(elapsed),
    };
  }

  // ---- Swimmers: up to three per lane or pool part, shown while it is free -
  // Figures lie along +x (head first); limbs hang from pivots so they can swing
  const torsoSwimGeometry = track(new THREE.CapsuleGeometry(0.17, 0.7, 4, 10));
  const suitGeometry = track(new THREE.CapsuleGeometry(0.185, 0.25, 4, 10));
  const headGeometry = track(new THREE.SphereGeometry(0.2, 14, 10));
  const capGeometry = track(
    new THREE.SphereGeometry(0.215, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
  );
  const goggleGeometry = track(new THREE.SphereGeometry(0.055, 8, 6));
  const swimArmGeometry = track(new THREE.CapsuleGeometry(0.065, 0.5, 4, 8));
  const swimLegGeometry = track(new THREE.CapsuleGeometry(0.08, 0.5, 4, 8));
  const splashGeometry = track(new THREE.SphereGeometry(0.22, 8, 6));
  const splashMaterial = track(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
    }),
  );
  /** A limb on a pivot: the limb points along +x from the pivot. */
  const limb = (geometry: THREE.BufferGeometry, color: string, length: number) => {
    const pivot = new THREE.Group();
    const mesh = new THREE.Mesh(geometry, material(color));
    mesh.rotation.z = -Math.PI / 2;
    mesh.position.x = length / 2;
    pivot.add(mesh);
    return pivot;
  };
  const swimmers: Swimmer[] = [];
  for (const pool of layout.pools) {
    for (const cell of pool.cells) {
      const alongX = cell.w >= cell.h;
      const length = alongX ? cell.w : cell.h;
      const across = alongX ? cell.h : cell.w;
      if (length < 3) {
        continue;
      }
      for (let slot = 0; slot < MAX_PER_LANE; slot += 1) {
        const skin = pick(SKIN_COLORS, random);
        const suit = pick(OUTFIT_COLORS, random);
        const backstroke = random() < 0.25;
        const figure = new THREE.Group();
        figure.rotation.order = 'YXZ';
        const torso = new THREE.Mesh(torsoSwimGeometry, material(skin));
        torso.rotation.z = Math.PI / 2;
        torso.position.x = 0.05;
        const swimsuit = new THREE.Mesh(suitGeometry, material(suit));
        swimsuit.rotation.z = Math.PI / 2;
        swimsuit.position.x = -0.3;
        const head = new THREE.Group();
        head.position.set(0.68, 0.04, 0);
        const face = new THREE.Mesh(headGeometry, material(skin));
        const cap = new THREE.Mesh(capGeometry, material(pick(CAP_COLORS, random)));
        // Lying face down: the cap covers the crown (+x) and the back of the head (+y)
        cap.rotation.z = -Math.PI / 4;
        head.add(face, cap);
        for (const side of [-1, 1]) {
          const goggle = new THREE.Mesh(goggleGeometry, material('#0f172a'));
          goggle.position.set(0.12, -0.12, side * 0.07);
          head.add(goggle);
        }
        const arms = [-1, 1].map((side) => {
          const arm = limb(swimArmGeometry, skin, 0.6);
          arm.position.set(0.38, 0.04, side * 0.22);
          return arm;
        });
        const legs = [-1, 1].map((side) => {
          const leg = limb(swimLegGeometry, skin, 0.62);
          leg.position.set(-0.4, 0, side * 0.1);
          leg.rotation.y = Math.PI;
          return leg;
        });
        const splash = new THREE.Mesh(splashGeometry, splashMaterial);
        splash.position.set(-1.05, 0, 0);
        splash.scale.set(1, 0.35, 1);
        figure.add(torso, swimsuit, head, ...arms, ...legs, splash);
        figure.scale.setScalar(FIGURE_SCALE);
        shadowed(figure);
        splash.castShadow = false;
        scene.add(figure);

        const margin = 1;
        const travel = Math.max(0.1, length - margin * 2);
        const offsetAcross = (random() - 0.5) * Math.max(0, across - 1.6);
        const start = random() * 2;
        const kick = random() * Math.PI * 2;
        swimmers.push({
          cellId: cell.id,
          slot,
          object: figure,
          update: (elapsed) => {
            const { at, dir } = pingPong(start + (elapsed * SWIM_SPEED) / travel);
            const along = margin + at * travel;
            const x = alongX ? cell.x + along : cell.x + cell.w / 2 + offsetAcross;
            const z = alongX ? cell.y + cell.h / 2 + offsetAcross : cell.y + along;
            figure.position.set(x, waterY + 0.1 + Math.sin(elapsed * 6 + kick) * 0.03, z);
            figure.rotation.y = alongX
              ? dir > 0
                ? 0
                : Math.PI
              : dir > 0
                ? -Math.PI / 2
                : Math.PI / 2;
            // Body rolls with each stroke; backstrokers lie face up
            const stroke = elapsed * 3.2 + kick;
            figure.rotation.x = (backstroke ? Math.PI : 0) + Math.sin(stroke) * 0.3;
            // Arms turn full circles, half a turn apart: over the water
            // forwards in front crawl, backwards in backstroke
            for (const [i, arm] of arms.entries()) {
              arm.rotation.z = (backstroke ? 1 : -1) * (stroke + i * Math.PI);
            }
            // Flutter kick
            for (const [i, leg] of legs.entries()) {
              leg.rotation.z = Math.sin(elapsed * 11 + kick + i * Math.PI) * 0.35;
            }
            head.rotation.x = backstroke ? 0 : Math.max(0, Math.sin(stroke)) * 0.6;
            splash.scale.set(0.8 + Math.abs(Math.sin(elapsed * 11 + kick)) * 0.6, 0.35, 1);
          },
        });
      }
    }
  }

  // ---- Walkers on the deck, beside pools where nothing is in the way -----
  const paths = findWalkerPaths(layout, frame, rimWidth);

  // Standing figures face +x; limbs hang down from hip and shoulder pivots
  const legGeometry = track(new THREE.CapsuleGeometry(0.085, 0.42, 4, 8));
  const armGeometry = track(new THREE.CapsuleGeometry(0.06, 0.38, 4, 8));
  const torsoGeometry = track(new THREE.CapsuleGeometry(0.19, 0.3, 4, 10));
  const hipsGeometry = track(new THREE.CapsuleGeometry(0.17, 0.08, 4, 10));
  const walkerHeadGeometry = track(new THREE.SphereGeometry(0.16, 14, 10));
  const hairGeometry = track(
    new THREE.SphereGeometry(0.17, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
  );
  const footGeometry = track(new THREE.BoxGeometry(0.22, 0.05, 0.1));
  const towelGeometry = track(new THREE.BoxGeometry(0.12, 0.55, 0.3));
  const rescueTubeGeometry = track(new THREE.CapsuleGeometry(0.07, 0.6, 4, 8));
  /** A limb hanging down from a pivot. */
  const hanging = (geometry: THREE.BufferGeometry, color: string, length: number) => {
    const pivot = new THREE.Group();
    const mesh = new THREE.Mesh(geometry, material(color));
    mesh.position.y = -length / 2;
    pivot.add(mesh);
    return pivot;
  };
  interface Body {
    figure: THREE.Group;
    legs: THREE.Group[];
    arms: THREE.Group[];
    head: THREE.Group;
  }
  const makePerson = (top: string, bottom: string, sitting = false): Body => {
    const skin = pick(SKIN_COLORS, random);
    const figure = new THREE.Group();
    const legs = [-1, 1].map((side) => {
      const leg = hanging(legGeometry, skin, 0.55);
      leg.position.set(0, 0.62, side * 0.1);
      const foot = new THREE.Mesh(footGeometry, material(bottom));
      foot.position.set(0.05, -0.6, 0);
      leg.add(foot);
      return leg;
    });
    const hips = new THREE.Mesh(hipsGeometry, material(bottom));
    hips.position.y = 0.66;
    const torso = new THREE.Mesh(torsoGeometry, material(top));
    torso.position.y = 0.92;
    const arms = [-1, 1].map((side) => {
      const arm = hanging(armGeometry, skin, 0.48);
      arm.position.set(0, 1.08, side * 0.25);
      arm.rotation.x = -side * 0.12;
      return arm;
    });
    const head = new THREE.Group();
    head.position.y = 1.3;
    const face = new THREE.Mesh(walkerHeadGeometry, material(skin));
    const hair = new THREE.Mesh(hairGeometry, material(pick(HAIR_COLORS, random)));
    hair.position.set(-0.015, 0.02, 0);
    hair.rotation.z = 0.35;
    head.add(face, hair);
    figure.add(...legs, hips, torso, ...arms, head);
    if (sitting) {
      // Legs forward and down, as on a chair
      for (const leg of legs) {
        leg.rotation.z = 1.25;
      }
    }
    return { figure, legs, arms, head };
  };
  /** Puts a sitting figure's hips at the group's origin, turned by `yaw`. */
  const seat = (body: Body, yaw: number, scale: number) => {
    const group = new THREE.Group();
    body.figure.position.y = -0.62;
    body.figure.rotation.y = yaw;
    group.add(body.figure);
    group.scale.setScalar(scale);
    shadowed(group);
    scene.add(group);
    return group;
  };
  const casual = () => {
    const outfit = pick(OUTFIT_COLORS, random);
    return makePerson(random() < 0.5 ? outfit : pick(SKIN_COLORS, random), outfit);
  };

  const walkers: Mover[] = [];
  for (const path of paths) {
    // Long paths get a second walker; busier halls add more
    const count = (path.x2 - path.x1 > 30 ? 2 : 1) + MAX_PER_LANE - 1;
    for (let i = 0; i < count; i += 1) {
      const outfit = pick(OUTFIT_COLORS, random);
      // Some are in a swimsuit, some in a T-shirt and shorts
      const top = random() < 0.5 ? outfit : pick(SKIN_COLORS, random);
      const { figure, legs, arms, head } = makePerson(top, outfit);
      if (random() < 0.5) {
        // A towel over one shoulder
        const towel = new THREE.Mesh(towelGeometry, material(pick(TOWEL_COLORS, random)));
        towel.position.set(0, 1.0, 0.2);
        figure.add(towel);
      }
      figure.scale.setScalar(FIGURE_SCALE);
      shadowed(figure);
      scene.add(figure);

      const travel = path.x2 - path.x1;
      const start = random() * 2;
      const step = random() * Math.PI * 2;
      walkers.push({
        slot: i - (path.x2 - path.x1 > 30 ? 1 : 0),
        object: figure,
        update: (elapsed) => {
          const { at, dir } = pingPong(start + (elapsed * WALK_SPEED) / travel);
          const swing = Math.sin(elapsed * 7 + step);
          figure.position.set(path.x1 + at * travel, Math.abs(swing) * 0.04, path.y);
          figure.rotation.y = dir > 0 ? 0 : Math.PI;
          // Legs and the opposite arms swing with each step
          legs[0]?.rotation.set(0, 0, swing * 0.5);
          legs[1]?.rotation.set(0, 0, -swing * 0.5);
          arms[0]?.rotation.set(0.12, 0, -swing * 0.45);
          arms[1]?.rotation.set(-0.12, 0, swing * 0.45);
          head.rotation.y = Math.sin(elapsed * 0.5 + step) * 0.3;
        },
      });
    }
  }

  // ---- Lifeguards on their chairs, looking around -------------------------
  for (const feature of layout.features ?? []) {
    if (feature.kind !== 'lifeguard') {
      continue;
    }
    const { figure, arms, head } = makePerson('#dc2626', '#facc15', true);
    // Hands resting on a rescue tube across the lap
    for (const arm of arms) {
      arm.rotation.z = 0.7;
    }
    const tube = new THREE.Mesh(rescueTubeGeometry, material('#dc2626'));
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0.32, 0.72, 0);
    const visor = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.17, 0.17, 0.04, 14, 1, false, 0, Math.PI)),
      material('#facc15'),
    );
    // Peak over the face (the half disc on the +x side)
    visor.position.set(0.04, 0.1, 0);
    head.add(visor);
    figure.add(tube);
    // Facing +z (out from the chair back), sitting on the seat
    const seated = seat({ figure, legs: [], arms, head }, -Math.PI / 2, FIGURE_SCALE * 0.75);
    seated.position.set(feature.x + (feature.w ?? 1) / 2, 1.65, feature.y + 0.3);
    const look = random() * Math.PI * 2;
    walkers.push({
      slot: -1,
      object: seated,
      update: (elapsed) => {
        seated.rotation.y = Math.sin(elapsed * 0.4 + look) * 0.6;
        head.rotation.y = Math.sin(elapsed * 0.9 + look) * 0.5;
      },
    });
  }

  // ---- Splash rings where divers and sliders hit the water ----------------
  const ringGeometry = track(new THREE.RingGeometry(0.75, 1, 24));
  const makeSplash = () => {
    const ringMaterial = track(
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const ring = new THREE.Mesh(ringGeometry, ringMaterial);
    ring.rotation.x = -Math.PI / 2;
    const column = new THREE.Mesh(splashGeometry, splashMaterial);
    ring.visible = false;
    column.visible = false;
    scene.add(ring, column);
    /** Shows the splash `p` (0–1) of the way through, or hides it. */
    return (x: number, z: number, p: number | null) => {
      ring.visible = p !== null;
      column.visible = p !== null && p < 0.5;
      if (p === null) {
        return;
      }
      ring.position.set(x, waterY + 0.03, z);
      ring.scale.setScalar(0.3 + p * 1.6);
      ringMaterial.opacity = 0.9 * (1 - p);
      column.position.set(x, waterY + 0.2 + p * 0.6, z);
      column.scale.set(1.4 - p, 2.5 * (1 - p * 2), 1.4 - p);
    };
  };

  // ---- Divers: walk to the end of the board, jump, dive and splash --------
  const DIVE_CYCLE = 7.5;
  const DIVER_SCALE = FIGURE_SCALE * 0.75;
  for (const feature of layout.features ?? []) {
    if (feature.kind !== 'divingBoard') {
      continue;
    }
    const w = feature.w ?? 4;
    const d = feature.h ?? 0.6;
    const platform = d > 1;
    const towerW = Math.min(1.8, w * 0.3);
    const top = (feature.elevation ?? 1) + rimHeight + (platform ? 0.25 : 0.12);
    const z = feature.y + d / 2;
    const startX = feature.x + w - towerW / 2;
    const tipX = feature.x + 0.35;
    const body = casual();
    const diver = new THREE.Group();
    diver.rotation.y = Math.PI;
    diver.scale.setScalar(DIVER_SCALE);
    const pitch = new THREE.Group();
    pitch.position.y = 0.75;
    body.figure.position.y = -0.75;
    pitch.add(body.figure);
    diver.add(pitch);
    shadowed(diver);
    scene.add(diver);
    const splash = makeSplash();
    const offset = random() * DIVE_CYCLE;
    // Jump up at 3 m/s and fall to the water
    const v0 = 3;
    const drop = top - waterY;
    const flight = (v0 + Math.sqrt(v0 * v0 + 19.6 * drop)) / 9.8;
    let entryX = tipX - 1.4;
    walkers.push({
      slot: -1,
      object: diver,
      update: (elapsed) => {
        const t = (elapsed + offset) % DIVE_CYCLE;
        const [legL, legR] = body.legs;
        const [armL, armR] = body.arms;
        diver.visible = true;
        pitch.rotation.z = 0;
        if (t < 2.5) {
          // Walk out along the board
          const swing = Math.sin(t * 8);
          diver.position.set(startX + (tipX - startX) * (t / 2.5), top + Math.abs(swing) * 0.03, z);
          legL?.rotation.set(0, 0, swing * 0.5);
          legR?.rotation.set(0, 0, -swing * 0.5);
          armL?.rotation.set(0.12, 0, -swing * 0.4);
          armR?.rotation.set(-0.12, 0, swing * 0.4);
          splash(0, 0, null);
        } else if (t < 3.1) {
          // Arms up, ready
          const k = (t - 2.5) / 0.6;
          diver.position.set(tipX, top, z);
          legL?.rotation.set(0, 0, 0);
          legR?.rotation.set(0, 0, 0);
          armL?.rotation.set(0.12, 0, Math.PI * k);
          armR?.rotation.set(-0.12, 0, Math.PI * k);
        } else if (t < 3.1 + flight) {
          // In the air: up, over and head first into the water
          const f = t - 3.1;
          const k = f / flight;
          entryX = tipX - 1.4;
          diver.position.set(tipX - 1.4 * k, top + v0 * f - 4.9 * f * f, z);
          pitch.rotation.z = -Math.PI * 0.95 * Math.min(1, k * 1.15);
          armL?.rotation.set(0, 0, Math.PI);
          armR?.rotation.set(0, 0, Math.PI);
        } else {
          diver.visible = false;
          const p = (t - 3.1 - flight) / 1.3;
          splash(entryX, z, p < 1 ? p : null);
        }
      },
    });
  }

  // ---- Someone going down the slide ---------------------------------------
  for (const feature of layout.features ?? []) {
    if (feature.kind !== 'slide') {
      continue;
    }
    const w = feature.w ?? 1;
    const h = feature.h ?? 3;
    const x = feature.x + w / 2;
    const body = makePerson(pick(OUTFIT_COLORS, random), pick(OUTFIT_COLORS, random), true);
    // Legs straight out along the chute
    for (const leg of body.legs) {
      leg.rotation.z = Math.PI / 2;
    }
    const slider = seat(body, -Math.PI / 2, FIGURE_SCALE * 0.55);
    const splash = makeSplash();
    const offset = random() * 5;
    const topZ = feature.y + 0.45;
    walkers.push({
      slot: 0,
      object: slider,
      update: (elapsed) => {
        const t = (elapsed + offset) % 5;
        const [armL, armR] = body.arms;
        if (t < 2.2) {
          // Sit at the top, then whoosh down faster and faster
          const s = t < 0.8 ? 0 : ((t - 0.8) / 1.4) ** 2;
          slider.visible = true;
          slider.position.set(x, 1.62 - s * 1.4, topZ + s * h);
          slider.rotation.x = s > 0 ? Math.atan2(1.4, h) : 0;
          armL?.rotation.set(0.6, 0, Math.PI * 0.85);
          armR?.rotation.set(-0.6, 0, Math.PI * 0.85);
          splash(0, 0, null);
        } else {
          slider.visible = false;
          const p = (t - 2.2) / 1.3;
          splash(x, feature.y + h + 1, p < 1 ? p : null);
        }
      },
    });
  }

  // ---- Bathers relaxing in whirlpools, arms along the edge ----------------
  for (const feature of layout.features ?? []) {
    if (feature.kind !== 'whirlpool' || feature.r === undefined) {
      continue;
    }
    const r = feature.r;
    for (let i = 0; i < MAX_PER_LANE; i += 1) {
      const angle = (i / MAX_PER_LANE) * Math.PI * 2 + random();
      const body = casual();
      const [armL, armR] = body.arms;
      armL?.rotation.set(1.2, 0, -0.3);
      armR?.rotation.set(-1.2, 0, -0.3);
      const scale = FIGURE_SCALE * 0.65;
      const bather = seat(body, Math.PI - angle, scale);
      const bob = random() * Math.PI * 2;
      walkers.push({
        slot: i,
        object: bather,
        update: (elapsed) => {
          bather.position.set(
            feature.x + Math.cos(angle) * (r - 0.55),
            waterY - 0.25 * scale + Math.sin(elapsed * 1.5 + bob) * 0.03,
            feature.y + Math.sin(angle) * (r - 0.55),
          );
          body.head.rotation.y = Math.sin(elapsed * 0.3 + bob) * 0.5;
        },
      });
    }
  }

  // ---- A brave dipper in each cold pool, hugging themselves ---------------
  for (const feature of layout.features ?? []) {
    if (feature.kind !== 'coldPool') {
      continue;
    }
    const rect = getFeatureRect(feature);
    const body = casual();
    const [armL, armR] = body.arms;
    armL?.rotation.set(-0.5, 0, 1.4);
    armR?.rotation.set(0.5, 0, 1.4);
    const scale = FIGURE_SCALE * 0.7;
    body.figure.scale.setScalar(scale);
    shadowed(body.figure);
    scene.add(body.figure);
    walkers.push({
      slot: 1,
      object: body.figure,
      update: (elapsed) => {
        body.figure.position.set(rect.x + rect.w / 2, waterY - 0.95 * scale, rect.y + rect.h / 2);
        // Shivering
        body.figure.rotation.y = Math.PI / 2 + Math.sin(elapsed * 40) * 0.03;
      },
    });
  }

  // ---- Kids splashing about in the kids' pools ----------------------------
  for (const feature of layout.features ?? []) {
    if (feature.kind !== 'kidsPool') {
      continue;
    }
    const rect = getFeatureRect(feature);
    const cx = rect.x + rect.w / 2;
    const cz = rect.y + rect.h / 2;
    const radius = Math.max(1.2, Math.min(rect.w, rect.h) / 2 - 0.8);
    for (let i = 0; i < MAX_PER_LANE; i += 1) {
      const body = makePerson(pick(CAP_COLORS, random), pick(CAP_COLORS, random));
      const scale = FIGURE_SCALE * 0.5;
      body.figure.scale.setScalar(scale);
      shadowed(body.figure);
      scene.add(body.figure);
      const phase = random() * Math.PI * 2;
      const speed = (0.15 + random() * 0.15) * (random() < 0.5 ? 1 : -1);
      const [armL, armR] = body.arms;
      walkers.push({
        slot: i,
        object: body.figure,
        update: (elapsed) => {
          const a = elapsed * speed + phase + (i * Math.PI * 2) / MAX_PER_LANE;
          body.figure.position.set(
            cx + Math.cos(a) * radius,
            waterY - 0.45 * scale + Math.abs(Math.sin(elapsed * 5 + phase)) * 0.08,
            cz + Math.sin(a) * radius * (rect.h / Math.max(rect.w, rect.h)),
          );
          body.figure.rotation.y = -a - (speed > 0 ? Math.PI / 2 : -Math.PI / 2);
          // Slapping the water
          const flap = Math.sin(elapsed * 9 + phase);
          armL?.rotation.set(0.5, 0, Math.PI / 2 + flap * 0.6);
          armR?.rotation.set(-0.5, 0, Math.PI / 2 - flap * 0.6);
        },
      });
    }
  }

  // ---- Gym: runners on treadmills and someone on each weight machine -----
  for (const feature of layout.features ?? []) {
    if (feature.kind !== 'gym') {
      continue;
    }
    for (const [i, station] of gymStations(feature).entries()) {
      if (station.type === 'bench') {
        continue;
      }
      const body = makePerson(pick(OUTFIT_COLORS, random), '#1e293b');
      const person = new THREE.Group();
      person.add(body.figure);
      // Facing -z, towards the console or the machine
      person.rotation.y = Math.PI / 2;
      person.scale.setScalar(FIGURE_SCALE * 0.6);
      shadowed(person);
      scene.add(person);
      const phase = random() * Math.PI * 2;
      const [legL, legR] = body.legs;
      const [armL, armR] = body.arms;
      const running = station.type === 'treadmill';
      person.position.set(station.x, running ? 0.18 : 0.08, station.z + (running ? 0.2 : 1.1));
      walkers.push({
        slot: i % MAX_PER_LANE,
        object: person,
        update: (elapsed) => {
          if (running) {
            const swing = Math.sin(elapsed * 11 + phase);
            person.position.y = 0.18 + Math.abs(swing) * 0.05;
            legL?.rotation.set(0, 0, swing * 0.8);
            legR?.rotation.set(0, 0, -swing * 0.8);
            armL?.rotation.set(0.12, 0, -swing * 0.7 + 0.4);
            armR?.rotation.set(-0.12, 0, swing * 0.7 + 0.4);
          } else {
            // Pulling a bar down from overhead
            const pull = (Math.sin(elapsed * 2.2 + phase) + 1) / 2;
            armL?.rotation.set(0.3, 0, Math.PI * (0.95 - pull * 0.35));
            armR?.rotation.set(-0.3, 0, Math.PI * (0.95 - pull * 0.35));
          }
        },
      });
    }
  }

  // ---- Café customers sipping coffee --------------------------------------
  for (const feature of layout.features ?? []) {
    if (feature.kind !== 'cafe') {
      continue;
    }
    for (const table of cafeTables(feature)) {
      for (const chair of table.chairs) {
        if (random() < 0.4) {
          continue;
        }
        const body = makePerson(pick(OUTFIT_COLORS, random), '#334155', true);
        const guest = seat(body, chair.facing, FIGURE_SCALE * 0.55);
        guest.position.set(chair.x, 0.5, chair.z);
        const phase = random() * Math.PI * 2;
        const [, armR] = body.arms;
        walkers.push({
          slot: Math.floor(random() * MAX_PER_LANE),
          object: guest,
          update: (elapsed) => {
            // Lifts the cup now and then
            const sip = Math.max(0, Math.sin(elapsed * 0.7 + phase)) ** 4;
            armR?.rotation.set(-0.3, 0, 1.2 + sip * 1.2);
            body.head.rotation.y = Math.sin(elapsed * 0.4 + phase) * 0.4;
          },
        });
      }
    }
  }

  // ---- People resting on the benches ---------------------------------------
  for (const benchSeat of seats) {
    if (random() < 0.45) {
      continue;
    }
    const body = makePerson(pick(OUTFIT_COLORS, random), pick(OUTFIT_COLORS, random), true);
    const [armL, armR] = body.arms;
    armL?.rotation.set(0.2, 0, 0.5);
    armR?.rotation.set(-0.2, 0, 0.5);
    const sitter = seat(body, benchSeat.facing, FIGURE_SCALE * 0.75);
    sitter.position.set(benchSeat.x, benchSeat.y, benchSeat.z);
    const phase = random() * Math.PI * 2;
    walkers.push({
      slot: Math.floor(random() * MAX_PER_LANE),
      object: sitter,
      update: (elapsed) => {
        body.head.rotation.y = Math.sin(elapsed * 0.35 + phase) * 0.7;
      },
    });
  }

  // ---- Someone sitting on the edge of the smaller pools, feet in the water -
  for (const pool of layout.pools) {
    if (pool.w >= 20 && pool.cells.length >= 3) {
      continue;
    }
    const body = casual();
    const [legL, legR] = body.legs;
    const [armL, armR] = body.arms;
    armL?.rotation.set(0.2, 0, -0.5);
    armR?.rotation.set(-0.2, 0, -0.5);
    // Facing -z, over the water
    const sitter = seat(body, Math.PI / 2, FIGURE_SCALE * 0.7);
    sitter.position.set(pool.x + pool.w * 0.6, rimHeight, pool.y + pool.h + rimWidth * 0.4);
    const phase = random() * Math.PI * 2;
    walkers.push({
      slot: 1,
      object: sitter,
      update: (elapsed) => {
        // Legs dangle into the water and kick lazily
        const kick = Math.sin(elapsed * 2.5 + phase) * 0.3;
        legL?.rotation.set(0, 0, 0.6 + kick);
        legR?.rotation.set(0, 0, 0.6 - kick);
      },
    });
  }

  return {
    update: (elapsed, states, perLane = 1) => {
      updateSteam(elapsed);
      const open = Object.values(states).some((state) => state.status !== 'closed');
      for (const swimmer of swimmers) {
        swimmer.object.visible =
          swimmer.slot < perLane && states[swimmer.cellId]?.status === 'free';
        if (swimmer.object.visible) {
          swimmer.update(elapsed);
        }
      }
      for (const walker of walkers) {
        walker.object.visible = open && walker.slot < perLane;
        if (walker.object.visible) {
          walker.update(elapsed);
        }
      }
    },
  };
};
