# Pool map: how the hall layouts work

The pool map draws each swimming hall's pools as a small 3D scene and colours
every lane or pool part by its booking status. It appears in two places:

- **Pool map dialog**: the map button on a hall card or hall page. It has a
  time slider and a 3D/2D switch.
- **Kiosk mode**: a full-screen slideshow of every hall. You start it with the
  header button. On desktop screens it also starts after 60 s without input.

The layouts are **hand-drawn approximations**, not surveyed floor plans. This
document explains how they are built so they can be redesigned later.

## Files

| File                                    | What it does                                                                                  |
| --------------------------------------- | --------------------------------------------------------------------------------------------- |
| `lib/pool-layouts.ts`                   | The floor plans: pools, lanes/parts and the booking resources behind each                     |
| `lib/pool-status.ts`                    | Turns bookings into a status per cell (`free` / `reserved` / `closed`) and per-pool summaries |
| `lib/hooks/use-hall-bookings.ts`        | Fetches today's bookings for every resource of one hall or several halls                      |
| `components/pool-map/PoolMapCanvas.tsx` | three.js scene: lights, rims, lane ropes, bridge, cells, camera, labels, picking              |
| `components/pool-map/PoolMapSvg.tsx`    | The flat SVG floor plan used for the dialog's 2D view and on phones                           |
| `components/pool-map/scene-details.ts`  | Static pool details: rope floats, starting blocks, flags, ladders, grating                    |
| `components/pool-map/scene-water.ts`    | Water shader (depth, tiles, lane lines, caustics) and the pools' glow at night                |
| `components/pool-map/scene-props.ts`    | Props on the free deck: lights, pace clocks, rescue rings, benches, plants, loungers, signs   |
| `components/pool-map/scene-life.ts`     | Animated life: steam, showers, bubbles, fountains, weather, and (kiosk) people and swimmers   |
| `components/pool-map/hall-geometry.ts`  | Shared placement: gym stations, café tables, obstacles, walking paths and free deck space     |
| `components/pool-map/PoolMapDialog.tsx` | The dialog: time slider, legend, details panel, list view, 3D/2D switch                       |
| `components/pool-map/status-colors.ts`  | Status colours shared by the canvas, legend and kiosk                                         |
| `components/kiosk/*`                    | Kiosk mode: provider (idle timer and context), header button and slideshow                    |
| `lib/kiosk.ts`                          | Kiosk timings, desktop detection, idle and activity watchers                                  |

## Data model

```
HallLayout            one per hall, matched by hallName (must equal swimmingHallName)
├─ features?          non-bookable things: whirlpool, kidsPool, coldPool, slide, windows, room
└─ PoolArea           one pool: a rectangle in metres
   ├─ resourceId      the "koko allas" (whole pool) resource
   ├─ dividers?       strips drawn across the pool (the 50 m bridge)
   ├─ season?         outdoor pools: months in use, otherwise shown closed
   ├─ rimColor?       edge colour when the real pool has one (Keski-Espoo's yellow therapy pool)
   └─ PoolCell[]      the coloured pieces: lanes, parts or the whole pool
      ├─ x, y, w, h   rectangle in metres
      ├─ label        text drawn on the cell ("1", "A", "")
      ├─ resourceId   the resource opened in Espoo's calendar
      └─ covers[]     every resource whose booking blocks this cell
```

### Coordinates

All values are **metres**:

- `x` grows to the right and `y` grows downwards.
- The origin is the top left corner of the hall's drawing.
- The 3D scene maps layout `x` to world x and layout `y` to world z (depth).
  Height is world y.

One lane is `LANE = 2.5` m wide. Pool sizes come from Espoo's unit pages
(espoo.fi/en/units/…). Where a width isn't published, it's the lane count × 2.5 m.

### `covers`: why one cell has several resource IDs

Espoo's booking system (Enkora) has nested resources. For a 50 m pool:

```
50 m, koko allas (1428)
├─ 50 m lanes 1–8 (1429–1436)
├─ 25 m, koko allas (1419) → 25 m lanes 1–8 (1420–1427)
└─ 23 m, koko allas (1414) → 23 m lanes A–D (1415–1418)
```

A booking on any of these blocks part of the water. So the 25 m half of lane 3
"covers" its own 25 m lane, the whole 25 m section, 50 m lane 3 and the whole
pool. A cell is **reserved** when any booking whose `resource_ids_used` contains
one of its `covers` IDs runs at the chosen time.

