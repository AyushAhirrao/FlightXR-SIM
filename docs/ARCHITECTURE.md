# Architecture

```
src/
  sim/       Flight dynamics, no rendering. flight.ts (rigid body, engine, gear, ILS), c172.ts (aircraft data), tables.ts
  world/     terrain.ts (real terrain + water), scenery.ts (buildings, trees, runway, lights), world.ts (sky, light)
  cockpit/   layout.ts   control and panel geometry shared by meshes and input
             airframe.ts exterior and cabin shell   cabin.ts interior   instruments.ts gauges and displays
             hands.ts    merge.ts (draw-call reduction)   aircraft.ts (assembly, animation)
  input/     XR controllers, grabbing, haptics, keyboard
  audio/     Synthesised engine, wind, stall horn
tools/       bake_scenery.py (real-world data -> public/scenery), render_tree.html (tree billboards)
tests/       Vitest: handbook performance, handling, yoke geometry. tests/e2e: emulated Quest 3
```

## Frame

`flight.step` → `input.update` (writes `flight.ctl`) → `aircraft.animate` → `world.update` → `instruments.update` → render.

## Frames of reference

World: metres, runway-aligned. Origin = centre of KSBA 07/25, -z = landing direction, +x = right, y = height above sea
level. Body: x right, y up, z aft, origin at the centre of gravity. `fromStation()` converts published aircraft stations.

## Flight model

JSBSim `c172p` coefficient tables (lift with stall hysteresis, drag, flap and ground-effect tables, rate damping).
Shaft speed comes from the torque balance between a piston engine and a fixed-pitch propeller; propwash feeds the tail.
Gear are spring-dampers with a tyre friction circle. `tests/performance.test.ts` checks it against the 172S handbook.

Deliberate departures from reality: propeller left-turning tendency is reduced, and a ground steering assist holds
heading while the rudder is released (`steeringAssist`). Moments of inertia and CG do not change with loading.

### F-22 (`sim/f22.ts`)

`Jet` extends `Flight` and replaces the aerodynamics, engines and controls; ground contact, ILS and integration are shared
(`finish()`). Lift is Polhamus leading-edge-suction theory fading into flat-plate flow, drag a parabolic polar with a
transonic rise. The stick commands rates; each axis is limited by what the tails and the vectoring nozzles can produce.
`tests/f22.test.ts` checks thrust-to-weight, top speed, supercruise, g limits, roll rate, turn rate and post-stall control.

Each aircraft is a `Craft` entry in `main.ts` (flight model, meshes, displays, eye point, grabbable controls). The HUD
(`cockpit/jetpit.ts`) turns every pixel of the glass into a viewing direction, so symbols sit at infinity.

## World

Three nested height grids (4 / 16 / 82 km) with matching aerial photos, plus 0.5 m imagery over the airfield and 1 m
under the final approach. Water is a mask in the terrain shader, not a separate plane. Rebuild with
`python3 tools/bake_scenery.py <cache-dir>`; change the constants at the top for another airport.

## Shell shader

Windows, seals, stripes, rivets and door lines are signed-distance shapes in `airframe.ts`. The same function cuts the
skin, the liner and the glass, so openings always line up.

## Lighting

The sky photo is the backdrop; its HDR version lights the outside. The cabin uses its own small environment (daylight at
window height, dark floor). `material.envMapIntensity` only works on a material's own `envMap`, so `main.ts` assigns it.

## Performance

Static parts merge per material (`userData.dyn` marks moving nodes). At most one display canvas uploads per frame.
Standalone headsets get half-size distant textures, and 1024 shadow maps (`LOW_MEMORY`).

Sun shadows use two maps (`world/shadows.ts`): a tight one for the cabin and a wide one for the aircraft's shadow on the
ground. Both are fixed to the aircraft, so on frames where a headset skips redrawing them they still move with it.
