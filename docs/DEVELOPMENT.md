# Development

## Setup

Node 20+ (`.nvmrc`), then `npm install` and `npm run dev`.

## Quality gate

`npm run check` must pass before a PR: TypeScript, ESLint, unit tests. CI also runs `format:check` and the build.

## Branching

- `main`: always releasable. Deployed to GitHub Pages by `deploy.yml`.
- `dev`: integration branch. Day-to-day PRs target it.
- `feature/*`, `fix/*`, `docs/*`: short-lived branches off `dev`.
- Release: merge `dev` into `main` (PR), tag `vX.Y.Z`, update `CHANGELOG.md`.

Commit messages follow Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`).

## Testing without a headset

- `npm test`: flight model against handbook figures, handling, yoke geometry.
- `npm run test:xr`: builds the app and drives it in Chrome or Brave with an emulated Quest 3 (IWER). Checks that each
  hand can grab and move the yoke, throttle and flaps. Not part of CI, because it needs a GPU browser.
- `?debug` shows live controller state in the headset; `window.__sim` exposes the running simulation.
- Haptic strength, comfort and frame rate can only be judged on a real headset.
