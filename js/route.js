// VOR-to-VOR auto-router. No airway connectivity data needed: it builds a graph
// of VORs near the great circle and finds the shortest chain through them. A uniform
// per-leg cap makes the number of VORs scale with distance (airway-like spacing).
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

// Shortest chain through `cand` from origin (index 0) to dest (last), every leg <= cap.
// The direct origin->dest edge is forbidden so the path must pass through VORs.
function shortestChain(pts, cap) {
  const n = pts.length, GOAL = n - 1;
  const dist = new Array(n).fill(Infinity), prev = new Array(n).fill(-1), done = new Array(n).fill(false);
  dist[0] = 0;
  for (let it = 0; it < n; it++) {
    let u = -1, best = Infinity;
    for (let i = 0; i < n; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
    if (u === -1 || u === GOAL) break;
    done[u] = true;
    for (let v = 1; v < n; v++) {
      if (done[v] || v === u) continue;
      if (u === 0 && v === GOAL) continue;
      const w = distanceNm(pts[u], pts[v]);
      if (w > cap) continue;
      if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = u; }
    }
  }
  if (dist[GOAL] === Infinity) return null;
  const path = [];
  for (let c = GOAL; c !== -1; c = prev[c]) path.push(c);
  path.reverse();
  return path.filter(i => i !== 0 && i !== GOAL).map(i => {
    const v = pts[i];
    return { id: v.id, type: v.type, lat: v.lat, lon: v.lon, name: v.name, elev: null, alt: null };
  });
}

export function autoRouteVor(origin, dest, opts = {}) {
  const corridor = opts.corridorNm ?? 120;
  const total = distanceNm(origin, dest);
  if (total < 25) return [];

  let cand = [];
  for (const v of getNavaidList()) {
    if (v.t !== 'VOR') continue;
    const p = { lat: v.lat, lon: v.lon };
    const xt = Math.abs(crossTrackNm(origin, dest, p));
    if (xt > corridor) continue;
    const at = alongTrackNm(origin, dest, p);
    if (at < -60 || at > total + 60) continue;
    if (distanceNm(origin, p) < 10 || distanceNm(dest, p) < 10) continue;
    cand.push({ id: v.id, type: v.t, lat: v.lat, lon: v.lon, name: v.name, _xt: xt });
  }
  if (!cand.length) return [];
  if (cand.length > 1000) { cand.sort((a, b) => a._xt - b._xt); cand = cand.slice(0, 1000); }

  // Small cap first (many VORs, airway-like); relax only if no chain connects.
  const pts = [origin, ...cand, dest];
  for (const cap of [110, 160, 230, 330, 460]) {
    const mid = shortestChain(pts, cap);
    if (mid) return mid;
  }
  return [];
}