**Every covered ID is queried.** Asking the API only for the parent (whole
pool) returns just one of several parallel lane bookings.
`getLayoutQueryIds()` collects the IDs from all cells.

### Statuses

- **closed**: the hall is shut (`opening` in `swimming-halls-data.ts`), or the
  pool is out of `season`.
- **reserved**: a booking (other than free practice) occupies the cell.
- **free**: anything else. `until` holds the next change.

## Helpers for drawing pools

| Helper       | Use for                                               | Cells                                                           |
| ------------ | ----------------------------------------------------- | --------------------------------------------------------------- |
| `lanePool`   | A pool with lanes the full length                     | one per lane, stacked downwards                                 |
| `bridgePool` | A 50 m pool with a movable bridge                     | per lane: a 25 m part (left), a 2 m bridge, a 23 m part (right) |
| `partsPool`  | A pool split into parts (teaching pools, diving pool) | `columns` side by side, or `rows` stacked                       |
| `singlePool` | A pool booked only as a whole                         | one cell, no label                                              |

`range(from, count)` builds consecutive ID lists: `range(1429, 8)` → `1429…1436`.

## Hall features

`features` are drawn but can't be booked or clicked. They help people
recognise the hall:

| Kind          | Shape                                                               | Drawn as                                                                                                                                                                                                                                              |
| ------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kidsPool`    | circle (`x`, `y` centre and `r`), or rectangle (`x`, `y`, `w`, `h`) | water with a low rim (`rimColor`)                                                                                                                                                                                                                     |
| `whirlpool`   | circle                                                              | lighter blue water with a white rim                                                                                                                                                                                                                   |
| `swirlPool`   | circle                                                              | pool water with white foam arcs turning round the centre                                                                                                                                                                                              |
| `coldPool`    | circle or rectangle                                                 | pale cyan water with a rim                                                                                                                                                                                                                            |
| `slide`       | rectangle                                                           | red tower and a chute sloping towards +y                                                                                                                                                                                                              |
| `windows`     | thin rectangle                                                      | a glass wall with frames every 3 m; put it at the back (top) so it doesn't hide the pools                                                                                                                                                             |
| `room`        | rectangle                                                           | a low grey block (changing rooms, showers) with the label on top and small wooden saunas (`saunas`, default 1) and tiled steam saunas (`steamSaunas`) with rising steam at the back of the roof, and a row of showers with falling drops at the front |
| `lifeguard`   | 1 × 1 m rectangle                                                   | a tall white chair; in kiosk mode a lifeguard sits on it, looking around                                                                                                                                                                              |
| `divingBoard` | rectangle from the tip over the water to the deck                   | a blue board (or a thicker platform when `h` > 1 m) at `elevation` metres on a grey tower; may overlap its pool                                                                                                                                       |
| `cafe`        | rectangle                                                           | a wooden floor with a counter and round tables                                                                                                                                                                                                        |
| `gym`         | rectangle                                                           | a dark rubber floor with rows of machines                                                                                                                                                                                                             |
| `entrance`    | rectangle                                                           | a doorway with glass doors and a mat                                                                                                                                                                                                                  |

Features count towards the map's bounds. Tests check that pools and features
don't overlap (windows excepted).

## Keski-Espoo, worked out from photos

Espoo publishes the pool list (espoo.fi/en/units/39363):

- a 25 m pool with 4 lanes;
- a 12.5 m teaching pool and a 12.5 m therapy pool;
- a children's pool (0.23 m deep);
- a whirlpool.

The booking system has the same bookable pools: iso allas (1374, lanes
1379–1382), opetusallas (1376, parts 1377/1378) and terapia-allas (1383).

The arrangement comes from four photos of the hall:

1. **Two photos face each other down the lane pool.** In one the window wall
   is on the right, in the other on the left. So the windows run along one
   long side.
   Lane 1 is on the front side, away from the windows (`lane1Front`, site
   owner's correction).
2. **At one end, past the lanes, is a section without lane ropes,** separated
   by a steel edge. That's the teaching pool, in line with the lanes.
3. **At the other end is a yellow-tiled rectangular pool** with a rope across
   and a handrail. That's the therapy pool, drawn with a yellow rim.
4. **The round wading pool (kahluuallas)** with a yellow rim and its small
   red slide sits **in front of the teaching pool**. It was first labelled a
   children's pool between the teaching pool and the lanes; the site owner
   corrected both the name and the place.
5. **A small whirlpool (poreallas)** by the windows and **a larger round swirl
   pool (pyörreallas)** next to the lanes sit in the gap between the teaching
   pool and the big pool (the site owner's sketch). The swirl pool is drawn
   with white foam arcs turning round its centre and is joined to the big pool
   by a short channel (`joinX`).
6. **Changing rooms** sit in front of the big pool: men's on the left and
   women's on the right, each with three saunas (site owner's placement).

Widths, gaps and the exact positions of the round pools are estimates. Check
them on site or against a floor plan when redesigning.

## Matinkylä, from the architects' drawing

Source: a cut-away drawing by Arkkitehtitoimisto Lehto Peltonen Valkama,
published by HS when the hall opened in 2022.

- **50 m pool (kuntouintiallas):** 8 lanes across the front of the hall. A
  raisable platform splits it into two 25 m pools. The booking system models
  them as the 25 m and 23 m sections either side of the 2 m bridge. Lane 1,
  with 23 m parts A–D on lanes 1–4, is on the front side (`lane1Front`,
  site owner's correction).
- **Teaching pool and wading pool:** both behind the 50 m pool, towards the
  left end; the wading pool (kahluuallas) is in the corner. The wading pool
  can't be booked, so it is drawn as a rectangular `kidsPool` feature.
- **Multi-purpose pool (monitoimiallas):** under the café at the right end,
  by the main entrance. It is the pool booked as "terapia-allas" (1443), so
  the map labels it "Monitoimiallas (terapia)".

The gaps between pools and the wading pool's size are estimates.

### Matinkylä deck features (from the site owner)

- **Kylmäallas** (cold pool): a small pool just behind the multi-purpose pool.
- **Kahvio**: the café is upstairs above the multi-purpose pool; the map draws
  it beside the pool, labelled "yläkerta" (upstairs).
- **Naisten / Miesten pukuhuone**: the women's and men's changing rooms
  and showers, each with two saunas, along the back wall behind the teaching pool. They are drawn
  as low `room` blocks.

## Espoonlahti, from photos

The booking system's resource tree and photos of the hall agree:

- **50 m pool, 8 lanes:** the movable bridge only spans **lanes 5–8**, on the
  spectator side. That's why only those lanes have 23 m parts (A–D, 1342–1345)
  next to their 25 m parts. Lanes 1–4 run the full 50 m, and a photo shows
  their lane ropes passing the end of the bridge. The map draws the bridge
  across lanes 5–8 only (a divider with `y`/`h`). Lanes 1–4 are still split
  at 25 m, because 25 m lane bookings (1348–1351) block only part of them.
- **Teaching pool (20 × 10 m, three parts):** behind the far side
  (lanes 1–4), at the left (25 m) end, behind a railing. The site owner
  confirmed it is on that side.

- **Changing rooms:** left of the 50 m pool, men's at the top and women's
  below (site owner's placement).

The gap between the pools and the teaching pool's exact position along the
50 m pool are estimates.

## Leppävaara, from the site owner's sketch

- **Back row, left to right:** diving pool (hyppyallas, three parts), therapy
  pool, cold pool (kylmäallas), two whirlpools (poreallas) and teaching pool.
- **In front of the teaching pool:** the 25 m pool with 8 lanes.
- **In front of the diving pool:** the 50 m outdoor pool (maauimala), shown
  closed outside May–August.
- **Diving boards:** 1 m and 3 m springboards over part C and 3 m and 5 m
  platforms over part B, on the deck at the end of the diving pool. Their
  exact positions are estimates.
- **Changing rooms:** men's to the right of the 25 m pool, women's behind the
  teaching pool. Each has a steam sauna and two saunas (site owner's
  placement).

Gaps and exact positions are estimates.

## Entrances and gyms (site owner's placement)

| Hall        | Entrance (Sisäänkäynti)                       | Gym (Kuntosali)                                                                   |
| ----------- | --------------------------------------------- | --------------------------------------------------------------------------------- |
| Keski-Espoo | at the bottom, in front of the changing rooms | right of the therapy pool                                                         |
| Matinkylä   | right of the café                             | right of the men's changing room                                                  |
| Leppävaara  | right of the men's changing room              | under the 25 m pool (the outdoor pool moved down to make room)                    |
| Espoonlahti | at the bottom                                 | two gyms at the bottom either side of the entrance: downstairs (HUR) and upstairs |

Sizes and the gyms' exact shapes are estimates.

## Finding resource IDs

List every resource in service 10 (swimming) with its parent and children:

```
https://espoovaraukset.espoo.fi/espoovaraukset/call/asiointi/getcalendarregionlocationresourcebyservice?input_format=json&output_format=json&content=[{"service_id":10}]
```

Check a day's bookings for some IDs, the same call the app makes:

```
https://espoovaraukset.espoo.fi/espoovaraukset/call/asiointi/getreservationevents?input_format=json&output_format=json&content=[{"service_id":"10","resource_id":"1428,1429","date":"2026-12-15"}]
```

The public calendar shows one resource visually:
`https://espoovaraukset.espoo.fi/espoovaraukset/ng/shop/public-calendar?service=10&view=week&resource=<id>`.
Use it to confirm what an ID is.

