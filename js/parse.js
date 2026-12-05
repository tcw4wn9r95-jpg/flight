// Parsers for route strings and uploaded flight files.
import { getAirport, nearestAirport, navaidWaypoint } from './data.js';
import { thinTo, FT_PER_M } from './geo.js';

const FILLER = new Set(['DCT', 'SID', 'STAR', 'DEP', 'ARR', 'VIA', 'TO', 'THEN']);
const ICAO = /^[A-Z]{4}$/;
const COORD = /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/;
const AIRWAY = /^[A-Z]{1,2}\d{1,4}[A-Z]?$/;

// Parse a pasted route into waypoints. Unknown named fixes are collected in `skipped`.
export function parseRouteString(text) {
  const tokens = (text || '').toUpperCase().split(/\s+/).map(t => t.trim()).filter(Boolean);
  const waypoints = [];
  const skipped = [];
  let n = 1;
  for (const tok of tokens) {
    const t = tok.replace(/^DCT$/, '');
    if (!t || FILLER.has(t)) continue;
    if (COORD.test(t)) {
      const [lat, lon] = t.split(',').map(Number);
      waypoints.push({ id: 'WP' + pad(n++), type: 'USER WAYPOINT', lat: round5(lat), lon: round5(lon), name: 'User waypoint', elev: null, alt: null });
      continue;
    }
    if (ICAO.test(t)) {
      const ap = getAirport(t);
      if (ap) { waypoints.push(apWp(ap)); continue; }
    }
    const nv = navaidWaypoint(t, waypoints[waypoints.length - 1]);
    if (nv) { waypoints.push(nv); continue; }
    if (AIRWAY.test(t)) { skipped.push(`${t} (airway, needs enroute data)`); continue; }
    skipped.push(`${t} (fix not in free database)`);
  }
  return { waypoints, skipped };
}

// Parse an uploaded file. Returns {track:[{lat,lon,alt}]} for recorded tracks, or
// {waypoints:[...]} for files that already list named points (.fpl, gpx routes).
export function parseFile(name, text) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (ext === 'fpl') return { waypoints: fromFpl(text) };
  if (ext === 'kml') return { track: fromKml(text) };
  if (ext === 'gpx') return fromGpx(text);
  return { track: fromCsv(text) };
}

// localName-based element scan, so namespaced tags (gx:coord, kml:coordinates) still match.
function els(doc, localName) {
  const out = [];
  const all = doc.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) if ((all[i].localName || '').toLowerCase() === localName) out.push(all[i]);
  return out;
}
function childText(el, localName) {
  for (const c of el.children) if ((c.localName || '').toLowerCase() === localName) return c.textContent.trim();
  return '';
}

function fromKml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  // Prefer a gx:Track (the flown path). <gx:coord>lon lat alt</gx:coord>, already ordered.
  const coords = els(doc, 'coord');
  if (coords.length) {
    const pts = [];
    for (const el of coords) {
      const [lon, lat, alt] = el.textContent.trim().split(/\s+/).map(Number);
      if (Number.isFinite(lat) && Number.isFinite(lon)) pts.push(mk(lat, lon, alt));
    }
    return pts;
  }
  // Otherwise a LineString: <coordinates>lon,lat,alt ...</coordinates>. Skip single-tuple
  // Point markers (airport pins) so they don't get mixed into the track.
  const pts = [];
  for (const el of els(doc, 'coordinates')) {
    const tuples = el.textContent.trim().split(/\s+/).filter(Boolean);
    if (tuples.length < 2) continue;
    for (const tuple of tuples) {
      const [lon, lat, alt] = tuple.split(',').map(Number);
      if (Number.isFinite(lat) && Number.isFinite(lon)) pts.push(mk(lat, lon, alt));
    }
  }
  return pts;
}

function fromGpx(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const grab = localName => els(doc, localName).map(el => {
    const lat = Number(el.getAttribute('lat')), lon = Number(el.getAttribute('lon'));
    const eleEl = el.getElementsByTagName('*');
    let alt = null, name = '';
    for (let i = 0; i < eleEl.length; i++) {
      const ln = (eleEl[i].localName || '').toLowerCase();
      if (ln === 'ele') alt = Number(eleEl[i].textContent) * FT_PER_M;
      if (ln === 'name') name = eleEl[i].textContent.trim();
    }
    return { lat, lon, alt: Number.isFinite(alt) ? alt : null, name };
  }).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon));

  const trk = grab('trkpt');
  if (trk.length) return { track: trk.map(p => ({ lat: p.lat, lon: p.lon, alt: p.alt })) };
  // route points / waypoints are already a named list, not a dense track
  let rte = grab('rtept');
  if (!rte.length) rte = grab('wpt');
  if (rte.length) return { waypoints: rte.map((p, i) => namedWp(p, i + 1)) };
  return { track: [] };
}

