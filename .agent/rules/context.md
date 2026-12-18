# Project Context & Goals

## Goal

Provide a user-friendly, real-time view of the availability of swimming halls
and gyms in Espoo, Finland. It is a more accessible frontend for the city's
official booking system.

## Key Features

- **Real-time status**: green for free (including free practice), red for
  reserved, with opening hours and the next free time while a hall is closed.
- **3D pool map**: lane-level status per hall, with a time slider.
- **Kiosk mode**: full-screen slideshow of every hall for wall displays.
- **Best options and next therapy pool** (`/best`), **trends** from the
  site's own hourly history (`/trends`), **map view**.
- **Multilingual**: Finnish (default), English and Swedish.
- **PWA**: installable on phones.

## Domain Logic

- **Booking system**: Espoo uses Enkora at `espoovaraukset.espoo.fi`
  (service 10 = swimming). Resources are nested: a booking on a whole pool, a
  section or a lane blocks the lanes under it (see `covers` in
  `docs/pool-map.md`).
- **Free practice (Vapaaharjoitte)**: a booking type that actually means the
  pool is open to the public. Treat it as free.
- **Proxy**: Enkora sends no CORS headers, so the browser fetches through the
  Cloudflare Worker proxy `proxy.aleksi-nokelainen.workers.dev`
  (`PROXY_BASE` in `lib/reservation-utils.ts`).
- **Opening hours**: from `opening` in `lib/swimming-halls-data.ts`, parsed by
  `lib/opening-hours.ts`. Times are Espoo local time.
- **History**: `scripts/collect-data.mjs` runs hourly in CI and commits JSON
  to `public/data/`. Those commits are titled
  `chore: collect swimming hall data [skip ci]`.
