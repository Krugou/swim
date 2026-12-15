'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { FreeStatus } from '@/lib/next-free';

const pad = (n: number) => String(n).padStart(2, '0');
const clock = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;

const startOfDay = (date: Date) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/**
 * While the hall is closed: when the resource is next free during opening
 * hours (or when the hall opens, if the bookings don't reach that far).
 */
export const NextFreeTime = ({
  status,
  now = new Date(),
}: {
  status: Extract<FreeStatus, { kind: 'closed' }>;
  now?: Date;
}) => {
  const t = useTranslations('timeIndicators');
  const locale = useLocale();

  const dayName = (date: Date) => {
    const days = Math.round((startOfDay(date) - startOfDay(now)) / (24 * 60 * 60 * 1000));
    if (days === 0) {
      return t('today');
    }
    if (days === 1) {
      return t('tomorrow');
    }
    return new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(date);
  };

  const { next, opensAt } = status;
  let text: string | null = null;
  if (next) {
    const day = dayName(next.start);
    text = next.end
      ? t('freeRange', { day, start: clock(next.start), end: clock(next.end) })
      : t('freeFrom', { day, start: clock(next.start) });
  }

  if (!text && !opensAt) {
    return null;
  }

  return (
    <div className="mt-1 flex items-center gap-2 rounded-md border border-border bg-muted px-3 py-2 shadow-md">
      <span className="text-lg" aria-hidden="true">
        {next?.kind === 'free-practice' ? '🎉' : '🕕'}
      </span>
      <div className="flex flex-col gap-0.5 leading-tight">
        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          {text ? t('nextFree') : t('noFreeSoon')}
        </span>
        {text ? <span className="text-sm font-bold">{text}</span> : null}
        {/* The opening time, unless the free time starts right at opening */}
        {opensAt && next?.start.getTime() !== opensAt.getTime() ? (
          <span className="text-xs text-muted-foreground">
            {t('opensAt', { day: dayName(opensAt), time: clock(opensAt) })}
          </span>
        ) : null}
      </div>
    </div>
  );
};
