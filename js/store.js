// Save and load plans in the browser (localStorage). Per-browser, clearable.
const KEY = 'ifplanner.plans';

function readAll() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; }
  catch { return {}; }
}
function writeAll(obj) {
  try { localStorage.setItem(KEY, JSON.stringify(obj)); return true; }
  catch { return false; }
}

export function savePlan(name, plan) {
  const all = readAll();
  all[name] = { waypoints: plan.waypoints, aircraftId: plan.aircraftId, savedAt: Date.now() };
  return writeAll(all);
}
export function listPlans() {
  const all = readAll();
  return Object.keys(all).sort((a, b) => (all[b].savedAt || 0) - (all[a].savedAt || 0));
}
export function loadPlan(name) { return readAll()[name] || null; }
export function deletePlan(name) {
  const all = readAll();
  delete all[name];
  return writeAll(all);
}
