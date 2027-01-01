# SkyForge XR

A realistic flight simulator for WebXR (Meta Quest and other VR headsets) built around **physical cockpit controls**:
a two-handed yoke, throttle quadrant and flap lever that you grab with the controllers, with haptic feedback on every
detent, stop and vibration.

> Status: early development (`v0.17`). A Cessna 172S, an F-22 Raptor and an Airbus A320 at real airports
> from Santa Barbara to Los Angeles and in Mumbai, from gate to gate with pushback, taxiing and docking, on an endless
> map with real weather, with flight plans, autopilot and a copilot, and with a flight model checked against the handbook. See the [roadmap](docs/ROADMAP.md).

## Quick start

```sh
nvm use            # Node 20+
npm install
npm run dev        # http://localhost:5173 (also on your LAN)
```

Quest over USB: `adb reverse tcp:5173 tcp:5173`, then open `http://localhost:5173` in the Quest Browser
(localhost counts as a secure context for WebXR).

| Script                 | Purpose                                      |
| ---------------------- | -------------------------------------------- |
| `npm run dev`          | Dev server with hot reload                   |
| `npm run build`        | Typecheck + production build into `dist/`    |
| `npm run check`        | Typecheck, lint and tests (what CI runs)     |
| `npm test`             | Unit tests (flight model, cockpit geometry)  |
| `npm run test:xr` | Emulated Quest 3 interaction test |
| `npm run format`       | Prettier                                     |

Append `?debug` to the URL to show live controller state inside the headset.

## Documentation

- [Controls](docs/CONTROLS.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Development guide](docs/DEVELOPMENT.md)
- [Roadmap](docs/ROADMAP.md)
- [Data and asset credits](docs/CREDITS.md)
- [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

## Stack

three.js · TypeScript · Vite · Vitest · ESLint · Prettier · GitHub Actions

## License

Code: MIT, see [LICENSE](LICENSE). Sound bank: CC BY-SA. Data and assets: see [credits](docs/CREDITS.md). Building data © OpenStreetMap
contributors (ODbL).
