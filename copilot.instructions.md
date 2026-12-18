# Copilot Instructions for Swimming Hall Schedules Project

This file is a short entry point. The full, current rules are in:

- [`AGENTS.md`](AGENTS.md): git workflow and required checks
- [`.agent/rules/context.md`](.agent/rules/context.md): goals and domain logic
- [`.agent/rules/architecture.md`](.agent/rules/architecture.md): stack and structure
- [`.agent/rules/coding-guidelines.md`](.agent/rules/coding-guidelines.md): code style
- [`.agent/rules/i18n-a11y.md`](.agent/rules/i18n-a11y.md): translations and accessibility
- [`.agent/rules/development-workflow.md`](.agent/rules/development-workflow.md): commands
- [`docs/pool-map.md`](docs/pool-map.md): the 3D pool map and kiosk mode

## Project overview

A Next.js 16 / React 19 app that shows live booking status for Espoo's
swimming halls. It is a static export on GitHub Pages under `/swim`, so all
booking data is fetched in the browser from Espoo's Enkora API
(`espoovaraukset.espoo.fi`) through a Cloudflare Worker CORS proxy.

Stack: TypeScript 7 (strict), Tailwind CSS v4, TanStack Query, next-intl
(fi default, en, sv), next-themes, framer-motion, three.js, Leaflet,
Vitest, Playwright, oxlint, Prettier.

## Key rules

- Use TypeScript types for all props, data and return values; no `any`.
- Use `'use client'` only where state, effects or browser APIs are needed.
- Style with Tailwind classes and `cn()` from `@/lib/utils`; keep dark mode
  working with the CSS variables in `app/globals.css`.
- All user-facing text goes through next-intl, with keys in all three
  `messages/*.json` files (`npm run check:translations`).
- Keep it accessible: semantic HTML, keyboard access, ARIA labels on icon
  buttons, visible focus, `prefers-reduced-motion`.
- "Vapaaharjoitte" (free practice) bookings count as free.
- Add Vitest tests for logic changes; E2E tests mock the Espoo API.

## Common tasks

- **Add a hall**: `.agent/skills/add-swimming-hall/SKILL.md`.
- **Change a pool map**: `lib/pool-layouts.ts`, guided by `docs/pool-map.md`.
- **Add a page**: under `app/[locale]/`, with translated metadata.

## Commands

```bash
npm run dev              # Dev server (no /swim base path)
npm run build            # Static export to out/
npm run type-check       # TypeScript
npm run lint -- --quiet  # oxlint
npm test                 # Vitest
npm run test:e2e         # Playwright
npm run format:check     # Prettier
```

Before committing run `npm run type-check`, `npm run lint -- --quiet` and
`npm test`, then commit to `main` with a Conventional Commits message.
