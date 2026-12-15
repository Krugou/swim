'use client';

import { useMemo } from 'react';
import { STATUS_COLORS } from '@/components/pool-map/status-colors';
import {
  getLayoutBounds,
  type HallFeature,
  type HallLayout,
  type PoolArea,
  type PoolCell,
} from '@/lib/pool-layouts';
import type { CellState } from '@/lib/pool-status';
import { cn } from '@/lib/utils';

/**
 * The pool map as a flat SVG floor plan: crisp at any size, cheap on phones,
 * and every label is part of the drawing so nothing spills outside the map.
 * Units are layout metres. With `rotate`, a wide hall is turned a quarter turn
 * (back wall on the right) so it fills a phone screen; text stays upright.
 */

/** Margin round the plan; leaves room for the pool names above the pools. */
const PAD = 2.8;
/** Labels may be wider than their shape, but not narrower than this (metres). */
const MIN_LABEL_WIDTH = 11;
const WATER = '#0e7cc2';
const RIM = '#f8fafc';
const DECK = '#d7dee6';
const TEXT_STROKE = '#0f172a';
const OPACITY = { free: 0.6, reserved: 0.95, closed: 0.9 } as const;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface PoolMapSvgProps {
  layout: HallLayout;
  states: Record<string, CellState>;
  selectedCellId?: string | null;
  onSelect?: (cellId: string | null) => void;
  /** Turn the plan a quarter turn (for wide halls on narrow screens). */
  rotate?: boolean;
  /** Bigger pool and feature names, e.g. 1.5 on phones. */
  textScale?: number;
  className?: string;
}

const formatClock = (date: Date) =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

/** Approximate width of a label in metres. */
const textWidth = (text: string, size: number) => text.length * size * 0.58;

/** Font size that fits `text` into `width` metres, at most `max`. */
const fitText = (text: string, width: number, max: number) =>
  Math.max(0.6, Math.min(max, width / Math.max(1, text.length * 0.58)));

interface LabelProps {
  x: number;
  y: number;
  text: string;
  size: number;
  anchor?: 'start' | 'middle';
  color?: string;
}

/** White text with a dark outline so it reads on water, deck and lanes. */
const Label = ({ x, y, text, size, anchor = 'start', color = '#ffffff' }: LabelProps) => (
  <text
    x={x}
    y={y}
    fontSize={size}
    fontWeight={700}
    textAnchor={anchor}
    dominantBaseline="middle"
    fill={color}
    stroke={TEXT_STROKE}
    strokeWidth={size * 0.28}
    paintOrder="stroke"
    strokeLinejoin="round"
    pointerEvents="none"
  >
    {text}
  </text>
);

