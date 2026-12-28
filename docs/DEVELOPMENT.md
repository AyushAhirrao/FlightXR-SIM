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

- Unit tests cover the flight model and cockpit geometry.
- The desktop mode (keyboard + mouse) exercises everything except grabbing and haptics.
- `window.__sim` exposes the running simulation in the console for experiments.
- Final checks for input and haptics must be done on a headset. Use `?debug` to see controller values.

## Adding an aircraft (planned)

Aircraft will become data files (mass, inertia, coefficients, gear, engine, cockpit layout). Until then the Cessna is
hard-coded in `sim/flight.ts` and `cockpit/aircraft.ts`.
