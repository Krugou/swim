// Next.js configuration for static export and GitHub Pages under /swim
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import createNextIntlPlugin from 'next-intl/plugin';

// Use named-exports based i18n config at project root
const withNextIntl = createNextIntlPlugin('./i18n.ts');
const isProd = process.env.NODE_ENV === 'production';

/**
 * The latest code change, read from git at build time for the footer. The
 * hourly data commits only touch public/data, so they are left out.
 */
const git = (...args) => {
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
};
const CODE_PATHS = ['--', '.', ':(exclude)public/data'];
const [commit = '', commitDate = '', subject = ''] = git(
  'log',
  '-1',
  '--format=%H%n%cI%n%s',
  ...CODE_PATHS,
).split('\n');
const codeCommits = git('rev-list', '--count', 'HEAD', ...CODE_PATHS);
const packageVersion = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
).version;

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(isProd ? { output: 'export' } : {}),
  // Serve under /swim on GitHub Pages; no basePath in dev for simpler local URLs
  basePath: isProd ? '/swim' : '',
  assetPrefix: isProd ? '/swim/' : undefined,
  images: { unoptimized: true },
  trailingSlash: true,
  // Shown in the footer: version, latest code change and build time
  env: {
    NEXT_PUBLIC_APP_VERSION: codeCommits
      ? `${packageVersion.split('.').slice(0, 2).join('.')}.${codeCommits}`
      : packageVersion,
    NEXT_PUBLIC_COMMIT_SHA: commit,
    NEXT_PUBLIC_COMMIT_DATE: commitDate,
    NEXT_PUBLIC_COMMIT_MESSAGE: subject,
    NEXT_PUBLIC_BUILD_TIME: new Date().toISOString(),
  },
};

import withPWAInit from '@ducanh2912/next-pwa';

const withPWA = withPWAInit({
  dest: 'public',
  disable: process.env.NODE_ENV === 'development',
});

export default withNextIntl(withPWA(nextConfig));