## Adding or changing a hall

1. Add or edit an entry in `hallLayouts` (`lib/pool-layouts.ts`). `hallName`
   must match `swimmingHallName` in `lib/swimming-halls-data.ts` exactly.
2. Place the pools with the helpers. Keep **at least 4 m of empty space above
   every pool**: its name label sits on the top rim, and in 3D the raised
   blocks of the pool behind can hide it. Keep ~3 m between pools side by side.
3. Fill `covers` with every resource whose booking blocks the cell (the helpers
   do this). Then run the tests: `tests/lib/pool-map.test.ts` checks that
   every layout's IDs are unique and its cells stay inside their pools.
4. Check it in the browser:
   - open the hall's map, compare an hour against Espoo's public calendar,
     and try both 3D and 2D;
   - start kiosk mode (header button) to see it full screen.

## 3D rendering notes

These constants live in `PoolMapCanvas.tsx`:

- `CELL_HEIGHT`: how tall a cell stands. Reserved = 1.1 m, so booked lanes rise
  out of the water as blocks. Free cells lie flat and half transparent over
  the animated water.
- Camera: a perspective camera 52° above the horizon. On every resize it backs
  off until the projected corners of the hall fit (`fitCameras`). Kiosk mode
  sways it ±24° (`autoRotate`) and fits the deck at both ends of the sway.
