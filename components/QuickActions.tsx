'use client';

import { Share2, ExternalLink, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { shareAvailability } from '@/lib/calendar-export';
import { useReservationData } from '@/lib/hooks/use-reservation-data';
import { reservationUrl } from '@/lib/swimming-halls-data';
import { useState } from 'react';
import { getFreeStatus, isOutOfSeason } from '@/lib/next-free';
import { NextFreeTime } from '@/components/NextFreeTime';

interface QuickActionsProps {
  hallName: string;
  linkName: string;
  resourceId: string;
  /** The hall's opening hours; while closed the next free time is shown. */
  opening?: string | undefined;
}

export const QuickActions = ({ hallName, linkName, resourceId, opening }: QuickActionsProps) => {
  const { data: status, isLoading } = useReservationData(resourceId);
  const tQuick = useTranslations('quickActions');
  const tStatus = useTranslations('status');
  const [shareSuccess, setShareSuccess] = useState(false);

  const free = status ? getFreeStatus(status.reservations, opening) : null;
  const offSeason = isOutOfSeason(resourceId);
  const isAvailable =
    status && !offSeason && free?.kind === 'open' && !status.hasReservationInNext1Hour;

  const handleShare = async () => {
    const success = await shareAvailability(hallName, linkName, resourceId, !!isAvailable);
    if (success) {
      setShareSuccess(true);
      setTimeout(() => setShareSuccess(false), 2000);
    }
  };

  const getStatusBadge = () => {
    if (isLoading) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-white bg-blue-500 rounded-full">
          <Loader2 className="h-3 w-3 animate-spin" />
          {tStatus('loading')}
        </span>
      );
    }
    if (offSeason) {
      return (
        <span className="inline-block px-2 py-1 text-xs font-bold uppercase border border-border bg-slate-600 text-white shadow-md rounded-md">
          {tStatus('closed')} · {tStatus('summerOnly')}
        </span>
      );
    }
    if (free?.kind === 'closed') {
      return (
        <>
          <span className="inline-block px-2 py-1 text-xs font-bold uppercase border border-border bg-slate-600 text-white shadow-md rounded-md">
            {tStatus('closed')}
          </span>
          <NextFreeTime status={free} />
        </>
      );
    }
    if (status?.hasFreeReservation) {
      return (
        <div className="mt-1 flex items-center gap-2 px-3 py-2 bg-emerald-100 dark:bg-emerald-900 border border-border rounded-md shadow-md">
          <span className="text-lg animate-pulse">🎉</span>
          <div className="flex flex-col leading-none">
            <span className="text-[10px] uppercase font-bold text-black dark:text-white tracking-wider">
              {tStatus('freeReservation')}
            </span>
            <span className="text-xs font-bold text-emerald-800 dark:text-emerald-100">
              {tStatus('available')}
            </span>
          </div>
        </div>
      );
    }
    if (isAvailable) {
      return (
        <span className="inline-block px-2 py-1 text-xs font-bold uppercase border border-border bg-green-700 text-white shadow-md rounded-md">
          ✓ {tStatus('available')}
        </span>
      );
    }
    return (
      <span className="inline-block px-2 py-1 text-xs font-bold uppercase border border-border bg-red-600 text-white shadow-md rounded-md">
        {tStatus('reserved')}
      </span>
    );
  };

  return (
    <div className="p-3 border border-border rounded-lg bg-card shadow-md hover:translate-y-[-2px] hover:shadow-lg transition-all">
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="flex-1">
          <h4 className="font-semibold text-sm">{linkName}</h4>
          <div className="mt-1">{getStatusBadge()}</div>
        </div>
        <a
          href={`${reservationUrl}${resourceId}`}
          target="_blank"
          rel="noopener noreferrer"
          className="p-2 bg-secondary text-secondary-foreground border border-border rounded-md shadow-md hover:-translate-y-0.5 hover:shadow-lg active:translate-y-0 active:shadow-none transition-all"
          title={tQuick('viewDetails')}
        >
          <ExternalLink className="h-4 w-4" />
        </a>
      </div>

      <div className="flex gap-2 mt-3">
        <button
          onClick={handleShare}
          className={`flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-bold uppercase tracking-wider rounded-md border border-border shadow-md hover:-translate-y-0.5 hover:shadow-lg active:translate-y-0 active:shadow-none transition-all ${
            shareSuccess
              ? 'bg-green-700 text-white'
              : 'bg-primary text-primary-foreground hover:bg-primary/90'
          }`}
          title={tQuick('share')}
        >
          <Share2 className="h-3.5 w-3.5" />
          {shareSuccess ? tQuick('shared') : tQuick('share')}
        </button>
      </div>
    </div>
  );
};
