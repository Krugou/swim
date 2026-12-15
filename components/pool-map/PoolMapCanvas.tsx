'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { getLayoutBounds, type HallLayout } from '@/lib/pool-layouts';
import type { CellState } from '@/lib/pool-status';
import { STATUS_COLORS } from '@/components/pool-map/status-colors';

const DECK_COLOR = '#cbd5e1';
const WATER_COLOR = '#0284c7';
const ROPE_COLOR = '#f8fafc';
const BRIDGE_COLOR = '#334155';
const SELECTED_COLOR = '#facc15';
/** Room around the pools, in metres; the top leaves space for pool names. */
const PAD = { top: 3.5, right: 1.5, bottom: 1.5, left: 1.5 };
const CELL_GAP = 0.18;

const vertexShader = /* glsl */ `
  varying vec2 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xy;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

// Flat status colour with a faint moving ripple, so the pools read as water
const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uHover;
  varying vec2 vWorld;
  void main() {
    float ripple = sin(vWorld.x * 1.1 + uTime * 1.3) * sin(vWorld.y * 1.9 - uTime * 0.8);
    vec3 color = uColor * (0.9 + 0.08 * ripple);
    color = mix(color, vec3(1.0), uHover * 0.25);
    gl_FragColor = vec4(color, 1.0);
  }
`;

interface PoolMapCanvasProps {
  layout: HallLayout;
  states: Record<string, CellState>;
  selectedCellId: string | null;
  onSelect: (cellId: string | null) => void;
}

const plane = (x: number, y: number, w: number, h: number, z: number, material: THREE.Material) => {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  // Layout y grows downwards; three.js y grows upwards
  mesh.position.set(x + w / 2, -(y + h / 2), z);
  return mesh;
};

