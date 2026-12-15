'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { AlertCircle, ExternalLink, LayoutGrid, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Skeleton } from '@/components/ui/Skeleton';
import { STATUS_COLORS } from '@/components/pool-map/status-colors';
import { checkIsOpen } from '@/lib/opening-hours';
import { useHallBookings } from '@/lib/hooks/use-hall-bookings';
import { getHallLayout, getLayoutBounds, type HallLayout } from '@/lib/pool-layouts';
import { PoolMapSvg } from '@/components/pool-map/PoolMapSvg';
import { computeCellStates, type CellStatus } from '@/lib/pool-status';
import type { PoolMapView } from '@/components/pool-map/PoolMapCanvas';
import { reservationUrl } from '@/lib/swimming-halls-data';
import { cn } from '@/lib/utils';

// three.js is only loaded when a map is opened
const PoolMapCanvas = dynamic(() => import('@/components/pool-map/PoolMapCanvas'), {
  ssr: false,
  loading: () => <Skeleton className="aspect-[2/1] w-full rounded-xl" />,
});

/** Phones get the flat SVG plan by default: sharper text and lighter than WebGL. */
const NARROW_QUERY = '(max-width: 639px)';

const useIsNarrow = () => {
  const [narrow, setNarrow] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(NARROW_QUERY).matches,
  );
  useEffect(() => {
    const query = window.matchMedia(NARROW_QUERY);
    const update = () => setNarrow(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return narrow;
};

const STEP_MINUTES = 15;
const LAST_HOUR = 23;
const DAY_MINUTES = 24 * 60;

const formatTime = (date: Date) =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

/** Slider stops: now, then every quarter hour until the end of today's schedule. */
const getTimeStops = (now: Date): Date[] => {
  const stops = [now];
  const minuteOfDay = now.getHours() * 60 + now.getMinutes();
  const first = Math.floor(minuteOfDay / STEP_MINUTES + 1) * STEP_MINUTES;
  for (let m = first; m <= LAST_HOUR * 60 && m < DAY_MINUTES; m += STEP_MINUTES) {
    const stop = new Date(now);
    stop.setHours(Math.floor(m / 60), m % 60, 0, 0);
    stops.push(stop);
  }
  return stops;
};

interface PoolMapContentProps {
  layout: HallLayout;
  opening?: string | undefined;
}

const PoolMapContent = ({ layout, opening }: PoolMapContentProps) => {
  const t = useTranslations('poolMap');
  const [now] = useState(() => new Date());
  const [stopIndex, setStopIndex] = useState(0);
  const [selectedCellId, setSelectedCellId] = useState<string | null>(null);
  const narrow = useIsNarrow();
  const [view, setView] = useState<PoolMapView>(() =>
    typeof window !== 'undefined' && window.matchMedia(NARROW_QUERY).matches ? '2d' : '3d',
  );
  const bounds = useMemo(() => getLayoutBounds(layout), [layout]);
  // On a phone, turn wide halls a quarter turn so they fill the screen
  const rotate = narrow && bounds.width > bounds.height;
  const { bookings, isLoading, error } = useHallBookings(layout, now);

  const stops = useMemo(() => getTimeStops(now), [now]);
  const at = stops[stopIndex] ?? now;
  const hallOpen = checkIsOpen(opening, at);
  const states = useMemo(
    () => computeCellStates(layout, bookings, at, hallOpen),
    [layout, bookings, at, hallOpen],
  );

  const allCells = layout.pools.flatMap((pool) =>
    pool.cells.map((cell) => ({ pool, cell, state: states[cell.id] })),
  );
  const selected = allCells.find((c) => c.cell.id === selectedCellId);

  const statusLabel = (status: CellStatus) => t(status);
  const cellName = (poolName: string, label: string) =>
    label ? `${poolName} · ${t('lane', { label })}` : poolName;

  const describeState = (state = states[selectedCellId ?? '']) => {
    if (!state) {
      return '';
    }
    if (state.status === 'closed') {
      return t('closedHint');
    }
    if (state.status === 'reserved') {
      return state.until ? t('reservedUntil', { time: formatTime(state.until) }) : t('reserved');
    }
    return state.until ? t('freeUntil', { time: formatTime(state.until) }) : t('freeRestOfDay');
  };

  if (error) {
    return (
      <p className="flex items-center gap-2 text-sm text-destructive" role="alert">
        <AlertCircle className="h-4 w-4" /> {t('error')}
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {/* Time */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-sm">
          <label htmlFor="pool-map-time" className="font-semibold">
            {t('time')}
          </label>
          <span className="font-mono font-bold tabular-nums" aria-live="polite">
            {stopIndex === 0 ? `${t('now')} · ${formatTime(at)}` : formatTime(at)}
          </span>
        </div>
        <input
          id="pool-map-time"
          type="range"
          min={0}
          max={stops.length - 1}
          step={1}
          value={stopIndex}
          onChange={(event) => setStopIndex(Number(event.target.value))}
          disabled={stops.length < 2}
          className="w-full accent-primary"
          aria-valuetext={formatTime(at)}
        />
      </div>

      {!hallOpen ? (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm font-medium">{t('hallClosed')}</p>
      ) : null}

      {/* View switch */}
      <div className="flex justify-end">
        <div
          className="flex overflow-hidden rounded-lg border border-border bg-slate-900/80 text-xs font-bold text-white"
          role="group"
          aria-label={t('viewMode')}
        >
          {(['3d', '2d'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setView(mode)}
              aria-pressed={view === mode}
              className={cn(
                'px-2.5 py-1 uppercase transition-colors',
                view === mode ? 'bg-primary text-primary-foreground' : 'hover:bg-white/10',
              )}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>

      {/* Map */}
      <div className="relative">
        {view === '2d' ? (
          <PoolMapSvg
            layout={layout}
            states={states}
            selectedCellId={selectedCellId}
            onSelect={setSelectedCellId}
            rotate={rotate}
            textScale={narrow ? 1.6 : 1}
            className={rotate ? 'max-h-[75vh]' : ''}
          />
        ) : (
          <PoolMapCanvas
            layout={layout}
            states={states}
            view="3d"
            selectedCellId={selectedCellId}
            onSelect={setSelectedCellId}
          />
        )}
        {isLoading ? (
          <div className="absolute inset-0 flex items-center justify-center rounded-xl bg-background/60">
            <Loader2 className="h-6 w-6 animate-spin text-primary" aria-label={t('loading')} />
          </div>
        ) : null}
      </div>

      {/* Legend */}
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label={t('legend')}>
        {(['free', 'reserved', 'closed'] as const).map((status) => (
          <li key={status} className="flex items-center gap-1.5">
            <span
              className="inline-block h-3 w-3 rounded-sm"
              style={{ backgroundColor: STATUS_COLORS[status] }}
              aria-hidden="true"
            />
            {statusLabel(status)}
          </li>
        ))}
        <li className="text-muted-foreground">{t('approximate')}</li>
      </ul>

      {/* Selected cell */}
      <div
        className="min-h-[4.5rem] rounded-xl border border-border p-3 text-sm"
        aria-live="polite"
      >
        {selected?.state ? (
          <div className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold">{cellName(selected.pool.name, selected.cell.label)}</span>
              <span
                className="rounded-md px-2 py-0.5 text-xs font-bold uppercase text-white"
                style={{ backgroundColor: STATUS_COLORS[selected.state.status] }}
              >
                {statusLabel(selected.state.status)}
              </span>
            </div>
            <p>{describeState(selected.state)}</p>
            {selected.state.booking ? (
              <p className="text-muted-foreground">
                {t('bookedBy', {
                  organization: selected.state.booking.organization,
                  start: formatTime(selected.state.booking.start),
                  end: formatTime(selected.state.booking.end),
                })}
              </p>
            ) : null}
            <a
              href={`${reservationUrl}${selected.cell.resourceId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-primary underline-offset-2 hover:underline"
            >
              {t('openCalendar')} <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        ) : (
          <p className="text-muted-foreground">{t('selectHint')}</p>
        )}
      </div>

      {/* Text alternative to the map */}
      <details className="text-sm">
        <summary className="cursor-pointer font-semibold">{t('listView')}</summary>
        <div className="mt-2 space-y-3">
          {layout.pools.map((pool) => {
            const free = pool.cells.filter((c) => states[c.id]?.status === 'free').length;
            return (
              <div key={pool.id}>
                <p className="font-semibold">
                  {pool.name}{' '}
                  <span className="font-normal text-muted-foreground">
                    {t('freeCount', { free, total: pool.cells.length })}
                  </span>
                </p>
                <ul className="mt-1 flex flex-wrap gap-1.5">
                  {pool.cells.map((cell) => {
                    const state = states[cell.id];
                    const status = state?.status ?? 'closed';
                    return (
                      <li key={cell.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedCellId(cell.id)}
                          aria-pressed={selectedCellId === cell.id}
                          className={cn(
                            'rounded-md border px-2 py-1 text-xs font-semibold text-white',
                            selectedCellId === cell.id
                              ? 'border-yellow-400 ring-2 ring-yellow-400'
                              : 'border-transparent',
                          )}
                          style={{ backgroundColor: STATUS_COLORS[status] }}
                        >
                          {cell.label || pool.name}
                          <span className="sr-only">
                            {' '}
                            {statusLabel(status)}, {describeState(state)}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </details>
    </div>
  );
};

interface PoolMapButtonProps {
  hallName: string;
  opening?: string | undefined;
  className?: string;
  showLabel?: boolean;
}

/** Opens a dialog with a 2D map of the hall's pools; renders nothing for halls without one. */
export const PoolMapButton = ({ hallName, opening, className, showLabel }: PoolMapButtonProps) => {
  const t = useTranslations('poolMap');
  const [open, setOpen] = useState(false);
  const layout = getHallLayout(hallName);

  if (!layout) {
    return null;
  }

  return (
    <>
      <Button
        variant="secondary"
        size={showLabel ? 'default' : 'icon'}
        onClick={() => setOpen(true)}
        aria-label={t('open', { hall: hallName })}
        title={t('open', { hall: hallName })}
        className={className}
      >
        <LayoutGrid className="h-4 w-4" />
        {showLabel ? <span>{t('button')}</span> : null}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t('title', { hall: hallName })}
        description={t('description')}
        closeLabel={t('close')}
      >
        {open ? <PoolMapContent layout={layout} opening={opening} /> : null}
      </Dialog>
    </>
  );
};
