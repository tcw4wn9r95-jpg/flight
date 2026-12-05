// Garmin / Infinite Flight .fpl generation and route-string output.
const M_PER_FT = 0.3048;

function esc(s) {
  return String(s).replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
}

// Infinite Flight resolves AIRPORT by code, but looks up VOR/NDB in its own nav database and
// errors if the identifier isn't there. Emit every non-airport point as a coordinate-based
// USER WAYPOINT so IF always places it by lat/lon. Identifier and name are preserved.
function fplType(w) { return w.type === 'AIRPORT' ? 'AIRPORT' : 'USER WAYPOINT'; }

// Infinite Flight reads altitude from the Garmin <elevation> element, in metres.
export function buildFpl(waypoints) {
  const seen = new Set();
  const table = [];
  for (const w of waypoints) {
    if (seen.has(w.id)) continue;
    seen.add(w.id);
    let block = '    <waypoint>\n' +
      `      <identifier>${esc(w.id)}</identifier>\n` +
      `      <type>${fplType(w)}</type>\n` +
      `      <lat>${w.lat}</lat>\n` +
      `      <lon>${w.lon}</lon>\n` +
      `      <comment>${esc(w.name || '')}</comment>\n`;
    if (w.alt != null) block += `      <elevation>${(w.alt * M_PER_FT).toFixed(1)}</elevation>\n`;
    block += '    </waypoint>';
    table.push(block);
  }
  const points = waypoints.map(w =>
    '    <route-point>\n' +
    `      <waypoint-identifier>${esc(w.id)}</waypoint-identifier>\n` +
    `      <waypoint-type>${fplType(w)}</waypoint-type>\n` +
    '    </route-point>').join('\n');

  const name = `${waypoints[0].id} TO ${waypoints[waypoints.length - 1].id}`;
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<flight-plan xmlns="http://www8.garmin.com/xmlschemas/FlightPlan/v1">\n' +
    `  <created>${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</created>\n` +
    '  <waypoint-table>\n' + table.join('\n') + '\n  </waypoint-table>\n' +
    '  <route>\n' +
    `    <route-name>${esc(name)}</route-name>\n` +
    '    <flight-plan-index>1</flight-plan-index>\n' +
    points + '\n  </route>\n' +
    '</flight-plan>\n';
}

export function routeString(waypoints) {
  return waypoints.map(w => w.id).join(' ');
}
