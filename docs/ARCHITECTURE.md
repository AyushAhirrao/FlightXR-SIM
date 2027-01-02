# Architecture

```
src/
  sim/       Flight dynamics, no rendering. flight.ts (rigid body, engine, gear, ILS), c172.ts (aircraft data), tables.ts
  world/     terrain.ts (real terrain + water), scenery.ts (buildings, trees, runway, lights), world.ts (sky, light)
  cockpit/   layout.ts   control and panel geometry shared by meshes and input
             airframe.ts exterior and cabin shell   cabin.ts interior   instruments.ts gauges and displays
             hands.ts    merge.ts (draw-call reduction)   aircraft.ts (assembly, animation)
  input/     XR controllers, grabbing, haptics, keyboard
  audio/     Sound bank and mixer: recorded loops driven by the flight state, speech, tower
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

### A320 (`sim/a320.ts`, `sim/systems.ts`)

`Airliner` extends `Flight` like the F-22. `laws()` turns the stick (or the autopilot) into pitch and roll rates and applies
the protections. `Systems` holds every switch; lights on the panel are derived from it (`light()`), never stored. The
overhead panel (`cockpit/overhead.ts`) is a table of items in millimetres: add a line there and an id in `SwitchId` for a
new switch. Legends share one canvas that is redrawn only when `sys.rev` changes. `tests/a320.test.ts` flies a take-off,
cruise, each protection, one engine out, an autopilot climb, an automatic landing and a cold start.

## World

- **0-2 km**: 32 m elevation grid, 1 m photo (0.5 m over the airfield).
- **2-8 km**: 64 m grid, about 5 m photo (1 m under the final approach).
- **8-41 km** (`world/outer.ts`): 5 km tiles on a 64 m grid. A tile uses every 1st, 2nd, 4th or 8th grid point depending on
  distance, with a skirt to hide cracks. A 27 m base photo covers everything; 5 m photos fade in for tiles within a few
  kilometres of the aircraft, or of where it will be in five seconds, and are freed behind it.

Water is a mask in the terrain shader, not a separate plane. `heightAt()` uses the same triangles as the full mesh.

Rebuild (needs Pillow and numpy; `<cache>` keeps the downloads):

```sh
python3 tools/bake_scenery.py <cache>      # 16 km square, trees, buildings; photos go to <cache>/sheets
node tools/encode_ktx2.mjs <cache>/sheets/field.webp public/scenery/ksba/field.ktx2 235
node tools/encode_ktx2.mjs <cache>/sheets/approach.webp public/scenery/ksba/approach.ktx2 235
node tools/encode_ktx2.mjs <cache>/sheets/near.webp public/scenery/ksba/near_l.ktx2 230 0,0,2048,4096
node tools/encode_ktx2.mjs <cache>/sheets/near.webp public/scenery/ksba/near_r.ktx2 230 2048,0,4096,4096
node tools/encode_ktx2.mjs <cache>/sheets/mid.webp public/scenery/ksba/mid.ktx2 225 "" 3072x3072
node tools/encode_ktx2.mjs <cache>/sheets/far.webp public/scenery/ksba/far.ktx2 220 "" 3072x3072
python3 tools/bake_tiles.py <cache> && node tools/encode_ktx2.mjs <cache>
```

### Regions and airports

`sim/places.ts` lists airports. A region is one square of scenery (`public/scenery/<region>`) in the frame of its main
runway; other runways have a position and rotation in it. `RWY` is the runway in use and is updated in place by
`useAirport()`. Changing region reloads the page.

The Santa Barbara region continues down the coast: `public/scenery/ksba/ext` is a second square of 123 km that touches the
first one, with its own heights, base picture, tiles, and sharp ground and buildings for each airport. `world.extend()` loads
it in the background, or behind the start page when a flight starts there. Rebuild it with
`python3 tools/bake_corridor.py <cache>` and `node tools/encode_ktx2.mjs <cache> --corridor`; airports are listed in
`tools/corridor_airports.json`. `tools/bake_charts.py` makes the planner's maps.

**Far from the origin** 32-bit numbers are too coarse. The scene is shifted so the aircraft stays near zero (`origin` in
`terrain.ts`), and meshes out there keep their vertices relative to their own position. Shaders that need region coordinates
add `uOrigin`.

### Flight plans, autopilot and copilot

- `sim/route.ts`: aircraft figures and `makePlan()`: departure, VOR stations on the way, a downwind and base leg if needed, and
  the final approach, with altitude and speed for every point.
- `sim/autoflight.ts`: `navigate()` gives track, altitude and speed; the A320 takes them as its NAV and PATH modes, the Cessna
  and the F-22 are flown through stick, throttle and trim. Also take-off, landing, and skipping ahead.
- `sim/copilot.ts`: decides what is said and done, without graphics or sound. `cockpit/crew.ts` is the figure.
- `tests/route.test.ts` flies whole trips from runway to runway. `LOG=1` prints them.

### Start page and tablet

`ui/home.ts` is the start page, `cockpit/efb.ts` the tablet. Both use `ui/chart.ts` (map) and `ui/lessons.ts` (flight school).

Mumbai is baked by `PLACE=mumbai python tools/bake_mumbai.py <cache>` (also needs rasterio) from Sentinel-2 and
OpenStreetMap, then compressed with `PLACE=mumbai node tools/encode_ktx2.mjs <cache> --region`.

Never read data back through a canvas: some browsers (Brave) alter the pixels on purpose.

## Shell shader

Windows, seals, stripes, rivets and door lines are signed-distance shapes in `airframe.ts`. The same function cuts the
skin, the liner and the glass, so openings always line up.

## Depth

One depth range cannot hold a yoke at 8 cm and a ridge at 60 km. `world/depth.ts` gives our own aircraft the front quarter of the
depth buffer and the world the rest, with a near limit that grows with height. Everything that belongs to the aircraft must be
passed to `ownDepth()`; shaders of our own need `#include <own_depth>` after `gl_Position`. Flat things on tarmac use the
polygon offset `ON_TARMAC`, and a new kind of pavement needs a place in `LAYER` (`world/airfield/ground.ts`).

