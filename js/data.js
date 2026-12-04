// Loads and indexes the bundled airport and aircraft data.
let airports = new Map();
let aircraft = [];

export async function loadData() {
  const [apRes, acRes] = await Promise.all([
    fetch('data/airports.json'),
    fetch('data/aircraft.json'),
  ]);
  if (!apRes.ok || !acRes.ok) throw new Error('data fetch failed');
  const apList = await apRes.json();
  aircraft = await acRes.json();
  airports = new Map(apList.map(a => [a.icao, a]));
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
  return { id: ap.icao, type: 'AIRPORT', lat: ap.lat, lon: ap.lon, name: ap.name, elev: ap.elev, alt: null };
}
