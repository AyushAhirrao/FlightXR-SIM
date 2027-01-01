# Data and asset credits

| What | Source | Licence |
| --- | --- | --- |
| Aerial photography | USGS National Map, NAIP Plus | Public domain |
| Elevation | Terrain Tiles on AWS (Mapzen / Tilezen; USGS 3DEP, SRTM, ETOPO1) | Open data, see [attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) |
| Building footprints | © OpenStreetMap contributors | [ODbL](https://www.openstreetmap.org/copyright) |
| Satellite photography, Mumbai | Contains modified Copernicus Sentinel-2 data 2025, via [Earth Search](https://earth-search.aws.element84.com/v1) | [Free and open](https://sentinels.copernicus.eu/web/sentinel/terms-conditions) |
| Runways, roads, water, Mumbai | © OpenStreetMap contributors | [ODbL](https://www.openstreetmap.org/copyright) |
| Ground beyond the detailed regions | [Sentinel-2 cloudless](https://s2maps.eu) by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016 & 2017), streamed while flying | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Real weather | [Open-Meteo](https://open-meteo.com/), asked once per flight | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), free for non-commercial use |
| Taxiways, stands, jet bridges, terminals, hangars | © OpenStreetMap contributors, `tools/bake_airport.py` | [ODbL](https://www.openstreetmap.org/copyright) |
| Runway data | [OurAirports](https://ourairports.com/data/) | Public domain |
| Sky, asphalt, leather, vinyl, carpet, grass textures, tree scans | [Poly Haven](https://polyhaven.com) | CC0 |
| Texture transcoder | [Basis Universal](https://github.com/BinomialLLC/basis_universal) | Apache 2.0 |
| Cars, trucks, buses and airport vehicles | [Mint](https://mint.gg/free-3d-models), list in `tools/vehicles.json`; reduced and packed by `tools/bake_vehicles.mjs` | CC0 |
| Hand models | [WebXR Input Profiles](https://github.com/immersive-web/webxr-input-profiles) | MIT |
| Copilots | [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) avatars Pilot_Female_01 and Pilot_Male_01, reduced; © 2020 Microsoft | MIT, see `public/crew/LICENSE` |
| Clouds | cut out of the sky panorama above, `tools/bake_clouds.py` | CC0 |
| City lights | [NASA Black Marble](https://earthobservatory.nasa.gov/features/NightLights) (VIIRS), via NASA GIBS | Public domain |
| Radio beacons | [OurAirports](https://ourairports.com/data/) | Public domain |
| Aerodynamic tables | [JSBSim](https://github.com/JSBSim-Team/jsbsim) `c172p`, `prop_75in2f` | LGPL 2.1 |
| Performance targets | Cessna 172S Information Manual; USAF F-22 fact sheet; published A320 dimensions, weights and limits | figures only |

## Sound

`public/audio/bank.bin` holds excerpts of these recordings. They were cut, filtered, levelled and looped
(`tools/bake_audio.py`). Because two of the licences require it, **the sound bank as a whole is shared under
[CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) / [4.0](https://creativecommons.org/licenses/by-sa/4.0)**, not
under the MIT licence of the code.

| Used for | Recording | Author | Licence |
|---|---|---|---|
| Cessna, inside and engine start | [Saab Safir](https://commons.wikimedia.org/wiki/File:Saab_Saphir,_starten,_opstijgen_en_vliegen_-_SoundCloud_-_Beeld_en_Geluid.ogg) | Beeld en Geluid | CC BY-SA 3.0 |
| Cessna, outside | [Cessna 172 landing](https://commons.wikimedia.org/wiki/File:Groningen_Airport_Eelde,_landen_van_een_Cessna_172_-_SoundCloud_-_Beeld_en_Geluid.ogg) | Beeld en Geluid | CC BY-SA 3.0 |
| A320 cabin, idle, roll-out | [Boeing 737](https://commons.wikimedia.org/wiki/File:Boeing_737,_vliegen,_landen,_taxi%C3%ABn_en_motoren_afzetten_-_SoundCloud_-_Beeld_en_Geluid.ogg) | Beeld en Geluid | CC BY-SA 3.0 |
| A320 take-off thrust, inside | [Cessna Citation](https://commons.wikimedia.org/wiki/File:Cessna_Citation_-_SoundCloud_-_Beeld_en_Geluid.ogg) | Beeld en Geluid | CC BY-SA 3.0 |
| A320 outside, reverse thrust | [Airbus A320 take-off](https://commons.wikimedia.org/wiki/File:Start_einer_Airbus_A320_(Air_Berlin).oga) | Huhu Uet | CC BY 3.0 |
| F-22 | [Saab J 35 Draken](https://commons.wikimedia.org/wiki/File:WWS_SaabJ35DDrakenstartengineandtaxiing.ogg) | Work With Sounds / Torsten Nilsson | CC BY 4.0 |
| Spoken calls | [Piper](https://github.com/OHF-Voice/piper1-gpl) voices "ljspeech" and "norman" | Bryce Beattie | trained on public-domain speech |

Everything else in the bank (switches, chimes, tyres, warnings, afterburner) is synthesised by the same script. No recording of
a real F-22 or of Airbus or Honeywell warning voices is included.

The F-22 is original geometry built from published dimensions and checked against photographs. Its real aerodynamic data
is not public: the flight model uses textbook methods. The cockpit was checked against public-domain US Air Force
photographs of the F-22A and YF-22 on Wikimedia Commons; none is included here. Switch labels and markings are partly invented.

There is no open aerial photography of Mumbai. The ground there is a 10 m satellite photo with roads, runways and
buildings drawn on it from OpenStreetMap, and most building heights are estimates. The ILS frequency at Mumbai
is not shown. Routes are made by the simulator and are not real procedures; nothing here is for real navigation.

The A320 is original geometry. Its cockpit and overhead panel follow photographs published under Creative Commons licences
(none is included here). The airline, titles and registration are invented.

The panel layout was measured from a photograph of a 172SP. No photograph of a cockpit is included in this repository.
The project is not affiliated with Textron Aviation, Airbus, Lockheed Martin or the U.S. Air Force. Not for real-world navigation or training.
