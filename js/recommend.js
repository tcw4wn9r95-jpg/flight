// Aircraft-based altitude autofill and route sanity checks.
import { distanceNm } from './geo.js';

// Distance (nm) to climb/descend `deltaFt` at `fpm` while moving at `kt`.
function vertDistNm(deltaFt, fpm, kt) {
  if (deltaFt <= 0 || fpm <= 0) return 0;
  const minutes = deltaFt / fpm;
  return (minutes / 60) * kt;
}

// Pick a cruise altitude that fits the distance, capped at the aircraft's planned cruise.
function pickCruise(ac, originElev, destElev, totalNm) {
  let cruise = ac.cruiseAlt;
  const floor = Math.max(originElev, destElev) + 2000;
  while (cruise > floor) {
    const climb = vertDistNm(cruise - originElev, ac.climbFpm, ac.cruiseKt);
    const desc = vertDistNm(cruise - destElev, ac.descentFpm, ac.cruiseKt);
    if (climb + desc <= 0.85 * totalNm) break;
    cruise -= 1000;
  }
  return Math.max(cruise, floor);
}

// Returns waypoints with `alt` filled (ft), plus the cruise used.
export function suggestAltitudes(waypoints, ac) {
  if (!ac || waypoints.length < 2) return { cruise: null };
  const originElev = waypoints[0].elev || 0;
  const destElev = waypoints[waypoints.length - 1].elev || 0;

  // cumulative distance at each waypoint
  const cum = [0];
  for (let i = 1; i < waypoints.length; i++) cum[i] = cum[i - 1] + distanceNm(waypoints[i - 1], waypoints[i]);
  const total = cum[cum.length - 1];
  if (total === 0) return { cruise: null };

  const cruise = pickCruise(ac, originElev, destElev, total);
  const climbDist = vertDistNm(cruise - originElev, ac.climbFpm, ac.cruiseKt);
  const descDist = vertDistNm(cruise - destElev, ac.descentFpm, ac.cruiseKt);
  const toc = climbDist;
  const tod = total - descDist;

  waypoints.forEach((w, i) => {
    if (i === 0) { w.alt = Math.round(originElev); return; }
    if (i === waypoints.length - 1) { w.alt = Math.round(destElev); return; }
    const d = cum[i];
    let alt;
    if (d <= toc && climbDist > 0) alt = originElev + (cruise - originElev) * (d / climbDist);
    else if (d >= tod && descDist > 0) alt = cruise - (cruise - destElev) * ((d - tod) / descDist);
    else alt = cruise;
    w.alt = Math.round(alt / 500) * 500;
  });
  return { cruise };
}

// A short, plain recommendation summary and warnings.
export function recommend(waypoints, ac, totalNm) {
  if (!ac) return { summary: '', warnings: [] };
  const originElev = waypoints[0]?.elev || 0;
  const destElev = waypoints[waypoints.length - 1]?.elev || 0;
  const cruise = pickCruise(ac, originElev, destElev, totalNm);
  const fl = 'FL' + Math.round(cruise / 100);

  const parts = [`${ac.name}: cruise ~${fl}, climb ${ac.climbFpm} fpm, descent ${ac.descentFpm} fpm.`];
  const steps = [];
  if (totalNm > 2500) {
    steps.push(`long leg, plan a step climb toward FL${Math.round(ac.ceiling / 100)} as weight burns off`);
  }
  if (cruise < ac.cruiseAlt) {
    steps.push(`short leg, cruise capped at ${fl} (below the aircraft's ${('FL' + Math.round(ac.cruiseAlt / 100))}) so it fits the distance`);
  }
  if (steps.length) parts.push(steps.join('; ') + '.');

  const warnings = [];
  if (totalNm > ac.rangeNm) warnings.push(`Route ${Math.round(totalNm)} nm exceeds the ${ac.name} range (${ac.rangeNm} nm).`);
  if (waypoints.length >= 2 && waypoints[0].id === waypoints[waypoints.length - 1].id) warnings.push('Origin and destination are the same airport.');
  if (ac.minRunwayFt) {
    const ends = [waypoints[0], waypoints[waypoints.length - 1]];
    for (const e of ends) {
      if (e && e.type === 'AIRPORT' && e.rwy && e.rwy < ac.minRunwayFt)
        warnings.push(`${e.id} longest runway ${e.rwy} ft is short for the ${ac.name} (needs ~${ac.minRunwayFt} ft).`);
    }
  }

  return { summary: parts.join(' '), warnings, cruise };
}

// Rough trip fuel in kg: cruise burn over the time, plus 15% for taxi and reserve.
export function fuelEstimate(ac, totalNm) {
  if (!ac || !ac.fuelKgHr || !totalNm) return null;
  const hrs = totalNm / ac.cruiseKt;
  return Math.round((hrs * ac.fuelKgHr * 1.15) / 100) * 100;
}