export const PoolMapSvg = ({
  layout,
  states,
  selectedCellId = null,
  onSelect,
  rotate = false,
  textScale = 1,
  className,
}: PoolMapSvgProps) => {
  const frame = useMemo(() => {
    const bounds = getLayoutBounds(layout);
    return {
      x: bounds.minX - PAD,
      y: bounds.minY - PAD,
      w: bounds.width + PAD * 2,
      h: bounds.height + PAD * 2,
    };
  }, [layout]);

  // Layout metres → SVG coordinates (optionally turned clockwise)
  const toRect = (r: Rect): Rect =>
    rotate
      ? { x: frame.y + frame.h - (r.y + r.h), y: r.x - frame.x, w: r.h, h: r.w }
      : { x: r.x - frame.x, y: r.y - frame.y, w: r.w, h: r.h };
  const toPoint = (x: number, y: number) =>
    rotate ? { x: frame.y + frame.h - y, y: x - frame.x } : { x: x - frame.x, y: y - frame.y };
  const width = rotate ? frame.h : frame.w;
  const height = rotate ? frame.w : frame.h;

  const select = (cellId: string | null) => onSelect?.(cellId);

  const renderCell = (pool: PoolArea, cell: PoolCell) => {
    const state = states[cell.id];
    const status = state?.status ?? 'closed';
    const r = toRect({ x: cell.x + 0.08, y: cell.y + 0.08, w: cell.w - 0.16, h: cell.h - 0.16 });
    const selected = cell.id === selectedCellId;
    const tag = status === 'reserved' && state?.until ? `→ ${formatClock(state.until)}` : null;
    const across = r.w >= r.h;
    const numberSize = Math.min(1.4, Math.min(r.w, r.h) * 0.6);
    return (
      <g key={cell.id}>
        <rect
          x={r.x}
          y={r.y}
          width={r.w}
          height={r.h}
          rx={0.2}
          fill={STATUS_COLORS[status]}
          fillOpacity={OPACITY[status]}
          stroke={selected ? '#facc15' : 'none'}
          strokeWidth={selected ? 0.35 : 0}
          className={onSelect ? 'cursor-pointer' : undefined}
          onClick={(event) => {
            event.stopPropagation();
            select(selected ? null : cell.id);
          }}
        >
          <title>{cell.label ? `${pool.name} · ${cell.label}` : pool.name}</title>
        </rect>
        {cell.label ? (
          across ? (
            <>
              <Label x={r.x + 0.5} y={r.y + r.h / 2} text={cell.label} size={numberSize} />
              {tag ? (
                <Label
                  x={r.x + 0.6 + numberSize * cell.label.length * 0.7}
                  y={r.y + r.h / 2}
                  text={tag}
                  size={numberSize * 0.8}
                  color="#6ee7b7"
                />
              ) : null}
            </>
          ) : (
            <>
              <Label
                x={r.x + r.w / 2}
                y={r.y + numberSize * 0.8}
                text={cell.label}
                size={numberSize}
                anchor="middle"
              />
              {tag ? (
                <Label
                  x={r.x + r.w / 2}
                  y={r.y + numberSize * 2}
                  text={tag.replace('→ ', '')}
                  size={fitText(tag, r.w, numberSize * 0.75)}
                  anchor="middle"
                  color="#6ee7b7"
                />
              ) : null}
            </>
          )
        ) : null}
      </g>
    );
  };

  const renderPool = (pool: PoolArea) => {
    const outer = toRect({ x: pool.x - 0.45, y: pool.y - 0.45, w: pool.w + 0.9, h: pool.h + 0.9 });
    const water = toRect(pool);
    return (
      <g key={pool.id}>
        <rect x={outer.x} y={outer.y} width={outer.w} height={outer.h} rx={0.4} fill={RIM} />
        <rect x={water.x} y={water.y} width={water.w} height={water.h} fill={WATER} />
        {pool.cells.map((cell) => renderCell(pool, cell))}
        {(pool.dividers ?? []).map((divider, i) => {
          const r = toRect({
            x: divider.x,
            y: divider.y ?? pool.y,
            w: divider.w,
            h: divider.h ?? pool.h,
          });
          return <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} fill="#475569" />;
        })}
      </g>
    );
  };

  const renderFeature = (feature: HallFeature) => {
    const rect = {
      x: feature.x,
      y: feature.y,
      w: feature.w ?? 1,
      h: feature.h ?? 1,
    };
    const r = toRect(rect);
    switch (feature.kind) {
      case 'kidsPool':
      case 'whirlpool':
      case 'coldPool':
      case 'swirlPool': {
        const fill =
          feature.kind === 'whirlpool'
            ? '#38bdf8'
            : feature.kind === 'coldPool'
              ? '#67e8f9'
              : WATER;
        if (feature.r === undefined) {
          return (
            <rect
              key={feature.id}
              x={r.x}
              y={r.y}
              width={r.w}
              height={r.h}
              fill={fill}
              stroke={feature.rimColor ?? RIM}
              strokeWidth={0.45}
            />
          );
        }
        const c = toPoint(feature.x, feature.y);
        const channel =
          feature.joinX !== undefined
            ? toRect({
                x: feature.x + feature.r * 0.8,
                y: feature.y - Math.min(2, feature.r) / 2,
                w: feature.joinX - feature.x - feature.r * 0.8 + 0.3,
                h: Math.min(2, feature.r),
              })
            : null;
        return (
          <g key={feature.id}>
            {channel ? (
              <rect
                x={channel.x}
                y={channel.y}
                width={channel.w}
                height={channel.h}
                fill={fill}
                stroke={RIM}
                strokeWidth={0.3}
              />
            ) : null}
            <circle
              cx={c.x}
              cy={c.y}
              r={feature.r}
              fill={fill}
              stroke={feature.rimColor ?? RIM}
              strokeWidth={0.45}
            />
            {feature.kind === 'swirlPool' ? (
              <circle
                cx={c.x}
                cy={c.y}
                r={feature.r * 0.55}
                fill="none"
                stroke="#ffffff"
                strokeWidth={0.15}
                strokeDasharray="1 0.8"
              />
            ) : null}
          </g>
        );
      }
      case 'windows':
        return <rect key={feature.id} x={r.x} y={r.y} width={r.w} height={r.h} fill="#7dd3fc" />;
      case 'slide':
        return (
          <rect key={feature.id} x={r.x} y={r.y} width={r.w} height={r.h} fill="#dc2626" rx={0.2} />
        );
      case 'divingBoard':
        return (
          <rect
            key={feature.id}
            x={r.x}
            y={r.y}
            width={r.w}
            height={r.h}
            fill="#38bdf8"
            stroke="#0f172a"
            strokeWidth={0.1}
          />
        );
      case 'lifeguard': {
        const c = toPoint(feature.x + rect.w / 2, feature.y + rect.h / 2);
        return (
          <g key={feature.id}>
            <rect
              x={r.x}
              y={r.y}
              width={r.w}
              height={r.h}
              fill="#ffffff"
              stroke="#94a3b8"
              strokeWidth={0.1}
            />
            <circle cx={c.x} cy={c.y} r={0.3} fill="#dc2626" />
          </g>
        );
      }
      case 'room': {
        const saunas = Math.max(1, feature.saunas ?? 1) + (feature.steamSaunas ?? 0);
        const cabinW = Math.min(3.2, rect.w * 0.4, (rect.w - 0.8) / saunas - 0.3);
        const cabinD = Math.min(2.6, rect.h * 0.45);
        return (
          <g key={feature.id}>
            <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="#64748b" rx={0.3} />
            {Array.from({ length: saunas }, (_, i) => {
              const cabin = toRect({
                x: feature.x + rect.w - 0.4 - cabinW - i * (cabinW + 0.3),
                y: feature.y + 0.4,
                w: cabinW,
                h: cabinD,
              });
              const steam = i < (feature.steamSaunas ?? 0);
              return (
                <rect
                  key={i}
                  x={cabin.x}
                  y={cabin.y}
                  width={cabin.w}
                  height={cabin.h}
                  fill={steam ? '#e2e8f0' : '#a16207'}
                  rx={0.15}
                />
              );
            })}
          </g>
        );
      }
      case 'gym':
        return (
          <rect key={feature.id} x={r.x} y={r.y} width={r.w} height={r.h} fill="#334155" rx={0.3} />
        );
      case 'entrance':
        return (
          <rect key={feature.id} x={r.x} y={r.y} width={r.w} height={r.h} fill="#0f766e" rx={0.3} />
        );
      case 'cafe':
        return (
          <rect key={feature.id} x={r.x} y={r.y} width={r.w} height={r.h} fill="#b07a4f" rx={0.3} />
        );
      default:
        return null;
    }
  };

  // Names: pools at their top-left corner inside the water, features centred
  const labels = [
    ...layout.pools.map((pool) => {
      const r = toRect(pool);
      const size = fitText(
        pool.name,
        Math.max(r.w - 0.6, MIN_LABEL_WIDTH * 1.5 * textScale),
        1.5 * textScale,
      );
      return {
        key: pool.id,
        x: r.x + 0.3,
        y: r.y - size * 0.75,
        text: pool.name,
        size,
        anchor: 'start' as const,
      };
    }),
    ...(layout.features ?? [])
      .filter((feature) => feature.label)
      .map((feature) => {
        const text = feature.label ?? '';
        if (feature.r !== undefined) {
          const c = toPoint(feature.x, feature.y);
          const size = fitText(
            text,
            Math.max(feature.r * 2.6, MIN_LABEL_WIDTH * 0.7 * textScale),
            1.2 * textScale,
          );
          return {
            key: feature.id,
            x: c.x,
            y: c.y + feature.r + size * 0.8,
            text,
            size,
            anchor: 'middle' as const,
          };
        }
        const r = toRect({ x: feature.x, y: feature.y, w: feature.w ?? 1, h: feature.h ?? 1 });
        const size = fitText(
          text,
          Math.max(r.w - 0.4, MIN_LABEL_WIDTH * textScale),
          1.3 * textScale,
        );
        return {
          key: feature.id,
          x: r.x + r.w / 2,
          y: r.y + r.h - size * 0.9,
          text,
          size,
          anchor: 'middle' as const,
        };
      }),
  ];

  // Features drawn under the pools, except those that sit on top of them
  const onTop = new Set(['divingBoard', 'lifeguard']);
  const features = layout.features ?? [];

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={cn('h-auto w-full rounded-xl', className)}
      role="img"
      aria-label={layout.hallName}
      onClick={() => select(null)}
    >
      <rect width={width} height={height} fill={DECK} />
      {features.filter((f) => !onTop.has(f.kind)).map(renderFeature)}
      {layout.pools.map(renderPool)}
      {features.filter((f) => onTop.has(f.kind)).map(renderFeature)}
      {labels.map((label) => {
        // Keep every label inside the plan
        const w = textWidth(label.text, label.size);
        const x =
          label.anchor === 'middle'
            ? Math.min(Math.max(label.x, w / 2 + 0.3), width - w / 2 - 0.3)
            : Math.min(Math.max(label.x, 0.3), width - w - 0.3);
        const y = Math.min(Math.max(label.y, label.size * 0.7), height - label.size * 0.7);
        return (
          <Label
            key={label.key}
            x={x}
            y={y}
            text={label.text}
            size={label.size}
            anchor={label.anchor}
          />
        );
      })}
    </svg>
  );
};

export default PoolMapSvg;
