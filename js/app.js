'use strict';

// ---- state ----
let airports = new Map();   // ICAO -> {icao,name,lat,lon,elev,iata,muni}
let aircraft = [];
let currentPlan = null;     // { waypoints:[...], legs:[...], totalNm, aircraft }
let map, routeLayer;

const NM_PER_KM = 1 / 1.852;
const R_NM = 3440.065; // earth radius in nautical miles

// ---- geo math ----
const toRad = d => d * Math.PI / 180;
const toDeg = r => r * 180 / Math.PI;

function distanceNm(a, b) {
  const dLat = toRad(b.lat - a.lat), dLon = toRad(b.lon - a.lon);
  const la1 = toRad(a.lat), la2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R_NM * Math.asin(Math.min(1, Math.sqrt(h)));
}

function initialBearing(a, b) {
  const la1 = toRad(a.lat), la2 = toRad(b.lat), dLon = toRad(b.lon - a.lon);
  const y = Math.sin(dLon) * Math.cos(la2);
  const x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

// points along the great circle, for a curved map line
function greatCircle(a, b, segments) {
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

// ---- input resolution ----
// returns {ok, wp} or {ok:false, reason}
function resolveToken(tok, index) {
  const t = tok.trim();
  if (!t) return { ok: false };
  // LAT,LON literal
  if (t.includes(',')) {
    const [latS, lonS] = t.split(',');
    const lat = parseFloat(latS), lon = parseFloat(lonS);
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      return { ok: true, wp: { id: 'WP' + String(index).padStart(2, '0'), type: 'USER WAYPOINT', lat: +lat.toFixed(5), lon: +lon.toFixed(5), name: 'User waypoint' } };
    }
    return { ok: false, reason: `"${t}" is not a valid LAT,LON` };
  }
  // ICAO lookup
  const ap = airports.get(t.toUpperCase());
  if (ap) return { ok: true, wp: { id: ap.icao, type: 'AIRPORT', lat: ap.lat, lon: ap.lon, name: ap.name } };
  return { ok: false, reason: `"${t.toUpperCase()}" not found in the airport database` };
}

// ---- build the plan ----
function buildPlan() {
  const from = document.getElementById('from').value.trim().toUpperCase();
  const to = document.getElementById('to').value.trim().toUpperCase();
  const viaRaw = document.getElementById('via').value.trim();
  const acId = document.getElementById('aircraft').value;

  const msg = document.getElementById('msg');
  msg.className = 'msg';
  msg.textContent = '';

  if (!from || !to) { fail('Enter both a From and a To airport.'); return; }

  const skipped = [];
  const waypoints = [];
  let idx = 1;

  const o = resolveToken(from, idx++);
  if (!o.ok) { fail(o.reason || 'Invalid origin.'); return; }
  waypoints.push(o.wp);

  if (viaRaw) {
    for (const tok of viaRaw.split(/\s+/)) {
      const r = resolveToken(tok, idx);
      if (r.ok) { waypoints.push(r.wp); idx++; }
      else if (r.reason) skipped.push(r.reason);
    }
  }

  const d = resolveToken(to, idx++);
  if (!d.ok) { fail(d.reason || 'Invalid destination.'); return; }
  waypoints.push(d.wp);

  // legs
  const legs = [];
  let total = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i], b = waypoints[i + 1];
    const dist = distanceNm(a, b);
    total += dist;
    legs.push({ from: a.id, to: b.id, nm: dist, track: initialBearing(a, b) });
  }

  const ac = aircraft.find(x => x.id === acId) || null;
  currentPlan = { waypoints, legs, totalNm: total, aircraft: ac };

  renderPanel(skipped);
  drawMap(waypoints);
}

function fail(text) {
  const msg = document.getElementById('msg');
  msg.className = 'msg err';
  msg.textContent = text;
}

