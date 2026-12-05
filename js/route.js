// VOR-to-VOR auto-router. No airway connectivity data needed: it builds a graph
// of VORs near the great circle and finds the shortest chain through them.
import { distanceNm, initialBearing, toRad, R_NM } from './geo.js';
import { getNavaidList } from './data.js';

function crossTrackNm(a, b, p) {
  const d13 = distanceNm(a, p) / R_NM;
  const th13 = toRad(initialBearing(a, p));
  const th12 = toRad(initialBearing(a, b));
  return Math.asin(Math.max(-1, Math.min(1, Math.sin(d13) * Math.sin(th13 - th12)))) * R_NM;
}
function alongTrackNm(a, b, p) {
  const d13 = distanceNm(a, p) / R_NM;
  const xt = crossTrackNm(a, b, p) / R_NM;
  return Math.acos(Math.max(-1, Math.min(1, Math.cos(d13) / Math.cos(xt)))) * R_NM;
}

// Returns intermediate VOR waypoints between origin and dest (not including them),
// or [] if no sensible chain exists in the corridor.
export function autoRouteVor(origin, dest, opts = {}) {
  const corridor = opts.corridorNm ?? 120;
  const maxLeg = opts.maxLegNm ?? 220;
  const total = distanceNm(origin, dest);
  if (total < 25) return []; // too short to bother

  let cand = [];
  for (const v of getNavaidList()) {
    if (v.t !== 'VOR') continue;
    const p = { lat: v.lat, lon: v.lon };
    const xt = Math.abs(crossTrackNm(origin, dest, p));
    if (xt > corridor) continue;
    const at = alongTrackNm(origin, dest, p);
    if (at < -maxLeg || at > total + maxLeg) continue;
    if (distanceNm(origin, p) < 10 || distanceNm(dest, p) < 10) continue;
    cand.push({ id: v.id, type: v.t, lat: v.lat, lon: v.lon, name: v.name, _xt: xt });
  }
  if (!cand.length) return [];
  if (cand.length > 800) { cand.sort((a, b) => a._xt - b._xt); cand = cand.slice(0, 800); }

  // Dijkstra over [origin, ...cand, dest]
  const pts = [origin, ...cand, dest];
  const n = pts.length, GOAL = n - 1;
  const dist = new Array(n).fill(Infinity), prev = new Array(n).fill(-1), done = new Array(n).fill(false);
  dist[0] = 0;
  const legCap = (u, v) => (u === 0 || v === 0 || u === GOAL || v === GOAL) ? maxLeg * 1.5 : maxLeg;

  for (let it = 0; it < n; it++) {
    let u = -1, best = Infinity;
    for (let i = 0; i < n; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
    if (u === -1 || u === GOAL) break;
    done[u] = true;
    for (let v = 1; v < n; v++) {
      if (done[v] || v === u) continue;
      if (u === 0 && v === GOAL) continue; // forbid direct origin->dest so it routes through VORs
      const w = distanceNm(pts[u], pts[v]);
      if (w > legCap(u, v)) continue;
      if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = u; }
    }
  }
  if (dist[GOAL] === Infinity) return [];

  const path = [];
  for (let c = GOAL; c !== -1; c = prev[c]) path.push(c);
  path.reverse();
  return path.filter(i => i !== 0 && i !== GOAL).map(i => {
    const v = pts[i];
    return { id: v.id, type: v.type, lat: v.lat, lon: v.lon, name: v.name, elev: null, alt: null };
  });
}
