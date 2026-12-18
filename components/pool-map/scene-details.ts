import * as THREE from 'three';
import type { PoolArea } from '@/lib/pool-layouts';

/**
 * Small static details that make the pools read as real pools: lane lines on
 * the bottom, floats on the lane ropes, starting blocks, backstroke flags,
 * ladders and the gutter grating along the rims.
 */

const LANE_LINE_COLOR = '#0a4a7a';
const FLOAT_END_COLOR = '#dc2626';
const FLOAT_COLORS = ['#1d4ed8', '#f8fafc'];
const BLOCK_COLOR = '#f8fafc';
const BLOCK_TOP_COLOR = '#0f766e';
const FLAG_COLORS = ['#dc2626', '#f8fafc', '#1d4ed8'];
const METAL_COLOR = '#cbd5e1';
const GRATE_COLOR = '#94a3b8';

/** Lane ropes turn red this close to each end (as in competition pools). */
const ROPE_END_ZONE = 5;
const FLOAT_SPACING = 0.5;
/** Backstroke flags hang this far from each end wall. */
const FLAG_DISTANCE = 5;
const FLAG_HEIGHT = 1.8;

type Track = <T extends { dispose: () => void }>(item: T) => T;

export interface PoolDetailsOptions {
  scene: THREE.Scene;
  track: Track;
  castShadow: boolean;
  waterY: number;
  rimWidth: number;
  rimHeight: number;
}

interface Row {
  y: number;
  h: number;
}

/** Rows of cells (lanes or pool parts), top to bottom. */
const rowsOf = (pool: PoolArea): Row[] => {
  const rows = new Map<string, Row>();
  for (const cell of pool.cells) {
    rows.set(`${cell.y}:${cell.h}`, { y: cell.y, h: cell.h });
  }
  return [...rows.values()].sort((a, b) => a.y - b.y);
};

const hasLanes = (pool: PoolArea, rows: Row[]) =>
  pool.w >= 20 && rows.length >= 3 && rows.every((row) => row.h >= 2 && row.h <= 3);

/** A pool split into proper swimming lanes (blocks, flags and a pace clock). */
export const isLanePool = (pool: PoolArea) => hasLanes(pool, rowsOf(pool));

