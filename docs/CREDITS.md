# Data and asset credits

| What | Source | Licence |
| --- | --- | --- |
| Aerial photography | USGS National Map, NAIP Plus | Public domain |
| Elevation | Terrain Tiles on AWS (Mapzen / Tilezen; USGS 3DEP, SRTM, ETOPO1) | Open data, see [attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) |
| Building footprints | © OpenStreetMap contributors | [ODbL](https://www.openstreetmap.org/copyright) |
| Satellite photography, Mumbai | Contains modified Copernicus Sentinel-2 data 2025, via [Earth Search](https://earth-search.aws.element84.com/v1) | [Free and open](https://sentinels.copernicus.eu/web/sentinel/terms-conditions) |
| Runways, roads, water, Mumbai | © OpenStreetMap contributors | [ODbL](https://www.openstreetmap.org/copyright) |
| Runway data | [OurAirports](https://ourairports.com/data/) | Public domain |
| Sky, asphalt, leather, vinyl, carpet, grass textures, tree scans | [Poly Haven](https://polyhaven.com) | CC0 |
| Texture transcoder | [Basis Universal](https://github.com/BinomialLLC/basis_universal) | Apache 2.0 |
| Hand models | [WebXR Input Profiles](https://github.com/immersive-web/webxr-input-profiles) | MIT |
| Aerodynamic tables | [JSBSim](https://github.com/JSBSim-Team/jsbsim) `c172p`, `prop_75in2f` | LGPL 2.1 |
| Performance targets | Cessna 172S Information Manual; USAF F-22 fact sheet; published A320 dimensions, weights and limits | figures only |

The F-22 is original geometry built from published dimensions and checked against photographs. Its real aerodynamic data
and cockpit details are not public: the flight model uses textbook methods, and the cockpit follows published
descriptions. Markings are invented.

There is no open aerial photography of Mumbai. The ground there is a 10 m satellite photo with roads, runways and
buildings drawn on it from OpenStreetMap, and most building heights are estimates. ILS frequencies for the Indian
airports are not shown, and Juhu has no ILS in reality: the guidance there is an aid for this simulator.

The A320 is original geometry. Its cockpit and overhead panel follow photographs published under Creative Commons licences
(none is included here). The airline, titles and registration are invented.

The panel layout was measured from a photograph of a 172SP. No photograph of a cockpit is included in this repository.
The project is not affiliated with Textron Aviation, Airbus, Lockheed Martin or the U.S. Air Force. Not for real-world navigation or training.
