# Development Workflow

## Quick Commands

- `npm run dev` - Start the dev server (Turbopack, no `/swim` base path).
- `npm run build` - Production static export to `out/`.
- `npm run type-check` - TypeScript type checking.
- `npm run lint -- --quiet` - oxlint on app, components, lib, tests and e2e.
- `npm test` - Vitest unit and integration tests.
- `npm run test:e2e` / `npm run test:a11y` - Playwright (run
  `npx playwright install chromium` once).
- `npm run check:translations` - All locales have the same keys.
- `npm run format` / `npm run format:check` - Prettier.

## Making Changes

1. Work on `main` directly: no feature branches or pull requests (see
   `AGENTS.md`).
2. Follow the code style and typing rules.
3. **Verify**: run `npm run type-check`, `npm run lint -- --quiet` and
   `npm test` before committing. Check UI changes in the browser.
4. Commit with a Conventional Commits message and push to `main`. If the push
   is rejected because of the hourly data commits, run
   `git pull --rebase origin main` and push again.

The husky pre-commit hook runs related tests, oxlint and `prettier --check`
on staged files, with an incremental type-check in parallel. Fix failures
instead of bypassing it.

## Deployment

- `.github/workflows/deploy.yml` runs lint, type-check, translation check,
  unit and E2E tests and the build on every push and pull request.
- Pushes to `main` deploy the static export to GitHub Pages under `/swim`.

## Common Tasks

- **Adding a hall**: see `.agent/skills/add-swimming-hall/SKILL.md`.
- **Changing a pool map**: see `docs/pool-map.md`.
- **Adding a component**: create it in `components/` with a PascalCase file
  name, and type all props.
- **Adding translations**: update all files in `messages/` and run
  `npm run check:translations`.
