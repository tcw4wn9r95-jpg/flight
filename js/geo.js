// Great-circle math and track simplification. All distances in nautical miles.
export const R_NM = 3440.065;
export const toRad = d => d * Math.PI / 180;
export const toDeg = r => r * 180 / Math.PI;
export const FT_PER_M = 3.280839895;

export function distanceNm(a, b) {
  const dLat = toRad(b.lat - a.lat), dLon = toRad(b.lon - a.lon);
  const la1 = toRad(a.lat), la2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R_NM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function initialBearing(a, b) {
  const la1 = toRad(a.lat), la2 = toRad(b.lat), dLon = toRad(b.lon - a.lon);
  const y = Math.sin(dLon) * Math.cos(la2);
  const x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function greatCircle(a, b, segments) {
  const la1 = toRad(a.lat), lo1 = toRad(a.lon), la2 = toRad(b.lat), lo2 = toRad(b.lon);
  const d = 2 * Math.asin(Math.sqrt(
    Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin((lo2 - lo1) / 2) ** 2));
  if (d === 0) return [[a.lat, a.lon]];
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const f = i / segments;
    const A = Math.sin((1 - f) * d) / Math.sin(d);
    const B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(la1) * Math.cos(lo1) + B * Math.cos(la2) * Math.cos(lo2);
    const y = A * Math.cos(la1) * Math.sin(lo1) + B * Math.cos(la2) * Math.sin(lo2);
    const z = A * Math.sin(la1) + B * Math.sin(la2);
    pts.push([toDeg(Math.atan2(z, Math.hypot(x, y))), toDeg(Math.atan2(y, x))]);
  }
  return pts;
}

export function totalDistance(waypoints) {
  let t = 0;
  for (let i = 0; i < waypoints.length - 1; i++) t += distanceNm(waypoints[i], waypoints[i + 1]);
  return t;
}

// Project a point to local nm plane around an origin, for planar distance math.
function project(p, lat0, lon0) {
  return { x: (p.lon - lon0) * Math.cos(toRad(lat0)) * 60, y: (p.lat - lat0) * 60 };
}

function perpDistNm(p, a, b) {
  const A = project(a, a.lat, a.lon), B = project(b, a.lat, a.lon), P = project(p, a.lat, a.lon);
  const dx = B.x - A.x, dy = B.y - A.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(P.x - A.x, P.y - A.y);
  let t = ((P.x - A.x) * dx + (P.y - A.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(P.x - (A.x + t * dx), P.y - (A.y + t * dy));
}

// Douglas-Peucker. points: [{lat,lon,alt?}]. Returns a reduced array keeping endpoints.
export function simplifyTrack(points, toleranceNm) {
  if (points.length <= 2) return points.slice();
  let maxD = -1, idx = 0;
  const first = points[0], last = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const d = perpDistNm(points[i], first, last);
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD > toleranceNm) {
    const left = simplifyTrack(points.slice(0, idx + 1), toleranceNm);
    const right = simplifyTrack(points.slice(idx), toleranceNm);
    return left.slice(0, -1).concat(right);
  }
  return [first, last];
}

// Reduce a track to at most maxPoints by raising tolerance until it fits.
export function thinTo(points, maxPoints) {
  if (points.length <= maxPoints) return points.slice();
  let tol = 0.5;
  let out = simplifyTrack(points, tol);
  let guard = 0;
  while (out.length > maxPoints && guard++ < 40) {
    tol *= 1.6;
    out = simplifyTrack(points, tol);
  }
  return out;
}