- `2d` view: the same scene from straight above with an orthographic camera.
  All cells lie flat, as in the original map.
- Labels are HTML, positioned each frame by projecting 3D anchor points, so
  they stay sharp at any size. Pool names anchor to the top-left rim and lane
  labels to each cell's left end.
- With `prefers-reduced-motion`, the water stops moving, the camera stops
  swaying and blocks don't animate; frames render only when something changes.

### Details, props and people

The canvas builds the static scene itself, then adds four layers, each in its
own module:

- **`scene-details.ts`** (all views): lane ropes with floats that turn red near
  each end, starting blocks and backstroke flags on lane pools, ladders and rim
  grating.
- **`scene-water.ts`** (all views): the water shader. It follows the view ray
  below the surface to a tiled basin, which gives depth, pool walls, lane lines
  and caustics without extra geometry. At night it also adds the glow on the
  deck around each pool.
- **`scene-props.ts`** (all views): underwater lights (glowing at night), pace
  clocks, rescue rings, benches, potted plants, kickboards and noodles, light
  poles, a lit entrance sign with turnstiles, and loungers and parasols by
  outdoor pools in season. Props go only where the deck is free
  (`createDeckSpace` in `hall-geometry.ts`). It returns the bench `seats` for
  the people layer.
- **`scene-life.ts`**: always sauna steam and chimneys, showers, whirlpool
  bubbles and steam, swirl pool foam, kids' pool mushroom fountains and
  snow or rain over outdoor pools. With the `people` prop (kiosk mode only) it
  also adds figures with limbs and outfits:
  - swimmers doing front crawl or backstroke in free lanes (1–3 per lane by
    busyness), hidden while the lane is reserved or closed;
  - walkers on paths beside the pools, lifeguards on their chairs;
  - divers walking out and diving off the boards, someone going down the
    slide, bathers in whirlpools, a dipper in each cold pool, kids splashing
    in kids' pools, runners and lifters in the gym, café customers, people on
    benches and people sitting on the edge of smaller pools.

  Figures are drawn 1.8 × life size and use a seeded random generator so they
  don't jump between renders.

`hall-geometry.ts` keeps placement in one place so the static scene, props and
people agree on where gym machines, café tables, walking paths and obstacles
are.

