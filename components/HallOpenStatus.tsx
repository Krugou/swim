'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { getHallDay } from '@/lib/opening-hours';

const pad = (n: number) => String(n).padStart(2, '0');
const clock = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;
const MINUTE_MS = 60_000;

/** A small "Open until 21:00" / "Closed · opens tomorrow 06:00" note by the hall's name. */
export const HallOpenStatus = ({ opening }: { opening?: string | undefined }) => {
  const t = useTranslations('hallStatus');
  const tKiosk = useTranslations('kiosk');
  const locale = useLocale();
  const [now, setNow] = useState<Date | null>(null);

  // Rendered on the client only, so the static page never shows a stale time
  useEffect(() => {
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), MINUTE_MS);
    return () => clearInterval(timer);
  }, []);

  if (!opening || !now) {
    return null;
  }
  const day = getHallDay(opening, now);

  if (day.open) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <span className="h-2 w-2 rounded-full bg-green-500" aria-hidden="true" />
        {t('openUntil', { time: clock(day.closesAt) })}
      </span>
    );
  }

  let opens: string | null = null;
  if (day.opensAt) {
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const time = clock(day.opensAt);
    opens =
      day.opensAt.toDateString() === now.toDateString()
        ? tKiosk('whenToday', { time })
        : day.opensAt.toDateString() === tomorrow.toDateString()
          ? tKiosk('whenTomorrow', { time })
          : tKiosk('whenOn', {
              day: day.opensAt.toLocaleDateString(locale, { weekday: 'long' }),
              time,
            });
  }

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
      <span className="h-2 w-2 rounded-full bg-slate-500" aria-hidden="true" />
      {opens ? t('closedOpens', { when: opens }) : t('closed')}
    </span>
  );
};
