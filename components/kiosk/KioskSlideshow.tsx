'use client';

import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useLocale, useTranslations } from 'next-intl';
import { Loader2, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { KioskQrCode } from '@/components/kiosk/KioskQrCode';
import { PoolMapCanvas } from '@/components/pool-map/PoolMapCanvas';
import { STATUS_COLORS } from '@/components/pool-map/status-colors';
import { crowdLevel, swimmersPerLane } from '@/lib/crowd';
import { useCrowdSummary } from '@/lib/hooks/use-crowd-summary';
import { useHallsBookings } from '@/lib/hooks/use-hall-bookings';
import { KIOSK_SLIDE_MS, nextSlide, watchActivity } from '@/lib/kiosk';
import { isDark } from '@/lib/daylight';
import { checkIsOpen, getHallDay, type HallDay } from '@/lib/opening-hours';
import { fetchWeatherData, precipitationFrom } from '@/lib/weather-service';
import { hallLayouts, type PoolArea } from '@/lib/pool-layouts';
import { computeCellStates, summarizePool, type CellState } from '@/lib/pool-status';
import { swimmingHallData } from '@/lib/swimming-halls-data';

const CLOCK_MS = 30_000;

const formatTime = (date: Date) =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

const basePath = process.env.NODE_ENV === 'production' ? '/swim' : '';

const hallFor = (hallName: string) =>
  swimmingHallData.find((hall) => hall.swimmingHallName === hallName);

const openingFor = (hallName: string) => hallFor(hallName)?.opening;

const isSameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** "tänään klo 06:00", "huomenna klo 06:00" or "torstaina klo 06:00". */
const useWhen = (now: Date) => {
  const t = useTranslations('kiosk');
  const locale = useLocale();
  return (date: Date) => {
    const time = formatTime(date);
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    if (isSameDay(date, now)) {
      return t('whenToday', { time });
    }
    if (isSameDay(date, tomorrow)) {
      return t('whenTomorrow', { time });
    }
    return t('whenOn', { day: date.toLocaleDateString(locale, { weekday: 'long' }), time });
  };
};

/** Today's opening hours as a bar, or when the hall opens next. */
const HallHours = ({ day, now }: { day: HallDay; now: Date }) => {
  const t = useTranslations('kiosk');
  const locale = useLocale();
  if (day.open) {
    const total = day.closesAt.getTime() - day.opensAt.getTime();
    const done = Math.min(1, Math.max(0, (now.getTime() - day.opensAt.getTime()) / total));
    return (
      <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
        <div className="flex items-baseline justify-between text-sm text-white/70">
          <span>{formatTime(day.opensAt)}</span>
          <span className="text-lg font-semibold text-white">
            {t('closesAt', { time: formatTime(day.closesAt) })}
          </span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/15" aria-hidden="true">
          <div className="h-full rounded-full bg-cyan-300" style={{ width: `${done * 100}%` }} />
        </div>
      </div>
    );
  }
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  let opens: string | null = null;
  if (day.opensAt) {
    const time = formatTime(day.opensAt);
    if (isSameDay(day.opensAt, now)) {
      opens = t('opensAt', { time });
    } else if (isSameDay(day.opensAt, tomorrow)) {
      opens = t('opensTomorrow', { time });
    } else {
      opens = t('opensOn', {
        day: day.opensAt.toLocaleDateString(locale, { weekday: 'long' }),
        time,
      });
    }
  }
  return (
    <div className="rounded-2xl bg-white/10 px-4 py-3">
      <p className="text-lg font-semibold">{t('closedNow')}</p>
      {opens ? <p className="text-sm text-white/70">{opens}</p> : null}
    </div>
  );
};

interface PoolPanelProps {
  pool: PoolArea;
  states: Record<string, CellState>;
  /** While the hall is closed: when it opens and the pool's state at that moment. */
  reopening?: { at: Date; states: Record<string, CellState> } | null;
  now: Date;
}

/** One pool's free/reserved count with a bar of its lanes or parts. */
const PoolPanel = ({ pool, states, reopening, now }: PoolPanelProps) => {
  const t = useTranslations('kiosk');
  const tMap = useTranslations('poolMap');
  const when = useWhen(now);
  const summary = summarizePool(pool, states);
  const closed = summary.closed === summary.total;

  let detail = t('freeRestOfDay');
  if (closed) {
    detail = tMap('closed');
    // Closed for the night: say when the pool is next free after opening
    const atOpening = reopening ? summarizePool(pool, reopening.states) : null;
    if (reopening && atOpening && atOpening.closed < atOpening.total) {
      if (atOpening.free > 0) {
        detail = t('freeAtOpening', {
          when: when(reopening.at),
          free: atOpening.free,
          total: atOpening.total,
        });
      } else if (atOpening.nextFreeAt) {
        detail = t('nextFreeOn', { when: when(atOpening.nextFreeAt) });
      }
    }
  } else if (summary.free === 0 && summary.nextFreeAt) {
    detail = t('nextFree', { time: formatTime(summary.nextFreeAt) });
  } else if (summary.nextBookedAt) {
    detail = t('nextBooked', { time: formatTime(summary.nextBookedAt) });
  } else if (summary.free === 0) {
    detail = tMap('reserved');
  }

  return (
    <li className="rounded-2xl border border-white/10 bg-white/5 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-lg font-semibold text-white/90">{pool.name}</h3>
        <p className="text-2xl font-bold tabular-nums text-white">
          {closed ? '–' : t('freeOf', { free: summary.free, total: summary.total })}
        </p>
      </div>
      <div className="mt-3 flex h-3 gap-1" aria-hidden="true">
        {pool.cells.map((cell) => (
          <span
            key={cell.id}
            className="flex-1 rounded-full transition-colors duration-700"
            style={{ backgroundColor: STATUS_COLORS[states[cell.id]?.status ?? 'closed'] }}
          />
        ))}
      </div>
      <p className="mt-2 text-sm text-white/70">{detail}</p>
    </li>
  );
};

interface KioskSlideshowProps {
  onExit: () => void;
}

/** Full-screen slideshow of every hall's 3D pool map. Any input closes it. */
export const KioskSlideshow = ({ onExit }: KioskSlideshowProps) => {
  const t = useTranslations('kiosk');
  const tMap = useTranslations('poolMap');
  const locale = useLocale();
  const [now, setNow] = useState(() => new Date());
  const [index, setIndex] = useState(0);
  // While a hall is closed, also load the bookings for the day it next opens
  const nextOpenings = useMemo(
    () =>
      hallLayouts.map((layout) => {
        const day = getHallDay(openingFor(layout.hallName), now);
        return day.open ? null : day.opensAt;
      }),
    [now],
  );
  const halls = useHallsBookings(hallLayouts, now, nextOpenings);
  const crowd = useCrowdSummary();
  const count = halls.length;
  const current = halls[index % count];
  const hall = current ? hallFor(current.layout.hallName) : undefined;
  const hasOutdoorPool = Boolean(current?.layout.pools.some((pool) => pool.season));
  const weather = useQuery({
    queryKey: ['kiosk-weather', hall?.swimmingHallName],
    queryFn: () => fetchWeatherData(hall?.latitude ?? 0, hall?.longitude ?? 0),
    enabled: Boolean(hall) && hasOutdoorPool,
    staleTime: 30 * 60 * 1000,
  });
  const siteUrl = `${window.location.origin}${basePath}/${locale}/`;

  useEffect(() => {
    const clock = setInterval(() => setNow(new Date()), CLOCK_MS);
    return () => clearInterval(clock);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setIndex((i) => nextSlide(i, count)), KIOSK_SLIDE_MS);
    return () => clearTimeout(timer);
  }, [index, count]);

  useEffect(() => watchActivity(window, onExit), [onExit]);

  // Leaving full screen with the browser's own Esc also ends kiosk mode
  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        onExit();
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, [onExit]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const opening = current ? openingFor(current.layout.hallName) : undefined;
  const hallOpen = current ? checkIsOpen(opening, now) : false;
  const hallDay = opening ? getHallDay(opening, now) : null;
  const states = useMemo(
    () => (current ? computeCellStates(current.layout, current.bookings, now, hallOpen) : {}),
    [current, now, hallOpen],
  );
  const opensAt = hallDay && !hallDay.open ? hallDay.opensAt : null;
  const reopening = useMemo(
    () =>
      current && opensAt
        ? {
            at: opensAt,
            states: computeCellStates(current.layout, current.bookings, opensAt, true),
          }
        : null,
    [current, opensAt],
  );

  if (!current) {
    return null;
  }

  const dateLabel = now.toLocaleDateString(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col bg-[radial-gradient(ellipse_at_top,#0f2a44_0%,#050b14_70%)] text-white"
      role="dialog"
      aria-modal="true"
      aria-label={t('title')}
    >
      {/* Top bar */}
      <header className="flex items-center justify-between px-10 pt-8">
        <AnimatePresence mode="wait">
          <motion.div
            key={current.layout.hallName}
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.5 }}
          >
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-300/80">
              {t('title')}
            </p>
            <h2 className="text-4xl font-bold xl:text-5xl">{current.layout.hallName}</h2>
          </motion.div>
        </AnimatePresence>
        <div className="flex items-start gap-6">
          <div className="text-right">
            <p className="text-5xl font-bold tabular-nums">{formatTime(now)}</p>
            <p className="text-sm text-white/60 first-letter:uppercase">{dateLabel}</p>
          </div>
          <button
            type="button"
            onClick={onExit}
            className="rounded-full bg-white/10 p-2 hover:bg-white/20"
            aria-label={t('exit')}
            title={t('exit')}
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Map and pool summaries */}
      <AnimatePresence mode="wait">
        <motion.main
          key={current.layout.hallName}
          className="grid min-h-0 flex-1 grid-cols-[1fr_22rem] gap-8 px-10 py-6"
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 1.02 }}
          transition={{ duration: 0.6 }}
        >
          <div
            className={`relative min-h-0 transition-opacity duration-700 ${hallOpen ? '' : 'opacity-45'}`}
          >
            <PoolMapCanvas
              layout={current.layout}
              states={states}
              view="3d"
              autoRotate
              fill
              largeLabels
              people
              night={isDark(now) || !hallOpen}
              weather={hasOutdoorPool ? precipitationFrom(weather.data?.symbolCode) : null}
              swimmersPerLane={swimmersPerLane(
                crowdLevel(crowd.data, current.layout.hallName, now),
              )}
              className="bg-transparent"
            />
            {current.isLoading ? (
              <div className="absolute inset-0 flex items-center justify-center">
                <Loader2
                  className="h-10 w-10 animate-spin text-cyan-300"
                  aria-label={tMap('loading')}
                />
              </div>
            ) : null}
          </div>
          <aside className="flex min-h-0 flex-col gap-4 overflow-hidden">
            {hallDay ? (
              <HallHours day={hallDay} now={now} />
            ) : !hallOpen ? (
              <p className="rounded-2xl bg-white/10 px-4 py-3 text-lg font-semibold">
                {tMap('hallClosed')}
              </p>
            ) : null}
            {current.error ? (
              <p className="rounded-2xl bg-red-500/20 px-4 py-3">{tMap('error')}</p>
            ) : null}
            <ul className="flex min-h-0 flex-col gap-4 overflow-hidden">
              {current.layout.pools.map((pool) => (
                <PoolPanel
                  key={pool.id}
                  pool={pool}
                  states={states}
                  reopening={reopening}
                  now={now}
                />
              ))}
            </ul>
          </aside>
        </motion.main>
      </AnimatePresence>

      {/* Legend, progress and exit hint */}
      <footer className="flex items-center justify-between gap-6 px-10 pb-6 text-sm text-white/70">
        <ul className="flex gap-5" aria-label={tMap('legend')}>
          {(['free', 'reserved', 'closed'] as const).map((status) => (
            <li key={status} className="flex items-center gap-2">
              <span
                className="h-3 w-3 rounded-sm"
                style={{ backgroundColor: STATUS_COLORS[status] }}
                aria-hidden="true"
              />
              {tMap(status)}
            </li>
          ))}
        </ul>
        <div
          className="flex items-center gap-2"
          aria-label={t('slide', { current: index + 1, total: count })}
        >
          {halls.map((hall, i) => (
            <span
              key={hall.layout.hallName}
              className="relative h-1.5 w-12 overflow-hidden rounded-full bg-white/15"
            >
              {i === index ? (
                <motion.span
                  key={`${hall.layout.hallName}-${index}`}
                  className="absolute inset-y-0 left-0 bg-cyan-300"
                  initial={{ width: '0%' }}
                  animate={{ width: '100%' }}
                  transition={{ duration: KIOSK_SLIDE_MS / 1000, ease: 'linear' }}
                />
              ) : i < index ? (
                <span className="absolute inset-0 bg-cyan-300/60" />
              ) : null}
            </span>
          ))}
        </div>
        <div className="flex items-center gap-6">
          <p>{t('exitHint')}</p>
          <KioskQrCode url={siteUrl} label={t('scan')} />
        </div>
      </footer>
    </div>
  );
};

export default KioskSlideshow;
