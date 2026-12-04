// Loads and indexes the bundled airport, navaid and aircraft data.
let airports = new Map();
let navaids = new Map(); // ident -> array (idents repeat worldwide)
let aircraft = [];

export async function loadData() {
  const [apRes, acRes, nvRes] = await Promise.all([
    fetch('data/airports.json'),
    fetch('data/aircraft.json'),
    fetch('data/navaids.json'),
  ]);
  if (!apRes.ok || !acRes.ok || !nvRes.ok) throw new Error('data fetch failed');
  const apList = await apRes.json();
  aircraft = await acRes.json();
  airports = new Map(apList.map(a => [a.icao, a]));
  navaids = new Map();
  for (const n of await nvRes.json()) {
    if (!navaids.has(n.id)) navaids.set(n.id, []);
    navaids.get(n.id).push(n);
  }
}

// Resolve a navaid ident to a waypoint. When the ident repeats, pick the one
// nearest the reference point {lat,lon} so pasted routes snap sensibly.
export function navaidWaypoint(ident, ref) {
  const list = navaids.get((ident || '').trim().toUpperCase());
  if (!list || !list.length) return null;
  let pick = list[0];
  if (ref && list.length > 1) {
    let bestD = Infinity;
    for (const n of list) {
      const dLat = ref.lat - n.lat, dLon = (ref.lon - n.lon) * Math.cos(ref.lat * Math.PI / 180);
      const d = dLat * dLat + dLon * dLon;
      if (d < bestD) { bestD = d; pick = n; }
    }
  }
  return { id: pick.id, type: pick.t, lat: pick.lat, lon: pick.lon, name: pick.name, elev: null, alt: null };
}

export function getAirport(icao) {
  return airports.get((icao || '').trim().toUpperCase()) || null;
}

// Nearest airport to a coordinate within maxNm, or null. Linear scan (dataset is small).
export function nearestAirport(lat, lon, maxNm) {
  let best = null, bestD = Infinity;
  for (const a of airports.values()) {
    const dLat = lat - a.lat, dLon = (lon - a.lon) * Math.cos(lat * Math.PI / 180);
    const d = Math.sqrt(dLat * dLat + dLon * dLon) * 60; // rough nm
    if (d < bestD) { bestD = d; best = a; }
  }
  return bestD <= maxNm ? best : null;
}

export function listAircraft() { return aircraft; }
export function getAircraft(id) { return aircraft.find(a => a.id === id) || null; }

// Make a waypoint object from an ICAO code (airport) if known.
export function airportWaypoint(icao) {
  const ap = getAirport(icao);
  if (!ap) return null;
  return { id: ap.icao, type: 'AIRPORT', lat: ap.lat, lon: ap.lon, name: ap.name, elev: ap.elev, rwy: ap.rwy ?? null, alt: null };
}
