# Architecture

```
src/
  sim/        Flight dynamics (no rendering). Pure maths on three.js vectors/quaternions.
  world/      Terrain, runway, lights, sky, scenery.
  cockpit/    Aircraft + cockpit meshes, grab geometry (YOKE, THROTTLE, FLAPS), instruments and panel buttons.
  input/      XR controllers, grabbing, haptics, keyboard fallback. Writes only to flight.ctl and input.st.
  audio/      Synthesised engine / wind / stall sound.
  main.ts     Renderer, XR session, main loop, banners.
tests/        Vitest unit tests.
docs/         Documentation.
```

## Data flow per frame

1. `input.update()` reads gamepads, resolves grabs, and writes control surface demands into `flight.ctl`
   (`ail, elev, rud, thr, flaps, trim, brakes`).
2. `flight.step(dt)` integrates the 6-DoF rigid body in 120 Hz sub-steps and publishes telemetry in `flight.tel`.
3. `aircraft.animate()` poses the yoke, throttle, flap lever, control surfaces and propeller from the same state.
4. `instruments` redraw canvas gauges from `flight.tel`.
5. The camera rig is parented to the aircraft, so the cockpit moves with it.

## Flight model

Rigid body in a three.js frame (x right, y up, nose = -z). Aerodynamic coefficients are linear with a smooth stall
blend, plus ground effect, ISA atmosphere and wind. Propeller thrust is power-limited. Landing gear are
spring-damper contacts with tyre friction. Planned: move to data-driven aircraft definitions (see roadmap).

## Yoke interaction

`YOKE` in `cockpit/aircraft.ts` is the single source of truth for geometry. Roll is the angle of each gripping hand
around the column axis, pitch is hand travel along it. With two hands the results are averaged, and the hands are
re-baselined whenever one lets go or joins, so the controls never jump.

## Conventions

- Metric units internally (m, m/s, kg, N). Convert to knots / feet only at the instruments.
- Controls are normalised: surfaces -1..1, throttle 0..1.
- Anything the player can touch is defined by a geometry constant plus a `*Grip()` helper used by both the mesh
  animation and the input code, so visuals and hit-testing cannot drift apart.

## Known technical debt

- `Flight`, `Input` and `Sound` still use an index signature. Replace with explicit fields.
- `strict` is off in `tsconfig.json`. Turn it on module by module.
