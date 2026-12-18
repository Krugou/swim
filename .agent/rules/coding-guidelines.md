# Coding Guidelines

## File Organization & Naming

- **Files**: PascalCase for component files (e.g., `SwimmingHallCard.tsx`,
  `components/ui/Button.tsx`); kebab-case for other modules (e.g.,
  `lib/opening-hours.ts`, `lib/hooks/use-hall-bookings.ts`,
  `components/pool-map/scene-life.ts`).
- **Components**: Use PascalCase (e.g., `SwimmingHallCard`).
- **Types/Interfaces**: Use PascalCase with descriptive names.
- **Constants**: Use UPPER_SNAKE_CASE (e.g., `FREE_PRACTICE_TEXT`).
- **Functions**: Use camelCase (e.g., `getTimeWindow`).

## React & TypeScript

- **Server Components**: Default for pages and layouts.
- **Client Components**: Use `'use client'` only when needed (hooks, browser APIs).
- **Type Safety**:
  - Use strict TypeScript for all new files.
  - Define interfaces/types for all data structures and props.
  - Always type function parameters and return values.
  - **Forbidden**: Do not use `any` types.
- **Performance**:
  - Use `React.memo` for components receiving complex props.
  - Use `useCallback` for event handlers passed to children.
  - Use `useMemo` for expensive calculations.

## Styling (Tailwind CSS v4)

- Use `cn()` utility from `@/lib/utils` for conditional classes.
- Follow mobile-first approach with Tailwind breakpoints (`sm:`, `md:`, `lg:`, `xl:`).
- Keep dark mode compatibility using CSS variables (e.g., `hsl(var(--primary))`).
- Avoid `@apply` directives in CSS.

## Data Fetching

- **Client-side only**: the site is a static export, so booking data is
  fetched in the browser with TanStack Query hooks in `lib/hooks/`.
- Call Enkora through `lib/reservation-utils.ts`, which adds the CORS proxy
  (`proxy.aleksi-nokelainen.workers.dev`).
- Always include proper error handling and loading states.

## Testing

- Add or update Vitest tests in `tests/` for logic changes (`tests/lib/` for
  `lib/`).
- E2E tests in `e2e/` mock the Espoo API (`e2e/espoo-mock.ts`); never depend on
  live data.
