import { Button } from '@/components/ui/Button';

import { motion, AnimatePresence } from 'framer-motion';
import { useTranslations } from 'next-intl';
import { Loader2, AlertCircle } from 'lucide-react';
import {
  useReservationData,
  type AnalyzedReservationData,
  type HourSlot,
} from '@/lib/hooks/use-reservation-data';
import { type RelatedLink, reservationUrl } from '@/lib/swimming-halls-data';
import { buildProxyUrl, helsinkiDateString } from '@/lib/reservation-utils';
import { getFreeStatus, isOutOfSeason } from '@/lib/next-free';
import { NextFreeTime } from '@/components/NextFreeTime';

const FREE_COLOR = '#4ade80';
const RESERVED_COLOR = '#dc2626';

/** Green hour with the booked parts painted red, left to right like a timeline. */
const partialBackground = (slot: HourSlot): string => {
  const stops: string[] = [];
  let cursor = 0;
  for (const [from, to] of slot.reservedParts) {
    const a = Math.round(from * 100);
    const b = Math.round(to * 100);
    stops.push(`${FREE_COLOR} ${cursor}% ${a}%`, `${RESERVED_COLOR} ${a}% ${b}%`);
    cursor = b;
  }
  stops.push(`${FREE_COLOR} ${cursor}% 100%`);
  return `linear-gradient(to right, ${stops.join(', ')})`;
};

const pad = (n: number) => String(n).padStart(2, '0');

interface ResourceLinkProps {
  link: RelatedLink;
  isOpen?: boolean | undefined;
  /** The hall's opening hours, to find the next free time while it is closed. */
  opening?: string | undefined;
}