## Clouds

`tools/bake_clouds.mjs` renders four volumes from 8 sides and 3 heights, each with light from above, right and left
(`clouds.webp`), and writes where the puffs for flying through them are (`clouds.json`). `world/clouds.ts` mixes the views and the
lights for the present sun.

## Tower and traffic

`sim/tower.ts` hands out the runway. `GroundOps` asks for the player, `airfield/traffic.ts` for the others, `runwayUse()` in
`main.ts` tells it what the player does on the runway and in the air. `Field.holdsOn()` finds the holding points of a route.

## Lighting

An HDR photo of a sky lights the outside by day. The cabin uses its own small environment (daylight at
window height, dark floor). `material.envMapIntensity` only works on a material's own `envMap`, so `main.ts` assigns it.

## Performance

Static parts merge per material (`userData.dyn` marks moving nodes). At most one display canvas uploads per frame.
Standalone headsets get 1024 shadow maps, fewer streamed tiles and shorter detail distances (`LOW_MEMORY`). Shadow cameras
only see meshes on the `CAST_CABIN` and `CAST_GROUND` layers.

Sun shadows use two maps (`world/shadows.ts`): a tight one for the cabin and a wide one for the aircraft's shadow on the
ground. Both are fixed to the aircraft, so on frames where a headset skips redrawing them they still move with it.

## Sharp screens in the headset
`src/xr/panes.ts` gives the tablet and the displays to the headset as WebXR quad layers behind the 3D picture. Their meshes
turn into holes (no colour, no opacity), so everything in front still covers them. Anything transparent drawn over a screen
must leave the opacity alone: use `onlyLight` for reflections. `src/xr/quality.ts` adjusts picture size and edge blur.
