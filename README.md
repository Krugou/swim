# Swimming Hall Schedules Viewer

A web app that shows live booking status for Espoo's swimming halls. It reads
the same data as the city's booking system (Enkora, espoovaraukset.espoo.fi)
and presents it in a faster, easier format, so swimmers can see at a glance
when a pool or lane is free.

Live site: GitHub Pages under `/swim` (Finnish by default, also English and
Swedish).

## Features

- **Hall cards**: each hall's pools, therapy pool and gym with their status
  now and over the next hours, opening hours ("Open until 21:00"), and the next
  free time while a hall is closed. With location allowed, the nearest halls
  come first.
- **Hall pages** (`/hall/<slug>`): full details, address, facilities and
  quick actions (share, add the next free slot to a calendar as `.ics`).
- **3D pool map**: every lane and pool part coloured by its booking status,
  with a time slider, a 3D/2D switch and a flat SVG plan on phones. See
  [docs/pool-map.md](docs/pool-map.md).
- **Kiosk mode**: a full-screen slideshow of every hall's pool map for wall
  displays, with busyness-based swimmers, night and weather effects and a QR
  code. Start it from the header button, with `?kiosk`, or after 60 s idle on
  desktop.
- **Best options** (`/best`): the halls that are free right now, also as an
  auto-rotating carousel (`?view=carousel&interval=<seconds>`).
- **Next therapy pool** (on `/best`): the best therapy pool slot starting at
  least two hours from now.
- **Trends** (`/trends`): heatmaps and best/worst hours from the site's own
  hourly history.
- **Map view**: all halls on a Leaflet map with your location.
- **Weather**: the met.no forecast on each hall card.
- **PWA**: installable, with an install prompt and notification toggle.
- **Light/dark theme** and a footer with the version, latest code change and
  build time.

## Technologies

- **Next.js 16** (App Router, static export) and **React 19**
- **TypeScript 7** (strict)
- **Tailwind CSS v4** with shadcn/ui-style components in `components/ui/`
- **TanStack Query** for booking data, **next-intl** for fi/en/sv,
  **next-themes**, **framer-motion**
- **three.js** for the 3D pool map, **Leaflet** for the map view
- **Vitest** + Testing Library, **Playwright** (E2E and axe accessibility),
  **oxlint**, **Prettier**, **husky** + lint-staged

## Project structure

```
swim/
├── app/
│   ├── (root)/              # Redirects / to the default locale
│   └── [locale]/            # Home, best, trends, about, hall/[slug]
├── components/
│   ├── charts/              # Trends charts and heatmap
│   ├── kiosk/               # Kiosk mode: provider, button, slideshow, QR code
│   ├── pool-map/            # 3D canvas, SVG plan, dialog and scene modules
│   ├── ui/                  # Button, Card, Dialog, Sheet, Skeleton, Toaster
│   └── *.tsx                # Hall cards, details, map, nav, toggles, …
├── lib/
│   ├── hooks/               # Booking, best-option and crowd hooks
│   ├── i18n/                # Locale config and request handling
│   ├── swimming-halls-data.ts  # Halls and their booking resources
│   ├── pool-layouts.ts      # Pool map floor plans
│   ├── reservation-utils.ts # Enkora API client (via a CORS proxy)
│   └── …                    # Opening hours, next free time, crowd, daylight, weather
├── messages/                # Translations: fi.json, en.json, sv.json
├── public/data/             # Hourly booking history and summaries (written by CI)
├── scripts/                 # Data collector, translation check, seed data
├── tests/                   # Vitest unit and integration tests
├── e2e/                     # Playwright tests (Espoo API mocked)
├── docs/                    # Feature documentation
└── originalversion/         # The original vanilla JS version
```

## Getting started

### Prerequisites

- Node.js 22 (see `.nvmrc`)
- npm

### Install and run

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). In development there is no
`/swim` base path.

### Build

```bash
npm run build
```

The static site is written to `out/`. Production builds use the `/swim` base
path.

### Quality checks

```bash
npm run type-check
npm run lint -- --quiet
npm test
npm run check:translations
npm run format:check
```

End-to-end and accessibility tests (install Chromium once):

```bash
npx playwright install chromium
npm run test:e2e
npm run test:a11y
```

The husky pre-commit hook runs related tests, oxlint and Prettier on staged
files, with a type-check in parallel.

## Data

- **Live bookings** are fetched in the browser from Espoo's Enkora API through
  a Cloudflare Worker CORS proxy (`lib/reservation-utils.ts`). Bookings marked
  "Vapaaharjoitte" (free practice) count as free.
- **History**: the `Pool Patrol` workflow (`.github/workflows/collect-data.yml`)
  runs `scripts/collect-data.mjs` every hour and commits snapshots and
  summaries to `public/data/`. Trends, the crowd level in kiosk mode and the
  best-hours charts read them.

## Deployment

`.github/workflows/deploy.yml` lints, type-checks, checks translations, runs
unit and E2E tests and builds the static site on every push and pull request
to `main`. Pushes to `main` (and manual runs) deploy to GitHub Pages:

- the Next.js app at the root (`/swim/`);
- the original version at `/swim/originalversion/`.

GitHub Pages must use "GitHub Actions" as its source (Settings → Pages).

## Contributing

Contributor and agent guidelines are in [AGENTS.md](AGENTS.md) and
[`.agent/rules/`](.agent/rules). In short: work on `main`, use Conventional
Commits, keep all user-facing text translated in all three locales, and run the
quality checks before committing.

## Original version

`originalversion/` holds the first vanilla JavaScript version: standalone
HTML/JS with Tailwind from a CDN, kept for reference.

## License

MIT
