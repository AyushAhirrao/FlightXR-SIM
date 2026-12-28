# SkyForge XR

A realistic flight simulator for WebXR (Meta Quest and other VR headsets) built around **physical cockpit controls**:
a two-handed yoke, throttle quadrant and flap lever that you grab with the controllers, with haptic feedback on every
detent, stop and vibration.

> Status: early development (`v0.2`). One aircraft (Cessna-172-class), one airfield, one flight model. See the
> [roadmap](docs/ROADMAP.md) for where it is going: real-world maps, live weather, more aircraft.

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
| `npm run format`       | Prettier                                     |

Append `?debug` to the URL to show live controller state inside the headset.

## Documentation

- [Controls](docs/CONTROLS.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Development guide](docs/DEVELOPMENT.md)
- [Roadmap](docs/ROADMAP.md)
- [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

## Stack

three.js · TypeScript · Vite · Vitest · ESLint · Prettier · GitHub Actions

## License

MIT, see [LICENSE](LICENSE).
