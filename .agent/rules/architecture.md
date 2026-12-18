# Project Architecture & Overview

## Overview

A Next.js 16 app that shows live booking status for Espoo's swimming halls.
It is a static export served from GitHub Pages under `/swim`; all booking data
is fetched in the browser.

## Technology Stack

- **Next.js 16** (App Router, `output: 'export'` in production) and **React 19**
- **TypeScript 7** in strict mode
- **Tailwind CSS v4** with shadcn/ui-style components in `components/ui/`
- **TanStack Query** for booking data (`lib/query-client.ts`)
- **next-intl** (fi default, en, sv), **next-themes**, **framer-motion**
- **three.js** (3D pool map), **Leaflet** / react-leaflet (map view)
- **@ducanh2912/next-pwa** for the PWA, **uqr** for kiosk QR codes
- **Vitest**, **Playwright** with axe, **oxlint**, **Prettier**, husky + lint-staged

## Project Structure

```
swim/
├── app/
│   ├── (root)/                # Redirect to the default locale
│   ├── [locale]/              # page (home), best, trends, about, hall/[slug]
│   └── globals.css
├── components/
│   ├── charts/                # Trends charts
│   ├── kiosk/                 # Kiosk mode
│   ├── pool-map/              # 3D canvas, SVG plan, dialog, scene modules
│   ├── ui/                    # Button, Card, Dialog, Sheet, Skeleton, Toaster
│   └── *.tsx                  # SwimmingHallCard, HallDetails, MapView, BestCarousel, …
├── lib/
│   ├── hooks/                 # use-reservation-data, use-hall-bookings, use-best-options, …
│   ├── i18n/                  # Locale config and request
│   ├── swimming-halls-data.ts # Halls and their booking resource IDs
│   ├── pool-layouts.ts        # Pool map floor plans
│   ├── reservation-utils.ts   # Enkora API client via the CORS proxy
│   └── …                      # opening-hours, next-free, crowd, daylight, kiosk, weather-service, …
├── messages/                  # en.json, fi.json, sv.json
├── public/data/               # Hourly history and summaries (committed by CI)
├── scripts/                   # collect-data.mjs, check-translations.mjs, seed data
├── tests/                     # Vitest (lib, components, integration, scripts)
├── e2e/                       # Playwright (Espoo API mocked in espoo-mock.ts)
├── docs/                      # Feature docs (pool-map.md)
└── .github/workflows/         # deploy.yml (checks + Pages), collect-data.yml (hourly)
```

Detailed pool map and kiosk documentation: `docs/pool-map.md`.
