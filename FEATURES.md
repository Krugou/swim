# Features

A user's guide to what the app does. Developer details for the pool map and
kiosk mode are in [docs/pool-map.md](docs/pool-map.md).

## Hall cards (home page)

- One card per hall with its whole pool, therapy pool and gym, coloured by
  status now and over the next hours. Free practice ("Vapaaharjoitte") counts
  as free.
- Opening status by the hall's name ("Open until 21:00", "Closed · opens
  tomorrow 06:00"). While a hall is closed each resource shows its next free
  time during opening hours.
- The met.no weather forecast for the hall.
- With location allowed, halls are sorted by distance.
- Switch to the **map view** to see every hall on a Leaflet map with your
  location.

## Hall details

- Open a hall's info panel or its page (`/hall/<slug>`) for the description,
  address with Google Maps directions, opening hours, phone and facilities.
- **Share**: the Web Share API on phones, a copied link on desktop.
- **Add to calendar**: downloads the next free slot as an `.ics` file.

## Pool map

- The map button on a hall card or hall page opens a 3D plan of the hall's
  pools. Each lane or pool part is green when free and raised red when
  reserved; reserved lanes show when they free up.
- A time slider shows any hour of the day; tap a lane for its details.
- A 3D/2D switch; phones open a flat SVG plan that turns to fit the screen.
- The scene has lane ropes, starting blocks, diving boards, slides,
  whirlpools, saunas with steam, a café, gym and entrance.

## Kiosk mode

- A full-screen slideshow of every hall's pool map, one hall every 15 s, with
  free counts per pool, opening hours, a clock and a QR code for the site.
- Swimmers, divers, bathers and walkers fill the hall, more of them when the
  hall is usually busy. After dark the scene turns to night, and outdoor
  pools get snow or rain from the forecast.
- Start it with the header button, by adding `?kiosk` to the URL (handy for
  wall displays), or by leaving a desktop browser idle for 60 s. Any input
  exits.

## Best options (`/best`)

- The halls with free pools right now, free practice first.
- **Carousel**: `?view=carousel&interval=<seconds>` rotates through them,
  for a wall screen.
- **Next therapy pool**: the best therapy pool slot starting at least two
  hours from now.

## Trends (`/trends`)

- Built from the site's own hourly history (collected every hour by a GitHub
  Actions job).
- A heatmap of busyness by hour, best and worst hours, a trend
  chart and a per-hall breakdown.

## App features

- **Languages**: Finnish (default), English and Swedish.
- **Theme**: light and dark, following the system by default.
- **PWA**: installable, with an install prompt.
- **Notifications**: toggle browser notifications from the header.
- **Footer**: the app version, the latest code change (linked to GitHub) and
  when the site was built.

## Browser support

- Maps, pool map and calendar export: all modern browsers (the 3D map needs
  WebGL; the 2D plan works everywhere).
- Notifications: browsers with the Notification API, after permission.
- Web Share: mostly mobile browsers; others copy the link instead.
