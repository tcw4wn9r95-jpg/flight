// Parsers for route strings and uploaded flight files.
import { getAirport, nearestAirport, navaidWaypoint } from './data.js';
import { thinTo, FT_PER_M } from './geo.js';

const FILLER = new Set(['DCT', 'SID', 'STAR', 'DEP', 'ARR', 'VIA', 'TO', 'THEN']);
const ICAO = /^[A-Z]{4}$/;
const COORD = /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/;
const AIRWAY = /^[A-Z]{1,2}\d{1,4}[A-Z]?$/; // e.g. UL607, enroute airway designators

// Parse a pasted route into waypoints. Unknown named fixes are collected in `skipped`.
export function parseRouteString(text) {
  const tokens = (text || '').toUpperCase().split(/[\s]+/).map(t => t.trim()).filter(Boolean);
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

// --- file imports -> raw track of {lat,lon,alt(ft)|null} ---
export function parseFile(name, text) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (ext === 'kml') return fromKml(text);
  if (ext === 'gpx') return fromGpx(text);
  return fromCsv(text); // csv / txt
}

function fromKml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const pts = [];
  // gx:Track coords: "lon lat alt"
  doc.querySelectorAll('coord, gx\\:coord').forEach(el => {
    const [lon, lat, alt] = el.textContent.trim().split(/\s+/).map(Number);
    if (Number.isFinite(lat) && Number.isFinite(lon)) pts.push(mk(lat, lon, alt));
  });
  // <coordinates> tuples: "lon,lat,alt lon,lat,alt"
  doc.querySelectorAll('coordinates').forEach(el => {
    el.textContent.trim().split(/\s+/).forEach(tuple => {
      const [lon, lat, alt] = tuple.split(',').map(Number);
      if (Number.isFinite(lat) && Number.isFinite(lon)) pts.push(mk(lat, lon, alt));
    });
  });
  return pts;
}

function fromGpx(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const pts = [];
  const pick = sel => {
    doc.querySelectorAll(sel).forEach(el => {
      const lat = Number(el.getAttribute('lat')), lon = Number(el.getAttribute('lon'));
      const eleEl = el.querySelector('ele');
      const alt = eleEl ? Number(eleEl.textContent) * FT_PER_M : null; // GPX ele is metres
      if (Number.isFinite(lat) && Number.isFinite(lon)) pts.push({ lat, lon, alt: Number.isFinite(alt) ? alt : null });
    });
  };
  pick('trkpt');
  if (!pts.length) pick('rtept');
  if (!pts.length) pick('wpt');
  return pts;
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
    if (posI >= 0 && c[posI]) {
      [lat, lon] = c[posI].replace(/"/g, '').split(',').map(Number);
    } else if (latI >= 0 && lonI >= 0) {
      lat = Number(c[latI]); lon = Number(c[lonI]);
    }
    const alt = altI >= 0 ? Number(String(c[altI]).replace(/[^\d.-]/g, '')) : null;
    if (Number.isFinite(lat) && Number.isFinite(lon)) pts.push({ lat, lon, alt: Number.isFinite(alt) ? alt : null });
  }
  return pts;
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
  if (track.length < 2) return { waypoints: [], note: 'Not enough points in the file.' };
  const thinned = thinTo(track, maxEnroute + 2);
  const wps = [];
  let n = 1;
  thinned.forEach((p, i) => {
    const endpoint = i === 0 || i === thinned.length - 1;
    const near = endpoint ? nearestAirport(p.lat, p.lon, 5) : null;
    if (near) {
      wps.push(apWp(near));
    } else {
      wps.push({
        id: 'WP' + pad(n++), type: 'USER WAYPOINT',
        lat: round5(p.lat), lon: round5(p.lon), name: 'User waypoint',
        elev: null, alt: p.alt != null ? Math.round(p.alt) : null,
      });
    }
  });
  return { waypoints: wps, note: `${track.length} points thinned to ${wps.length}.` };
}

function apWp(ap) {
  return { id: ap.icao, type: 'AIRPORT', lat: ap.lat, lon: ap.lon, name: ap.name, elev: ap.elev, rwy: ap.rwy ?? null, alt: null };
}
function mk(lat, lon, altMetres) {
  return { lat, lon, alt: Number.isFinite(altMetres) && altMetres ? altMetres * FT_PER_M : null };
}
const pad = n => String(n).padStart(2, '0');
const round5 = v => Math.round(v * 1e5) / 1e5;
