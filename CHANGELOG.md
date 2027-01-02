# Changelog

Format: [Keep a Changelog](https://keepachangelog.com), versions follow SemVer.

## [Unreleased]
### Added
- A tower that decides who uses the runway, for the player and everybody else. You are cleared only when the runway is really
  free; otherwise you hold short, are told why, and are called when it is your turn. Crossing the runway needs its word too.
- Other flights live a whole day: they stand at a gate, are pushed back, queue at the holding point behind you, take off once you
  are away, come back to land, and park. One that finds the runway occupied goes around. None of them appears or vanishes in view.
- Clouds made from real volumes, seen from the right side from wherever you look and lit from where the sun is at every hour. Near
  and far they keep the same shape. A sky of air and thin ice clouds replaces the photograph with painted clouds.

### Changed
- No black screens: while scenery, runway or aircraft change, bright mist covers the windows and the cockpit stays around you.
- Headset: larger picture, which gives back at most 15% when the headset is too slow, and nothing if that does not help. Sharper ground
  at a slant, detailed aircraft at twice the distance, landing lights visible from miles away by day.
- A little more haze over distant land.

### Fixed
- Steering with the thumbstick moved the throttle as well. The stick now does one thing at a time, a light push changes power
  finely, and a hand on the throttle does not shake it while its thumb steers.
- Runway and taxiways at Los Angeles and elsewhere took turns on top of each other. Every paved surface has its own place now, also
  where taxiways cross. Small airfield lamps no longer sparkle on the horizon by day.
- Pushback through buildings: a stand is used only if aircraft, wings and tug have room all the way. The tug waits at the nose and
  leaves to the side that is free.
- The shadow of an aircraft that was hit, or had moved on, stayed on the ground.
- Pilots: fingers and thumb lie around stick and yoke, arms reach every control without a stretched wrist, the lady's cap is off in
  the cockpit, and the A320 has a side stick of the real shape.
- The A320 copilot did not steer after touchdown and could end at the edge of the runway.
- The A320 stood still at idle; now it rolls slowly on idle thrust, like the real one.
- Flicker on runways, shores, ridges and the horizon: the cockpit and the world each have a depth range of their own, and paved
  surfaces a fixed order. Markings, lamps, trees and houses fade to their average instead of sparkling far away.
- Landing jets found no turn-off on shorter runways and disappeared.
- The picture froze for seconds when Los Angeles was loaded, also in flight on the way there. Its houses are now built a few
  milliseconds at a time.

## [0.18.0]
### Added
- 28 detailed vehicles: cars in many colours, pickups, taxis, vans, buses, and the machines of the apron (pushback tug, baggage
  trains, belt loader, cargo loader, catering truck, tanker, stairs, ground power). All of them at an airport are one draw call.
- Real roads around every airport: asphalt with lanes, edge lines and centre lines. Traffic follows them from one into the next,
  keeps its distance, gives way at crossings and to aircraft, and passes under runways.
- Collisions: nothing stands in or moves through anything else. Hitting a building, bridge, mast, vehicle or aircraft ends the
  flight; touching it at walking pace only stops you.
- Real shadows from everything near the aircraft: buildings, bridges, masts, parked aircraft and vehicles.
- One wear function for every surface outside: rain streaks, dust, road dirt, uneven gloss, floodlight at night.
- Real time of day: it is night in the game when it is night at the airport, and the light changes during a flight as the sun
  does. Another time can be chosen; it holds until the game is closed and is never saved. `?time=night` in the address works too.
- On ordinary screens a soft glow around bright lights, and slightly darker corners (`?glow=0` turns it off).

### Changed
- Warmer sunlight and cooler shade. Jet bridges have ribbed walls and framed windows.

## [0.17.0]
### Added
- From gate to gate: start at a gate or stand, pushback with tug and engine start, taxi along green lights, line up, and after
  landing taxi in, dock, and see the report. The copilot can taxi for you. Starting on the runway is still possible.
- Airports built from real layouts (OpenStreetMap): every taxiway, holding point, sign, apron, gate, jet bridge, terminal, hangar
  and tower of all 12 airports. `tools/bake_airport.py` makes the layout of any airport in the world.
- Parked aircraft in the colours of eight invented airlines with the same detailed bodies as our own A320 and Cessna, service vehicles, and other flights that taxi, take off and land.
- An endless map: satellite ground with real mountains streams in around the aircraft beyond the detailed regions.
- Real weather of the moment (wind, gusts, clouds, visibility), with an ordinary day as fallback. Grey and misty skies.
- The pilot has a body in uniform (flight suit in the F-22); the arms follow the controllers and hold the controls.
- Cars, vans, buses and trucks on the real roads around each airport and service vehicles on its own roads, with headlights at night.
- Live reflections: paint, glass and metal mirror the real surroundings, photographed again as the aircraft moves. Clouds in
  front of the sun dim its light and throw shadows on the land.
- Tower calls for the seven airports that had none, and ground crew voices.

### Changed
- Runways: clean grooved asphalt or concrete slabs with tyre rubber, shoulders and blast pads instead of a cracked road.
- A320 windows as in photos of the real cockpit: slim posts, crisp corners, thin seals, standby compass on the centre post.
- Calmer, more natural colours; neutral cockpit light; worn, uneven surfaces and a polished coat on aircraft.
- Buildings have walls drawn from their real size: glass fronts, windows, ribbed metal; lit windows at night.
- Airfields are level, and aprons are floodlit at night.

### Fixed
- Hands stay where they were when a controller falls asleep, and follow again once it is steady.
- A320: two window openings overlapped at the top of the corner post.

## [0.16.0]
### Changed
- A320: the wall around the windows is one moulded piece. It swells into the posts and curves back to the glass and its rubber
  seal; no frames are laid on top any more.
- Buttons, keys and small knobs are real raised shapes with soft edges in the A320 and the F-22; they were only painted. Legends
  such as the letters of the flight computer are drawn twice as fine.
- F-22: dark keys with thin index lines around the displays and a keypad with legends; the white blocks are gone.
- The tablet stands upright and nearly parallel to the panel instead of leaning towards the pilot.

### Fixed
- A320: the warning light panels stuck out through the ends of the glareshield.

## [0.15.0]
### Added
- Seven more airports on a larger map: Camarillo, Van Nuys, Burbank, Santa Monica, Long Beach, Orange County (John Wayne)
  and Palmdale. Real runways, aerial photos, buildings and city lights.
- Flight page: a small map with the aircraft, the path and the next point with distance, course and height.
- Soft shadows in corners and under controls, worked out in advance for all three cockpits (`tools/bake_ao.mjs`).
- Metal and glass mirror the real cockpit with its windows and the sky.

### Changed
- Clouds are photographs of real clouds from afar and turn into soft puffs close by. Fewer pixels to draw than before.
- More contrast and colour. Smooth terrain on the cockpit maps. Parts of the cockpits share their corners.
- Messages have a fixed place above the windscreen, outside the view and off the instruments.
- When a headset is too slow, the picture gets a little smaller before the edges get coarse.
- Ground tiles are built when the aircraft comes near and freed behind it.

### Fixed
- A320 landing gear lever stood out of the panel.

## [0.14.0]
### Added
- Mumbai and California can be exchanged during a flight and from the start page without reloading the page or leaving VR,
  with progress shown. Downloads that stall are tried again; if a region cannot be loaded, the flight returns to the last one.
- Everything around the airport is loaded before the start, so the first seconds are smooth.
- Sharp screens for all displays of the A320, both sides, and for the Cessna's dials.

### Changed
- Lighter drawing in headsets: shorter lighting formulas, no work for lamps that are off, no repeated work for scenery that
  does not move. Leaves room for a sharper, steadier picture.
- Printed labels in all cockpits are taller and bolder.

### Fixed
- Aircraft placed on a runway in another direction, such as Los Angeles, started with speed left over from the wind,
  braked hard and tipped onto the tail, again after every restart.
- The flight went on while the start page was open.

## [0.13.0]
### Added
- Sharp screens: the tablet and the main cockpit displays are handed to the headset and shown at its full sharpness, like its
  own menus. Falls back by itself where that is not offered; can be switched off on the start page or in Settings.
- Settings shows pictures per second and picture size in the headset.

### Changed
- The cockpit is drawn first and the sky last, so nothing is computed behind the cockpit. Leaves more room for sharpness.

### Fixed
- Flicker: glass reflections used a texture lookup that some graphics chips resolve at random; Cessna propeller blades jumped
  across the windscreen at low power; clouds were re-sorted all at once; rings blinked on switches as the left hand moved.

## [0.12.0]
### Added
- Time of day: morning, day, evening and night, with stars, moon, lit runways, city lights where they really are, lit
  windows and cockpit flood light.
- Clouds to fly around and through, in patches: surprise, none, some or many. Bumpy inside.
- Knobs work: touch one, hold trigger or grip, and twist. The A320 autopilot knobs take over from the flight plan when
  turned and give back when pressed. Map range, screen brightness, panel light and Cessna trim are knobs as well.
- Right thumbstick picks and works switches from the seat (tablet, Settings: switches or flying). The trigger stays a brake.
- More working switches in the Cessna and the F-22; autopilot button in both.

### Changed
- Sharper picture in the headset: higher resolution, less blur away from the middle, adjusted to what the headset can keep up
  with. Larger, cleaner text on the tablet and all instruments.
- Touching a switch needs a press from the front, shows a ring and the present setting, and is felt when it works. The drawn
  finger stops at the surface.
- The copilot's hands hold stick, yoke and levers properly, lean over to reach, and levers move when the hand is there.

### Fixed
- The tablet's arm no longer runs through the yoke, the side stick or the dashboard, and never crosses the screen.
- Text at the edges of the A320 displays was hidden behind the frame.

## [0.11.0]
### Added
- Flights from one airport to another: Santa Barbara, Oxnard, Los Angeles (LAX) and Santa Ynez on one continuous map with
  streamed aerial photos. No loading screens on the way.
- Start page: flight planner with map, route, fuel and briefing; flight school with pictures; controls.
- A tablet on an arm in every cockpit replaces the floating guide and menu: flight, moving map, checklists, new flight,
  copilot, lessons, settings.
- Autopilot in all three aircraft follows the plan: track, altitude and speed. The A320 also lands by itself.
- Copilot in the Cessna and the A320: a woman, a man, or only a voice. Helps with gear, flaps and calls, or flies the whole trip.
- Speed up time, skip to the next point, or skip to the approach. Weather: calm, breezy, gusty.

### Changed
- N works the autopilot in every aircraft. X and U bring the tablet closer.


## [0.10.2]
### Fixed
- A320: opening the speed brake could trigger automatic full power and speed the aircraft up; it now slows it down.
- A320: with autothrust on, levers beyond CL now give the thrust they are set to, and pulling them to idle switches
  autothrust off. Before, autothrust kept holding the selected speed.
- A320: less thrust at idle in flight, so it slows down better.
- A320: automatic power near the stall (A.FLOOR) is now shown on the displays. A message says when the aircraft is too
  slow for its flaps and lowers its nose by itself.

## [0.10.1]
### Changed
- Glass reflections are live: sky, clouds and sun move across the windows as the aircraft turns and banks. They only add
  light, so the frozen dark outlines of the cockpit are gone.

### Removed
- Juhu and Navi Mumbai airports. Santa Barbara and Mumbai (VABB) remain; Mumbai loads 1.5 MB less.

## [0.10.0]
### Added
- Windscreens and canopies look like glass in all three aircraft: a faint reflection of the cockpit, sky and sun glints,
  and dust that shows up towards the sun (`src/cockpit/glass.ts`). Nothing extra is drawn in flight.

### Changed
- F-22 cockpit rebuilt from US Air Force photographs: deep angular glareshield, framed head-up display, control panel with
  keypad and data windows, keys and knobs around every display, switch consoles, moulded throttles, sill rails and an
  ejection seat with yellow handles (`src/cockpit/jetpit.ts`, `src/cockpit/jetart.ts`).

### Fixed
- F-22: blue tint in the shaded parts of the cockpit; a gap behind the headrest.

## [0.9.0]
### Added
- New sound: recorded piston, turbofan and fighter engines blended by engine speed, cabin air, landing gear, wheels on the
  runway slabs, tyres, flap and gear motors, afterburner, stall buffet, switches and levers. Sounds are placed around the
  pilot's head and change outside the aircraft. `O` turns sound off.
- Spoken calls: heights, V1 / rotate, minimums, retard, stall, and ground proximity warnings (sink rate, pull up, terrain,
  gear, flaps, glideslope, bank angle). The tower clears you for take-off and landing.
- A320: working master warning and master caution lights, take-off configuration and overspeed warnings.
- Desktop: slight head movement on the runway, in rough air and in a stall (never in VR).
- `src/sim/alerts.ts`, `src/audio/bank.ts`, `tools/bake_audio.py`.

### Fixed
- A320: rear wall, floor, side ledges and glareshield stuck out through the fuselage; ceiling panels hung across the side
  windows; stray shadow outlines on the roof; a slot beside the autopilot panel showed the outside.
- F-22: opening under the glareshield; side walls crossed the skin in front.
- Cessna: slit between the two instrument panels.
- Cessna: the compass floated above the glareshield; it is now bolted to it, with a proper housing and a curved card.

## [0.8.0]
### Added
- Mumbai region: Chhatrapati Shivaji (VABB, runway 27), Juhu (VAJJ, 08) and Navi Mumbai (VANM, 08) on one map. Choose the
  airport on the start card; in flight the panel sets the next one as destination.
- Flight guide in every cockpit: turns to the page for the current phase, shows live speed, height, pitch and angle of
  attack, and ticks items off. Card in the cockpit, left thumbstick click, U key, or the panel.
- `src/sim/places.ts`: runways with their own position and heading.

### Changed
- A320 flight deck rebuilt: engraved panels with seams, fasteners and contact shadows, framed displays with glass, full
  pedestal with keyboards, radios and engine panel, window frames, shaped seats, ceiling panels.

### Fixed
- Cessna: lowering flaps now raises the nose, as on the real aircraft; it used to dive.
- A320: with the stick released it returns to its flight path and bank after flap changes, gusts and thrust changes. It
  used to keep climbing at about 850 ft/min after the flaps went down.

## [0.7.0]
### Added
- Airbus A320: full flight deck with six displays, autopilot panel, thrust levers with detents and reverse, flap, speed
  brake and gear levers, side sticks on both sides, and an overhead panel with 60 working switches.
- Systems model behind the switches: batteries, generators, APU, ground power, bleed air, fuel pumps, three hydraulic
  circuits, engine start sequence, fire push buttons, exterior lights. Cold and dark start.
- Airbus-style flight laws (g, bank, pitch, angle-of-attack and speed limits), autothrust, and an autopilot with heading,
  altitude, vertical speed, ILS approach and automatic landing. Two separate engines.
- Point at a switch to see its name; trigger or mouse click works it, thumbstick or mouse wheel turns a knob.

## [0.6.0]
### Added
- Swap sides: F-22 stick on the left and throttles on the right, or the right-hand seat in the Cessna. Remembered.
- Outer terrain in 139 streamed tiles: 5 m aerial photos and a 64 m elevation grid over 82 km (was 20 m and 320 m).
- In the F-22 both thumbsticks work throttle and rudder.

### Changed
- Ground photos are GPU-compressed (KTX2). They stay compressed in memory.
- Fewer triangles: simpler small cockpit parts, distance-based terrain and trees, small parts cast no shadow, and no
  ground shadow pass above 260 m.

## [0.5.0]
### Added
- F-22 Raptor, chosen on the start card or from the panel: side stick, throttles with an afterburner step, landing-gear
  handle, four displays and a collimated head-up display that lines up with the outside world in each eye.
- Jet flight model: fly-by-wire with +9 / -3 g and angle-of-attack limits, thrust vectoring, post-stall flight,
  supercruise, afterburner, fuel burn. Tested against public figures.
- Map-edge warning.

### Changed
- `Flight` is split into aircraft-specific aerodynamics and shared ground contact, landing and integration code.

## [0.4.0]
### Added
- Loading bar with percentage; the start buttons appear once the first frames are drawn.
- Pop-up panel on the pilot's right (X): fingertip, point-and-trigger or mouse. Replaces the door tablet.
- Mixture lock, "engine off" prompt, and in-flight restart by enriching the mixture.

### Changed
- Sun shadows: separate cabin and ground maps fixed to the aircraft, smooth filtering instead of noise.
- Larger on-screen text. Panel switches ignore a closed fist and a hand that has just let go of a control.

### Fixed
- Flaps, ailerons, elevator and rudder were drawn moving the wrong way.
- Dashboard trim poking through the side walls, wing showing inside the cabin, wing shadow cut off.

## [0.3.0]
### Added
- Real Santa Barbara (KSBA): USGS aerial imagery and elevation, 3,700 OpenStreetMap buildings, 14,000 trees placed from
  the imagery, ocean, photographic sky, runway 07 with regulation markings, lights and PAPI.
- Cessna 172S cockpit rebuilt from a measured reference photo: 3D needles, avionics stack, twin yokes, padded glareshield.
- Lofted airframe with airfoil wings, control surfaces and parked aircraft. Rigged hands that close around the controls.
- Working mixture and trim wheel, pilot's tablet, terrain map, light turbulence.
- Handbook performance tests and an emulated-Quest interaction test.

### Changed
- Flight model rewritten on JSBSim C172 tables with an engine / propeller torque balance.
- Controllers are read from the XR session every frame.

### Fixed
- A controller that reconnected could be filed under the wrong hand and stop grabbing.
- Re-centring placed the seat about 3 cm off the headset centre.
- The aircraft no longer wanders off the centreline during takeoff.

## [0.2.0]
### Added
- Standalone project: Vite, TypeScript, Vitest, ESLint, Prettier, CI and Pages deploy.
- Two-handed ram's-horn yoke (roll by turning, pitch by push/pull) replacing the single stick.
- Unit tests for the flight model and yoke geometry.
- `?debug` overlay for controller state in VR.

### Changed
- Start screen reduced to two buttons; controls moved to `docs/CONTROLS.md`.

## [0.1.0]
- Initial prototype: flight model, runway with ILS/PAPI, instruments, radar, grabbable controls.
