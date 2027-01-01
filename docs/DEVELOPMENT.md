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

`npm run test:flight` lets the copilot fly five whole flights, about nine times faster than real time, and fails if the aircraft
touches anything.

- `npm test`: flight model against handbook figures, handling, yoke geometry.
- `npm run test:xr`: builds the app and drives it in Chrome or Brave with an emulated Quest 3 (IWER). Checks that each
  hand can grab and move the yoke, throttle and flaps. Not part of CI, because it needs a GPU browser.
- `?debug` shows live controller state in the headset; `window.__sim` exposes the running simulation.
- Haptic strength, comfort and frame rate can only be judged on a real headset.

## Making things look and behave real

- `worn(material, { dirt, top, low, flood })` in `src/world/surface.ts` adds wear and floodlight to any standard material.
- `standing(object)` in `src/world/shadows.ts` makes it throw and catch real shadows near the aircraft.
- `mirrors(material)` in `src/world/probe.ts` makes it reflect the surroundings.
- `Solids` in `src/sim/solid.ts` is what nothing may pass through: ask `free(parts)` before placing something, then `add` it.
- A new vehicle: add it to `tools/vehicles.json`, run `node tools/bake_vehicles.mjs <cache-dir>`, and name it in `kit.ts`.

## Adding an airport to the ground kit

1. Add its id, region, latitude, longitude and radius to `tools/airports.json`.
2. `python3 tools/bake_airport.py <cache-dir> <id>` fetches the layout from OpenStreetMap and writes
   `public/scenery/<region>/fields/<id>.json`.
3. Add its runway to `AIRPORTS` in `src/sim/places.ts`.
4. `npx vitest run tests/field.test.ts tests/ground.test.ts`: routes from the stands to the runway and back are checked, and an
   A320, a Cessna and an F-22 taxi there by themselves.

`src/world/airfield/` turns the layout into ground, paint, lights, signs, buildings, aircraft, bridges and traffic.
