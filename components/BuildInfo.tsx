'use client';

import { useLocale, useTranslations } from 'next-intl';

const REPOSITORY_URL = 'https://github.com/Krugou/swim';

/** Values baked in at build time by next.config.js from git. */
const BUILD = {
  version: process.env.NEXT_PUBLIC_APP_VERSION ?? '',
  commit: process.env.NEXT_PUBLIC_COMMIT_SHA ?? '',
  commitDate: process.env.NEXT_PUBLIC_COMMIT_DATE ?? '',
  message: process.env.NEXT_PUBLIC_COMMIT_MESSAGE ?? '',
  builtAt: process.env.NEXT_PUBLIC_BUILD_TIME ?? '',
};

const formatDate = (iso: string, locale: string) =>
  new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });

/**
 * Footer lines with the app version, when the code last changed (with the
 * commit and its message, linked to GitHub) and when this build was made.
 */
export const BuildInfo = () => {
  const t = useTranslations('footer');
  const locale = useLocale();
  if (!BUILD.version) {
    return null;
  }
  const shortSha = BUILD.commit.slice(0, 7);
  return (
    <div className="space-y-0.5 text-muted-foreground" data-testid="build-info">
      {/* Dates are formatted in the reader's time zone, so they may differ from the prerender */}
      <p suppressHydrationWarning>
        🛠️ {t('version')} {BUILD.version}
        {shortSha ? (
          <>
            {' '}
            (
            <a
              href={`${REPOSITORY_URL}/commit/${BUILD.commit}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono underline-offset-2 hover:underline"
            >
              {shortSha}
            </a>
            )
          </>
        ) : null}
        {BUILD.commitDate ? (
          <>
            {' · '}
            {t('codeUpdated')}: {formatDate(BUILD.commitDate, locale)}
          </>
        ) : null}
      </p>
      {BUILD.message ? (
        <p className="mx-auto max-w-xl truncate" title={BUILD.message}>
          {t('latestChange')}:{' '}
          <a
            href={`${REPOSITORY_URL}/commits/main`}
            target="_blank"
            rel="noopener noreferrer"
            className="underline-offset-2 hover:underline"
          >
            {BUILD.message}
          </a>
        </p>
      ) : null}
      {BUILD.builtAt ? (
        <p suppressHydrationWarning>
          {t('built')}: {formatDate(BUILD.builtAt, locale)}
        </p>
      ) : null}
    </div>
  );
};

export default BuildInfo;
