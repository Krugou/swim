'use client';

import { MonitorPlay } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useKiosk } from '@/components/kiosk/KioskProvider';

/** Header button that starts the pool map slideshow. */
export const KioskButton = () => {
  const t = useTranslations('kiosk');
  const { start } = useKiosk();

  return (
    <button
      type="button"
      onClick={start}
      className="p-2 rounded-md hover:bg-accent transition-colors focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={t('start')}
      title={t('start')}
    >
      <MonitorPlay className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
    </button>
  );
};