export const ResourceLink = ({ link, isOpen, opening }: ResourceLinkProps) => {
  const { data: status, isLoading, error, dataUpdatedAt, refetch } = useReservationData(link.url);
  const t = useTranslations('status');
  const tReservation = useTranslations('reservation');
  const tTime = useTranslations('timeIndicators');
  const tErrors = useTranslations('errors');

  const proxyUrl = buildProxyUrl(link.url, helsinkiDateString());
  const free = status ? getFreeStatus(status.reservations, opening) : null;
  const offSeason = isOutOfSeason(link.url);
  const closed = isOpen === false || offSeason || free?.kind === 'closed';

  const getStatusBadge = (status?: AnalyzedReservationData) => {
    if (!status || isLoading) {
      return null;
    }
    if (closed) {
      return null; // "Closed" is already shown in place of the hour slots
    }
    if (status.hasFreeReservation) {
      return (
        <span className="inline-block px-2 py-1 text-xs font-bold uppercase border border-border bg-green-700 text-white shadow-md rounded-md">
          {t('freeReservation')}
        </span>
      );
    }
    if (status.hasReservationInNext1Hour) {
      return (
        <span className="inline-block px-2 py-1 text-xs font-bold uppercase border border-border bg-red-600 text-white shadow-md rounded-md">
          {t('reserved')}
        </span>
      );
    }
    return (
      <span className="inline-block px-2 py-1 text-xs font-bold uppercase border border-border bg-green-700 text-white shadow-md rounded-md">
        {t('available')}
      </span>
    );
  };

  const lastUpdated = dataUpdatedAt ? new Date(dataUpdatedAt) : null;
  const minutesAgo = lastUpdated
    ? Math.floor((Date.now() - lastUpdated.getTime()) / (60 * 1000))
    : null;

  return (
    <motion.li initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col gap-2">
      <div className="flex flex-col gap-1 w-full relative">
        <div className="flex items-center justify-between gap-4">
          <span className="font-bold text-sm sm:text-base leading-tight">
            {link.relatedLinkName}
          </span>
          <Button
            asChild
            size="sm"
            aria-label={`${tReservation('bookNow')} - ${link.relatedLinkName}`}
          >
            <a href={reservationUrl + link.url} target="_blank" rel="noopener noreferrer">
              {tReservation('bookNow')}
            </a>
          </Button>
        </div>
        <AnimatePresence mode="wait">
          {isLoading ? (
            <motion.div
              key="loading"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="inline-flex items-center justify-center w-12 sm:w-14 h-10 bg-muted rounded animate-shimmer"
            >
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span className="sr-only">{t('loading')}</span>
            </motion.div>
          ) : error ? (
            <div className="w-full">
              <Button
                onClick={() => refetch()}
                variant="destructive"
                aria-label={tErrors('loadingData')}
              >
                <AlertCircle className="h-4 w-4 mr-2" aria-hidden="true" />
                <span className="text-sm">{tErrors('retry')}</span>
              </Button>
            </div>
          ) : status && !status.hasFreeReservation ? (
            <motion.a
              key="status"
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              href={proxyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-start w-full h-auto py-2 px-1 gap-2 overflow-x-auto no-scrollbar"
            >
              <span className="sr-only">
                {tReservation('viewReservations')} - {link.relatedLinkName}
              </span>
              {closed ? (
                <div className="flex items-center justify-center w-full py-1">
                  <span className="font-bold text-muted-foreground text-sm uppercase tracking-wider">
                    {t('closed')}
                  </span>
                </div>
              ) : (
                status?.hourSlots.map((slot, index) => {
                  const range = `${pad(slot.hour)}:00–${pad((slot.hour + 1) % 24)}:00`;
                  const label =
                    slot.status === 'reserved'
                      ? tTime('hourReserved', { range })
                      : slot.status === 'partial'
                        ? tTime('hourPartial', { range })
                        : tTime('hourFree', { range });

                  return (
                    <div
                      key={slot.hour}
                      className={`relative flex flex-col items-center justify-center w-8 h-8 rounded-md border border-border shrink-0 font-bold text-xs shadow-md ${
                        slot.status === 'reserved'
                          ? 'bg-red-600 text-white border-dashed'
                          : 'bg-green-400 text-black'
                      } ${index === 0 ? 'ring-2 ring-primary ring-offset-1 ring-offset-background' : ''}`}
                      style={
                        slot.status === 'partial'
                          ? { background: partialBackground(slot) }
                          : undefined
                      }
                      title={slot.hasFreePractice ? `${label} · ${t('freeReservation')}` : label}
                    >
                      <span
                        className={
                          slot.status === 'partial' ? 'rounded bg-white/80 px-0.5 text-black' : ''
                        }
                      >
                        {slot.hour}
                      </span>
                      {slot.hasFreePractice ? (
                        <span
                          className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border border-background bg-emerald-700"
                          aria-hidden="true"
                        />
                      ) : null}
                    </div>
                  );
                })
              )}
            </motion.a>
          ) : null}
        </AnimatePresence>
      </div>
      <div className="sm:ml-2 flex flex-col gap-1 w-full">
        {getStatusBadge(status)}
        {offSeason ? (
          <span className="text-xs text-muted-foreground">{t('summerOnly')}</span>
        ) : free?.kind === 'closed' ? (
          <NextFreeTime status={free} />
        ) : null}
        {!closed &&
        status?.currentReservationEnd &&
        status?.currentReservationDuration !== undefined ? (
          <span className="text-xs text-muted-foreground">
            {status.isCurrentlyFreePractice ? (
              <>
                🎉 {tTime('freePracticeUntil', { time: status.currentReservationEnd })} (
                {status.currentReservationDuration} {tTime('minutes')})
              </>
            ) : (
              <>
                🔒 {tTime('reservedUntil', { time: status.currentReservationEnd })} (
                {status.currentReservationDuration} {tTime('minutes')})
              </>
            )}
          </span>
        ) : null}
        {free?.kind === 'open' &&
        free.freeMinutes !== null &&
        !status?.hasReservationInNext1Hour &&
        !status?.currentReservationEnd ? (
          <div className="mt-1 flex items-center gap-2 px-3 py-2 bg-emerald-100 dark:bg-emerald-900 border border-border rounded-md shadow-md">
            <span className="text-lg animate-pulse">⏱️</span>
            <div className="flex flex-col leading-none">
              <span className="text-[10px] uppercase font-bold text-black dark:text-white tracking-wider">
                {tTime('freeFor')}
              </span>
              <span className="text-base font-bold text-emerald-800 dark:text-emerald-100 font-mono">
                {free.freeMinutes} {tTime('minutes')}
              </span>
            </div>
          </div>
        ) : null}
        {minutesAgo !== null ? (
          <span className="text-xs text-muted-foreground flex items-center gap-1">
            🕐 {tTime('updated')}{' '}
            {minutesAgo === 0 ? tTime('justNow') : `${minutesAgo}m ${tTime('ago')}`}
          </span>
        ) : null}
        {status?.upcomingReservations && status.upcomingReservations.length > 0 ? (
          <details className="text-xs text-muted-foreground mt-1">
            <summary className="cursor-pointer hover:text-foreground transition-colors">
              📋 {tTime('upcomingReservations')} ({status.upcomingReservations.length})
            </summary>
            <div className="mt-2 space-y-2 pl-2 border-l-2 border-muted">
              {status.upcomingReservations.map((res, idx) => (
                <div key={idx} className="text-xs">
                  <div className="font-semibold text-foreground">{res.organization}</div>
                  {res.resourceName !== 'Unknown' ? (
                    <div className="text-muted-foreground">{res.resourceName}</div>
                  ) : null}
                </div>
              ))}
            </div>
          </details>
        ) : null}
      </div>
    </motion.li>
  );
};
