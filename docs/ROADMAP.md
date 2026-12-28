# Roadmap

## Now (v0.x)
- [x] 6-DoF flight model, Cessna-class aircraft, runway 36 with ILS and PAPI
- [x] Grabbable cockpit controls with haptics
- [x] Two-handed yoke
- [ ] Turn on TypeScript `strict`; remove the index signatures
- [ ] Hand-tracking support (pinch to grab)

## Next
- [ ] Aircraft as data files; add a twin and a jet trainer
- [ ] Optional JSBSim backend (WASM) for higher-fidelity dynamics
- [ ] Engine management: mixture, carb heat, magnetos, failures
- [ ] Autopilot (heading, altitude, ILS approach coupling)
- [ ] Checklists and flight instructor mode

## Real world
- [ ] Real airports from OurAirports (runways, frequencies, elevation)
- [ ] Real terrain (elevation tiles) and satellite or vector imagery, streamed by tile
- [ ] Live weather (METAR / TAF): wind, visibility, cloud base, pressure
- [ ] Real-time traffic (ADS-B) and ATC voice
- [ ] Navigation database: VORs, NDBs, airways, approaches
- [ ] Moving map and flight-plan loading

## Platform
- [ ] Settings menu in VR (units, difficulty, comfort)
- [ ] Replay and flight logging
- [ ] Performance: instancing, LOD, foveation
- [ ] PWA for offline use on Quest