export const PoolMapCanvas = ({ layout, states, selectedCellId, onSelect }: PoolMapCanvasProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const materialsRef = useRef(new Map<string, THREE.ShaderMaterial>());
  const outlineRef = useRef<THREE.LineSegments | null>(null);
  const renderRef = useRef<() => void>(() => {});
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  const view = useMemo(() => {
    const bounds = getLayoutBounds(layout);
    return {
      x: bounds.minX - PAD.left,
      y: bounds.minY - PAD.top,
      w: bounds.width + PAD.left + PAD.right,
      h: bounds.height + PAD.top + PAD.bottom,
    };
  }, [layout]);

  // Build the scene once per layout
  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return undefined;
    }

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'manipulation';
    container.prepend(renderer.domElement);

    const camera = new THREE.OrthographicCamera(
      view.x,
      view.x + view.w,
      -view.y,
      -(view.y + view.h),
      0.1,
      100,
    );
    camera.position.z = 10;

    const scene = new THREE.Scene();
    const disposables: { dispose: () => void }[] = [];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    const deckMaterial = track(new THREE.MeshBasicMaterial({ color: DECK_COLOR }));
    const waterMaterial = track(new THREE.MeshBasicMaterial({ color: WATER_COLOR }));
    const ropeMaterial = track(new THREE.MeshBasicMaterial({ color: ROPE_COLOR }));
    const bridgeMaterial = track(new THREE.MeshBasicMaterial({ color: BRIDGE_COLOR }));

    const cellMeshes: THREE.Mesh[] = [];
    const materials = materialsRef.current;
    materials.clear();
    const uniformsTime = { value: 0 };

    for (const pool of layout.pools) {
      const deck = plane(pool.x - 0.6, pool.y - 0.6, pool.w + 1.2, pool.h + 1.2, 0, deckMaterial);
      const water = plane(pool.x, pool.y, pool.w, pool.h, 0.1, waterMaterial);
      scene.add(deck, water);
      track(deck.geometry);
      track(water.geometry);

      for (const cell of pool.cells) {
        const material = track(
          new THREE.ShaderMaterial({
            vertexShader,
            fragmentShader,
            uniforms: {
              uColor: { value: new THREE.Color(STATUS_COLORS.closed) },
              uTime: uniformsTime,
              uHover: { value: 0 },
            },
          }),
        );
        const mesh = plane(
          cell.x + CELL_GAP,
          cell.y + CELL_GAP,
          cell.w - CELL_GAP * 2,
          cell.h - CELL_GAP * 2,
          0.2,
          material,
        );
        mesh.userData['cellId'] = cell.id;
        track(mesh.geometry);
        materials.set(cell.id, material);
        cellMeshes.push(mesh);
        scene.add(mesh);
      }

      // Lane ropes between rows of cells
      const rowEdges = new Set(
        pool.cells.map((c) => c.y + c.h).filter((edge) => edge < pool.y + pool.h - 0.01),
      );
      for (const edge of rowEdges) {
        const rope = plane(pool.x, edge - 0.06, pool.w, 0.12, 0.3, ropeMaterial);
        track(rope.geometry);
        scene.add(rope);
      }

      for (const divider of pool.dividers ?? []) {
        const bridge = plane(divider.x, pool.y - 0.3, divider.w, pool.h + 0.6, 0.4, bridgeMaterial);
        track(bridge.geometry);
        scene.add(bridge);
      }
    }

    const outline = new THREE.LineSegments(
      track(new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1))),
      track(new THREE.LineBasicMaterial({ color: SELECTED_COLOR })),
    );
    outline.visible = false;
    outline.position.z = 0.5;
    scene.add(outline);
    outlineRef.current = outline;

    const render = () => renderer.render(scene, camera);
    renderRef.current = render;

    const resize = () => {
      renderer.setSize(container.clientWidth, container.clientHeight, false);
      render();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();

    // Gentle ripple animation, skipped for users who prefer reduced motion
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      uniformsTime.value = clock.getElapsedTime();
      render();
      frame = requestAnimationFrame(animate);
    };
    if (!reducedMotion) {
      frame = requestAnimationFrame(animate);
    }

    // Picking
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let hovered: string | null = null;
    const pick = (event: PointerEvent): string | null => {
      const rect = renderer.domElement.getBoundingClientRect();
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
      if (hovered) {
        const previous = materials.get(hovered);
        if (previous?.uniforms['uHover']) {
          previous.uniforms['uHover'].value = 0;
        }
      }
      hovered = cellId;
      const material = cellId ? materials.get(cellId) : undefined;
      if (material?.uniforms['uHover']) {
        material.uniforms['uHover'].value = 1;
      }
      renderer.domElement.style.cursor = cellId ? 'pointer' : 'default';
      render();
    };
    const onPointerMove = (event: PointerEvent) => setHover(pick(event));
    const onPointerLeave = () => setHover(null);
    const onPointerUp = (event: PointerEvent) => onSelectRef.current(pick(event));
    const canvas = renderer.domElement;
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('pointerup', onPointerUp);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('pointerup', onPointerUp);
      disposables.forEach((item) => item.dispose());
      renderer.dispose();
      canvas.remove();
      materials.clear();
      outlineRef.current = null;
      renderRef.current = () => {};
    };
  }, [layout, view]);

  // Recolour cells when the states change
  useEffect(() => {
    for (const [cellId, material] of materialsRef.current) {
      const status = states[cellId]?.status ?? 'closed';
      (material.uniforms['uColor']?.value as THREE.Color | undefined)?.set(STATUS_COLORS[status]);
    }
    renderRef.current();
  }, [states]);

  // Move the selection outline
  useEffect(() => {
    const outline = outlineRef.current;
    if (!outline) {
      return;
    }
    const cell = layout.pools.flatMap((p) => p.cells).find((c) => c.id === selectedCellId);
    outline.visible = Boolean(cell);
    if (cell) {
      outline.scale.set(cell.w, cell.h, 1);
      outline.position.set(cell.x + cell.w / 2, -(cell.y + cell.h / 2), 0.5);
    }
    renderRef.current();
  }, [layout, selectedCellId]);

  const toPercent = (x: number, y: number) => ({
    left: `${((x - view.x) / view.w) * 100}%`,
    top: `${((y - view.y) / view.h) * 100}%`,
  });

  return (
    <div
      ref={containerRef}
      className="relative w-full overflow-hidden rounded-xl bg-muted/40"
      style={{ aspectRatio: `${view.w} / ${view.h}` }}
    >
      {/* Labels as HTML so they stay sharp and readable at any size */}
      <div className="pointer-events-none absolute inset-0 select-none" aria-hidden="true">
        {layout.pools.map((pool) => (
          <span
            key={pool.id}
            className="absolute -translate-y-full whitespace-nowrap pb-0.5 text-[10px] font-semibold text-foreground sm:text-xs"
            style={toPercent(pool.x, pool.y - 0.6)}
          >
            {pool.name}
          </span>
        ))}
        {layout.pools.flatMap((pool) =>
          pool.cells
            .filter((cell) => cell.label)
            .map((cell) => (
              <span
                key={cell.id}
                className="absolute -translate-y-1/2 whitespace-nowrap pl-1 text-[9px] font-bold leading-none text-white drop-shadow sm:text-[11px]"
                style={toPercent(cell.x, cell.y + cell.h / 2)}
              >
                {cell.label}
              </span>
            )),
        )}
      </div>
    </div>
  );
};

export default PoolMapCanvas;