## 2D plan (SVG) and phones

The dialog's **2D** view is `components/pool-map/PoolMapSvg.tsx`: a flat SVG
floor plan drawn from the same layout data. Every label is SVG text inside the
drawing, so labels scale with the map and are kept inside its edges. (In the
WebGL canvas, labels are HTML on top of the canvas and spilled over on small
screens.) The plan is crisp at any zoom, and on phones it is lighter than WebGL.

- **Phones** (`max-width: 639px`): the dialog opens in 2D. Halls wider than
  they are tall turn a quarter turn (`rotate`): the back wall is on the right
  and text stays upright. Names are drawn 1.6 × bigger (`textScale`). The
  3D view is still one tap away.
- **Tapping** a lane or pool part selects it, as in 3D. Reserved lanes show
  when they free up.
- Rooms show their saunas (wooden brown, steam saunas light grey). Gyms,
  entrances, the café, diving boards, lifeguard chairs, round pools and the
  swirl pool's channel are drawn as simple flat shapes.

The canvas still supports `view="2d"`, but the dialog no longer uses it.

## Kiosk mode

- **Start**: the header button (it also asks for full screen), or after
  `KIOSK_IDLE_MS` = 60 s without input. Idle start only happens on desktop
  screens: `(min-width: 1024px) and (hover: hover) and (pointer: fine)`.
  Phones and tablets never start it by themselves.
- **Fast start**: add `?kiosk` (or `?kiosk=1`) to any page URL, e.g.
  `/swim/fi/?kiosk`, to start the slideshow on load on any screen, handy for
  a wall display. Browsers only allow full screen after a click, so press F11
  or start the browser in kiosk mode for full screen. `?kiosk=0` doesn't
  start it.
- **Slides**: one hall every `KIOSK_SLIDE_MS` = 15 s. Each slide shows:
  - the 3D map;
  - per-pool free counts, a bar per lane/part and the next change;
  - a clock.
    All halls' bookings load at once and refresh every 5 minutes.
  - miniature life (the canvas `people` prop): swimmers in free lanes and
    people walking, diving, sliding, bathing and training around the hall
    (see [Details, props and people](#details-props-and-people)). They are
    hidden when the whole hall is closed.
- **Map details**: reserved lanes show when they free up ("→ 18:30", also in
  the dialog). The kiosk passes extra props to the canvas:
  - `swimmersPerLane` (1–3) from the hall's typical busyness for the hour
    (`lib/crowd.ts`, read from `public/data/summary/monthly.json`, which the
    hourly data job writes), so busy halls show more swimmers and walkers;
  - `night` after dark in Espoo (`lib/daylight.ts`, a month-by-month
    sunrise/sunset table) or while the hall is closed: a moonlit scene with
    glowing pools;
  - `weather`: snow or rain from the met.no forecast falling on outdoor
    pools (only fetched for halls that have one).
- **Opening hours**: a bar shows today's opening hours and when the hall
  closes. While it is closed the map dims and the panel says when it next
  opens (`getHallDay` in `lib/opening-hours.ts`).
- **QR code**: the footer has a QR code for the site in the current language
  (`KioskQrCode`, made with `uqr`).
- **Exit**: any key, click, touch, scroll or a mouse move over 24 px. Leaving
  full screen also exits. Input in the first 1.5 s is ignored, so the click
  that started kiosk mode doesn't end it.

### Kiosk while a hall is closed

While a hall is closed, the kiosk also loads bookings for the day it next
opens. Each pool panel then says how many lanes will be free at opening
("Avautuessa huomenna klo 06:00: 6/8 vapaana"). If every lane is booked at
opening, it says when the first one frees up instead. Outdoor pools out of
season stay "Suljettu".

## Known limits and ideas for the layout redesign

- Positions and proportions are approximate. Pools are placed where they fit
  the drawing well, not where they are in the building.
- In Leppävaara, labels of neighbouring pools can overlap in 3D:
  - the teaching pool's name sits near the large pool's bottom lanes;
  - the diving pool's part labels are long.
    More spacing or shorter part labels would help.
- Olari has no pool layout. Its only bookable resource is the gym.
- Possible redesign directions:
  - real proportions from building plans;
  - deck features (stairs, slides, sauna doors) as non-bookable shapes;
  - pool depth shown by water colour;
  - per-pool camera presets for kiosk mode.
