# Skill: Add Swimming Hall

Use this skill when the user asks to "add a new swimming hall" or "update swimming hall data".

## Steps

1. Open `lib/swimming-halls-data.ts` and add a `SwimmingHall` to
   `swimmingHallData`:
   - `swimmingHallName`: the display name (also the key the pool layout and
     slug use).
   - `latitude` and `longitude`.
   - `relatedLinks`: `RelatedLink` objects with:
     - `relatedLinkName`: the resource name (e.g. "Terapia-allas", "Kuntosali").
     - `url`: the Enkora resource ID(s), comma-separated.
   - Optional: `description`, `facilities`, `opening` (e.g.
     `'Mon-Fri: 6:00-21:00, Sat-Sun: 8:00-18:00'`, parsed by
     `lib/opening-hours.ts`), `phone`, `address`.
2. Mirror the hall in `swimmingHalls` in `scripts/collect-data.mjs` so the
   hourly job collects its history.
3. If the hall has bookable pools, add a pool map layout in
   `lib/pool-layouts.ts` (see `docs/pool-map.md`, "Adding or changing a hall").
4. Add any new UI strings to `messages/en.json`, `messages/fi.json` and
   `messages/sv.json`, then run `npm run check:translations`.
5. Run `npm run type-check`, `npm run lint -- --quiet` and `npm test`
   (`tests/lib/pool-map.test.ts` checks layouts).

## Finding resource IDs

List every swimming resource (service 10) with its parent and children:

```
https://espoovaraukset.espoo.fi/espoovaraukset/call/asiointi/getcalendarregionlocationresourcebyservice?input_format=json&output_format=json&content=[{"service_id":10}]
```

Confirm an ID in the public calendar:
`https://espoovaraukset.espoo.fi/espoovaraukset/ng/shop/public-calendar?service=10&view=week&resource=<id>`.