export const createPoolDetails = (options: PoolDetailsOptions) => {
  const { scene, track, castShadow, waterY, rimWidth, rimHeight } = options;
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
  const metal = material(METAL_COLOR, { metalness: 0.8, roughness: 0.25 });
  const add = (mesh: THREE.Mesh, shadow = castShadow) => {
    mesh.castShadow = shadow;
    scene.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number, mat: THREE.Material) =>
    new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), mat);

  // Shared geometries
  const floatGeometry = track(new THREE.SphereGeometry(0.11, 8, 6));
  floatGeometry.scale(1.9, 1, 1);
  const pennantGeometry = track(new THREE.BufferGeometry());
  pennantGeometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, 0, -0.16, 0, 0, 0.16, 0, -0.35, 0], 3),
  );
  pennantGeometry.computeVertexNormals();
  const pennantMaterial = track(
    new THREE.MeshStandardMaterial({ color: '#ffffff', side: THREE.DoubleSide, roughness: 0.8 }),
  );
  const postGeometry = track(new THREE.CylinderGeometry(0.05, 0.05, FLAG_HEIGHT, 8));
  const tmp = new THREE.Object3D();
  // Pennants tilt as if in a draught, so they show from above
  const tilted = new THREE.Object3D();
  tilted.rotation.z = 0.8;
  const color = new THREE.Color();

  /** Floats along one lane rope: red near the ends, blue and white between. */
  const addRope = (pool: PoolArea, z: number) => {
    const count = Math.max(1, Math.floor(pool.w / FLOAT_SPACING));
    const floats = new THREE.InstancedMesh(floatGeometry, material('#ffffff'), count);
    for (let i = 0; i < count; i += 1) {
      const along = (i + 0.5) * (pool.w / count);
      tmp.position.set(pool.x + along, waterY + 0.07, z);
      tmp.updateMatrix();
      floats.setMatrixAt(i, tmp.matrix);
      const nearEnd = along < ROPE_END_ZONE || along > pool.w - ROPE_END_ZONE;
      color.set(nearEnd ? FLOAT_END_COLOR : (FLOAT_COLORS[i % 2] ?? '#ffffff'));
      floats.setColorAt(i, color);
    }
    floats.instanceMatrix.needsUpdate = true;
    scene.add(floats);
    track({ dispose: () => floats.dispose() });
  };

  /** Dark line on the bottom of each lane, with a T at both ends. */
  const addLaneLines = (pool: PoolArea, rows: Row[]) => {
    const lineMaterial = material(LANE_LINE_COLOR, { roughness: 1 });
    for (const row of rows) {
      const cz = row.y + row.h / 2;
      const length = pool.w - 4;
      const line = box(length, 0.01, 0.25, lineMaterial);
      line.position.set(pool.x + pool.w / 2, waterY + 0.006, cz);
      scene.add(line);
      for (const end of [pool.x + 2, pool.x + pool.w - 2]) {
        const tee = box(0.25, 0.01, 1, lineMaterial);
        tee.position.set(end, waterY + 0.006, cz);
        scene.add(tee);
      }
    }
  };

  /** Starting blocks on the deck at the left end of every lane. */
  const addBlocks = (pool: PoolArea, rows: Row[]) => {
    for (const row of rows) {
      const cz = row.y + row.h / 2;
      const base = box(0.6, 0.7, 0.55, material(BLOCK_COLOR));
      base.position.set(pool.x - rimWidth / 2, 0.35, cz);
      base.receiveShadow = true;
      add(base);
      // Sloping top plate, lower towards the water
      const top = box(0.7, 0.08, 0.6, material(BLOCK_TOP_COLOR));
      top.position.set(pool.x - rimWidth / 2 + 0.05, 0.74, cz);
      top.rotation.z = -0.14;
      add(top);
      // Backstroke grip bar
      const grip = box(0.06, 0.06, 0.5, metal);
      grip.position.set(pool.x - rimWidth / 2 + 0.36, 0.6, cz);
      add(grip, false);
    }
  };

  /** Posts on both long rims with a line of pennants across the pool. */
  const addFlags = (pool: PoolArea) => {
    const span = pool.h + rimWidth * 2;
    const pennants = Math.floor(span / 0.45);
    for (const x of [pool.x + FLAG_DISTANCE, pool.x + pool.w - FLAG_DISTANCE]) {
      for (const z of [pool.y - rimWidth / 2, pool.y + pool.h + rimWidth / 2]) {
        const post = new THREE.Mesh(postGeometry, metal);
        post.position.set(x, rimHeight + FLAG_HEIGHT / 2, z);
        add(post);
      }
      const line = box(0.02, 0.02, span, material('#e2e8f0'));
      line.position.set(x, rimHeight + FLAG_HEIGHT - 0.05, pool.y + pool.h / 2);
      scene.add(line);
      const flags = new THREE.InstancedMesh(pennantGeometry, pennantMaterial, pennants);
      for (let i = 0; i < pennants; i += 1) {
        tilted.position.set(
          x,
          rimHeight + FLAG_HEIGHT - 0.05,
          pool.y - rimWidth / 2 + (i + 0.5) * (span / pennants),
        );
        tilted.updateMatrix();
        flags.setMatrixAt(i, tilted.matrix);
        flags.setColorAt(i, color.set(FLAG_COLORS[i % FLAG_COLORS.length] ?? '#ffffff'));
      }
      flags.instanceMatrix.needsUpdate = true;
      flags.castShadow = castShadow;
      scene.add(flags);
      track({ dispose: () => flags.dispose() });
    }
  };

  /** Two curved steel handrails reaching over the rim into the water. */
  const addLadder = (x: number, rimZ: number, side: 1 | -1) => {
    // side: 1 = the deck is towards +z (bottom rim), -1 = towards -z (top rim)
    for (const dx of [-0.3, 0.3]) {
      const points = [
        new THREE.Vector3(0, 0, 0.35),
        new THREE.Vector3(0, 0.8, 0.3),
        new THREE.Vector3(0, 1.05, 0),
        new THREE.Vector3(0, 0.8, -0.35),
        new THREE.Vector3(0, 0.1, -0.5),
      ].map((p) => new THREE.Vector3(x + dx, rimHeight + p.y - 0.4, rimZ + p.z * side));
      const tube = new THREE.Mesh(
        track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 16, 0.045, 6)),
        metal,
      );
      add(tube);
    }
  };

  /** Steel grating along the inner edge of each rim. */
  const addGrates = (pool: PoolArea) => {
    const grate = material(GRATE_COLOR, { metalness: 0.5, roughness: 0.5 });
    const strips: [number, number, number, number][] = [
      [pool.x + pool.w / 2, pool.y - 0.1, pool.w, 0.16],
      [pool.x + pool.w / 2, pool.y + pool.h + 0.1, pool.w, 0.16],
      [pool.x - 0.1, pool.y + pool.h / 2, 0.16, pool.h],
      [pool.x + pool.w + 0.1, pool.y + pool.h / 2, 0.16, pool.h],
    ];
    for (const [x, z, w, d] of strips) {
      const strip = box(w, 0.02, d, grate);
      strip.position.set(x, rimHeight + 0.005, z);
      scene.add(strip);
    }
  };

  return {
    /** Adds every detail to one bookable pool (ropes included). */
    addPool: (pool: PoolArea) => {
      const rows = rowsOf(pool);
      const ropeEdges = new Set(
        pool.cells.map((c) => c.y + c.h).filter((edge) => edge < pool.y + pool.h - 0.01),
      );
      for (const edge of ropeEdges) {
        addRope(pool, edge);
      }
      addGrates(pool);
      if (pool.w >= 8) {
        addLadder(pool.x + pool.w - 1.4, pool.y - rimWidth / 2, -1);
        addLadder(pool.x + 1.4, pool.y + pool.h + rimWidth / 2, 1);
      }
      if (hasLanes(pool, rows)) {
        addLaneLines(pool, rows);
        addBlocks(pool, rows);
        addFlags(pool);
      }
    },
  };
};
