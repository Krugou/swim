---
description: Always synchronize the entire workspace when finishing a task
---

When finishing a task or after making significant changes, commit and push to `main` (see `AGENTS.md`):

1. **Check status**: run `git status` to see all modified, new or deleted files.
2. **Check**: run `npm run type-check`, `npm run lint -- --quiet` and `npm test`.
3. **Stage**: stage the files that belong to the change (never secrets such as `.env`).
4. **Commit with husky**: `git commit -m "<type>: <summary>"` (Conventional Commits). The hook runs related tests, oxlint and Prettier on staged files with a type-check in parallel.
   - If it fails, fix the errors and repeat from step 3. Never bypass it.
5. **Push**: `git push origin HEAD:refs/heads/main`.
   - If the push is rejected (the hourly data commits), run `git pull --rebase origin main` and push again.

// turbo-all 6. Verify clean state: run `git status` to confirm the working tree is clean.