function fromCsv(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) return [];
  const header = splitCsv(lines[0]).map(h => h.trim().toLowerCase());
  const latI = header.findIndex(h => h === 'latitude' || h === 'lat');
  const lonI = header.findIndex(h => h === 'longitude' || h === 'lon' || h === 'lng');
  const posI = header.findIndex(h => h === 'position');
  const altI = header.findIndex(h => h.includes('altitude') || h === 'alt');
  const pts = [];
  for (let i = 1; i < lines.length; i++) {
    const c = splitCsv(lines[i]);
    let lat, lon;
    if (posI >= 0 && c[posI]) [lat, lon] = c[posI].replace(/"/g, '').split(',').map(Number);
    else if (latI >= 0 && lonI >= 0) { lat = Number(c[latI]); lon = Number(c[lonI]); }
    const alt = altI >= 0 ? Number(String(c[altI]).replace(/[^\d.-]/g, '')) : null;
    if (Number.isFinite(lat) && Number.isFinite(lon)) pts.push({ lat, lon, alt: Number.isFinite(alt) ? alt : null });
  }
  return pts;
}

function fromFpl(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const byId = new Map();
  for (const el of els(doc, 'waypoint')) {
    const id = childText(el, 'identifier');
    const lat = Number(childText(el, 'lat')), lon = Number(childText(el, 'lon'));
    if (!id || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const elevM = childText(el, 'elevation');
    byId.set(id, {
      id, type: childText(el, 'type') || 'USER WAYPOINT', lat, lon,
      name: childText(el, 'comment') || id, elev: null,
      alt: elevM ? Math.round(Number(elevM) * FT_PER_M) : null,
    });
  }
  const order = [];
  for (const el of els(doc, 'route-point')) {
    const id = childText(el, 'waypoint-identifier');
    if (byId.has(id)) order.push({ ...byId.get(id) });
  }
  return order.length ? order : [...byId.values()];
}

function splitCsv(line) {
  const out = []; let cur = '', q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === ',' && !q) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

// Turn a raw track into at most maxEnroute enroute waypoints, snapping endpoints to airports.
export function trackToWaypoints(track, maxEnroute) {
  if (!track || track.length < 2) return { waypoints: [], note: 'No track coordinates found in that file.' };
  const thinned = thinTo(track, maxEnroute + 2);
  const wps = [];
  let n = 1;
  thinned.forEach((p, i) => {
    const endpoint = i === 0 || i === thinned.length - 1;
    const near = endpoint ? nearestAirport(p.lat, p.lon, 5) : null;
    if (near) wps.push(apWp(near));
    else wps.push({ id: 'WP' + pad(n++), type: 'USER WAYPOINT', lat: round5(p.lat), lon: round5(p.lon), name: 'User waypoint', elev: null, alt: p.alt != null ? Math.round(p.alt) : null });
  });
  return { waypoints: wps, note: `${track.length} track points thinned to ${wps.length} waypoints.` };
}

function namedWp(p, n) {
  return { id: (p.name || '').toUpperCase().replace(/\s+/g, '').slice(0, 10) || 'WP' + pad(n), type: 'USER WAYPOINT', lat: round5(p.lat), lon: round5(p.lon), name: p.name || 'User waypoint', elev: null, alt: p.alt != null ? Math.round(p.alt) : null };
}
function apWp(ap) {
  return { id: ap.icao, type: 'AIRPORT', lat: ap.lat, lon: ap.lon, name: ap.name, elev: ap.elev, rwy: ap.rwy ?? null, alt: null };
}
function mk(lat, lon, altMetres) {
  return { lat, lon, alt: Number.isFinite(altMetres) && altMetres ? altMetres * FT_PER_M : null };
}
const pad = n => String(n).padStart(2, '0');
const round5 = v => Math.round(v * 1e5) / 1e5;
