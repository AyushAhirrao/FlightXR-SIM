# Roadmap

## Now (v0.x)
- [x] 6-DoF flight model, Cessna-class aircraft, runway 36 with ILS and PAPI
- [x] Grabbable cockpit controls with haptics
- [x] Two-handed yoke
- [x] Real terrain, imagery and buildings for one airport (KSBA)
- [x] Flight model validated against the 172S handbook
- [ ] Measure and tune frame rate on Quest 2 / 3
- [x] Compressed (KTX2) ground textures
- [x] Streamed terrain tiles
- [ ] Recorded engine sound
- [ ] Turn on TypeScript `strict`; (only `Sound` still has an index signature)
- [ ] Hand-tracking support (pinch to grab)

## Next
- [x] Second and third aircraft (F-22, A320)
- [ ] Aircraft as data files; add a twin and a jet trainer
- [ ] Optional JSBSim backend (WASM) for higher-fidelity dynamics
- [ ] Engine management: magnetos, carb heat, failures (mixture is done)
- [x] Autopilot (heading, altitude, ILS approach coupling), A320
- [ ] Checklists and flight instructor mode

## Real world
- [ ] Real airports from OurAirports (runways, frequencies, elevation)
- [ ] Stream terrain and imagery by tile, for flights beyond Santa Barbara
- [ ] Live weather (METAR / TAF): wind, visibility, cloud base, pressure
- [ ] Real-time traffic (ADS-B) and ATC voice
- [ ] Navigation database: VORs, NDBs, airways, approaches
- [ ] Moving map and flight-plan loading

## Platform
- [ ] Settings menu in VR (units, difficulty, comfort)
- [ ] Replay and flight logging
- [ ] Performance: instancing, LOD, foveation
- [ ] PWA for offline use on Quest
