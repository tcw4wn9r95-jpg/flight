# Infinite Flight Planner

A browser flight planner for the game Infinite Flight. Enter a route, see it on a map,
and download a `.fpl` file you can import into IF. Static site, no backend, runs entirely
in the browser so it hosts on GitHub Pages.

This is the **Phase 1 scaffold**. See the build plan for the full roadmap.

## What works now

- Enter origin and destination by ICAO code, plus optional `Via` waypoints
  (space-separated ICAO codes or `LAT,LON` points).
- Great-circle route drawn on a Leaflet / OpenStreetMap map.
- Per-leg distance and track, total distance.
- Pick an aircraft for a suggested cruise level, a rough ETE, and a range warning.
- Download a Garmin `.fpl` (the format IF imports) and copy a pasteable route string.

## How to use

1. Open the site, type two ICAO codes (try `ELLX` to `EBCI`), pick an aircraft, press **Plot route**.
2. Press **Download .fpl**, save it to your phone's Files app.
3. In Infinite Flight, open the map's flight-plan view and import the file.

## Run it

Any static host works. For GitHub Pages: push to the default branch, then in
**Settings &rarr; Pages**, set the source to that branch, root folder. It serves at
`https://<user>.github.io/flight/`.

Locally: `python3 -m http.server` from the repo root, then open `http://localhost:8000`.
(The `fetch` calls need a server; opening `index.html` as a file will not load the data.)

## Structure

```
index.html        markup + CDN Leaflet
css/style.css     styles
js/app.js         geo math, map, .fpl generator, UI
data/airports.json  ICAO, name, lat/lon, elevation (OurAirports, medium+large)
data/aircraft.json  starter performance profiles
```

## Data

- Airports: [OurAirports](https://ourairports.com/data/), public domain. Current build
  includes medium and large airports with a 4-letter ICAO (4,909 of them). To add small
  airports, widen the filter in the data build step.
- Aircraft numbers in `data/aircraft.json` are **approximate** typical values for guidance,
  not official Infinite Flight performance data. Edit them to match what you fly.

## Known limits / next up

- The generated `.fpl` carries **no altitudes** yet. IF's `.fpl` can hold them; verify the
  exact field against a plan exported from IF, then add per-waypoint altitude. (Phase 1 follow-up.)
- No real airways, SIDs or STARs. Routing is great-circle through the points you give.
  (Free-tier choice, per the plan.)
- `Via` resolves ICAO airports and raw coordinates only, not named enroute fixes yet. (Phase 2.)