// ---- render ----
function renderPanel(skipped) {
  const p = currentPlan;
  document.getElementById('panel').classList.remove('hidden');
  document.getElementById('stat-dist').textContent = Math.round(p.totalNm) + ' nm';
  document.getElementById('stat-legs').textContent = p.legs.length;

  const ac = p.aircraft;
  document.getElementById('stat-alt').textContent = ac ? 'FL' + Math.round(ac.cruiseAlt / 100) : '–';
  if (ac) {
    const hrs = p.totalNm / ac.cruiseKt;
    const h = Math.floor(hrs), m = Math.round((hrs - h) * 60);
    document.getElementById('stat-ete').textContent = `${h}h ${String(m).padStart(2, '0')}m`;
  } else {
    document.getElementById('stat-ete').textContent = '–';
  }

  const warn = document.getElementById('warn');
  const warnings = [...skipped];
  if (ac && p.totalNm > ac.rangeNm) warnings.push(`Route (${Math.round(p.totalNm)} nm) exceeds the ${ac.name} range (${ac.rangeNm} nm).`);
  warn.textContent = warnings.join(' ');

  const tb = document.querySelector('#legs tbody');
  tb.innerHTML = '';
  for (const l of p.legs) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${l.from}</td><td>${l.to}</td><td>${Math.round(l.nm)} nm</td><td>${Math.round(l.track).toString().padStart(3, '0')}°</td>`;
    tb.appendChild(tr);
  }

  document.getElementById('route-str').textContent = p.waypoints.map(w => w.id).join(' ');
}

function drawMap(waypoints) {
  if (!map) {
    map = L.map('map', { worldCopyJump: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18, attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);
  }
  if (routeLayer) routeLayer.remove();
  routeLayer = L.layerGroup().addTo(map);

  const line = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    greatCircle(waypoints[i], waypoints[i + 1], 48).forEach(pt => line.push(pt));
  }
  L.polyline(line, { color: '#3b82f6', weight: 3 }).addTo(routeLayer);

  waypoints.forEach((w, i) => {
    const end = i === 0 || i === waypoints.length - 1;
    L.circleMarker([w.lat, w.lon], {
      radius: end ? 7 : 5, color: '#3b82f6', weight: 2,
      fillColor: end ? '#3b82f6' : '#0e1116', fillOpacity: 1
    }).bindTooltip(`${w.id}${w.name ? ' — ' + w.name : ''}`, { direction: 'top' }).addTo(routeLayer);
  });

  map.fitBounds(L.latLngBounds(waypoints.map(w => [w.lat, w.lon])).pad(0.25));
}

// ---- export: Garmin / Infinite Flight .fpl ----
function escapeXml(s) {
  return String(s).replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
}

function buildFpl(plan) {
  const seen = new Set();
  const table = [];
  for (const w of plan.waypoints) {
    if (seen.has(w.id)) continue;
    seen.add(w.id);
    table.push(
      '    <waypoint>\n' +
      `      <identifier>${escapeXml(w.id)}</identifier>\n` +
      `      <type>${w.type}</type>\n` +
      `      <lat>${w.lat}</lat>\n` +
      `      <lon>${w.lon}</lon>\n` +
      `      <comment>${escapeXml(w.name || '')}</comment>\n` +
      '    </waypoint>');
  }
  const points = plan.waypoints.map(w =>
    '    <route-point>\n' +
    `      <waypoint-identifier>${escapeXml(w.id)}</waypoint-identifier>\n` +
    `      <waypoint-type>${w.type}</waypoint-type>\n` +
    '    </route-point>').join('\n');

  const name = `${plan.waypoints[0].id} TO ${plan.waypoints[plan.waypoints.length - 1].id}`;
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<flight-plan xmlns="http://www8.garmin.com/xmlschemas/FlightPlan/v1">\n' +
    `  <created>${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</created>\n` +
    '  <waypoint-table>\n' + table.join('\n') + '\n  </waypoint-table>\n' +
    '  <route>\n' +
    `    <route-name>${escapeXml(name)}</route-name>\n` +
    '    <flight-plan-index>1</flight-plan-index>\n' +
    points + '\n  </route>\n' +
    '</flight-plan>\n';
}

function download(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- wiring ----
async function init() {
  try {
    const [apRes, acRes] = await Promise.all([
      fetch('data/airports.json'),
      fetch('data/aircraft.json')
    ]);
    const apList = await apRes.json();
    aircraft = await acRes.json();
    for (const a of apList) airports.set(a.icao, a);
  } catch (e) {
    fail('Could not load the airport or aircraft data.');
    return;
  }

  const sel = document.getElementById('aircraft');
  for (const a of aircraft) {
    const opt = document.createElement('option');
    opt.value = a.id; opt.textContent = a.name;
    sel.appendChild(opt);
  }

  document.getElementById('plot').addEventListener('click', buildPlan);
  document.getElementById('via').addEventListener('keydown', e => { if (e.key === 'Enter') buildPlan(); });
  document.getElementById('to').addEventListener('keydown', e => { if (e.key === 'Enter') buildPlan(); });

  document.getElementById('dl-fpl').addEventListener('click', () => {
    if (!currentPlan) return;
    const wp = currentPlan.waypoints;
    download(`${wp[0].id}-${wp[wp.length - 1].id}.fpl`, buildFpl(currentPlan), 'application/xml');
  });
  document.getElementById('copy-route').addEventListener('click', async () => {
    if (!currentPlan) return;
    const s = currentPlan.waypoints.map(w => w.id).join(' ');
    try { await navigator.clipboard.writeText(s); flash('copy-route', 'Copied'); }
    catch { flash('copy-route', 'Copy failed'); }
  });
}

function flash(id, text) {
  const b = document.getElementById(id);
  const old = b.textContent;
  b.textContent = text;
  setTimeout(() => { b.textContent = old; }, 1200);
}

init();
