# Infinite Flight Planner

A browser flight planner for the game Infinite Flight. Build a route, edit it on a map,
and download a `.fpl` you can import into IF. Static site, no backend, runs entirely in the
browser so it hosts on GitHub Pages.

## Features

- **Three ways in:** origin/destination by ICAO, IATA, city, or airport name with
  type-ahead search (plus optional Via points), paste a route string (FlightAware / SimBrief
  / SkyVector), or upload a real flight (KML, GPX, CSV track, or a `.fpl` plan).
- **Map:** great-circle route on Leaflet / OpenStreetMap. Drag a marker to move it, tap the
  map to add a point.
- **Editing:** reorder, delete, and set a per-waypoint altitude. Add points by ICAO or
  `LAT,LON`.
- **Aircraft:** pick a type for a suggested cruise level, climb/descent rates, step-climb and
  short-leg notes, a rough ETE, an estimated trip fuel, and range + runway-length warnings.
  "Suggest altitudes" fills a climb/cruise/descent profile across the route.
- **Navaids:** pasted routes and the Via/add fields resolve VOR/NDB idents as well as
  airports and `LAT,LON`; repeated idents snap to the one nearest the route.
- **VOR auto-route:** "Route via VORs" rebuilds the leg as a chain of real VORs that hugs the
  great circle, simulating airway-style navigation with no paid data. It won't print real
  published airway names (that needs licensed navdata).
- **Export:** download a Garmin `.fpl` (with altitudes encoded as `<elevation>` in metres,
  which is where IF reads them) and copy a pasteable route string.
- **Save/load:** keep plans in the browser (localStorage, per-browser).

## How to use

1. Enter a route (try `ELLX` to `EBCI`), pick an aircraft, press **Plot route**.
2. Press **Suggest altitudes** if you want the ALT column filled, then tweak any waypoint.
3. Press **Download .fpl**, save to your phone's Files app.
4. In Infinite Flight, open the map's flight-plan view and import the file.

## Run it

Static host. For GitHub Pages this repo deploys via GitHub Actions
(`.github/workflows/deploy.yml`) on every push to `main`; the Pages source must be set to
**GitHub Actions** in Settings &rarr; Pages. Served at
`https://<user>.github.io/flight/`.

Locally: `python3 -m http.server` from the repo root, open `http://localhost:8000`.
(The `fetch` and ES-module loading need a server; opening `index.html` directly will not work.)

## Structure

```
index.html            markup + CDN Leaflet
css/style.css         styles
js/app.js             UI wiring, state, editor, map
js/geo.js             great-circle math, track simplification
js/data.js            airport/aircraft load and lookup
js/parse.js           route-string, KML, GPX, CSV parsing
js/fpl.js             Garmin/IF .fpl generator, route string
js/recommend.js       altitude autofill and sanity checks
js/store.js           localStorage save/load
data/airports.json    OurAirports, medium+large (4,909)
data/aircraft.json    starter performance profiles (approximate)
.github/workflows/deploy.yml   Pages deploy
```

## Data

- Airports, navaids, runways: [OurAirports](https://ourairports.com/data/), public domain.
  Medium and large airports with a 4-letter ICAO (longest runway merged in), plus VOR/NDB
  navaids. Widen the filter in the build step to add small airports.
- Aircraft numbers in `data/aircraft.json` are **approximate** typical values for guidance,
  not official Infinite Flight performance data. Edit them to match what you fly.

## Known limits

- No real published airways, SIDs, or STARs (those need licensed navdata). Routing is
  great-circle, or a VOR-to-VOR chain via "Route via VORs" that simulates airways.
- Pasted routes resolve ICAO airports, VOR/NDB navaids, and `LAT,LON`. Named RNAV fixes
  (5-letter intersections) and airways aren't in the free database, so they're skipped and listed.
- The `<elevation>`/altitude mapping is the expected IF behaviour but should be confirmed
  against a plan exported from IF; adjust the generator if the ALT column reads differently.
