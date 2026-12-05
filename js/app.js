import { loadData, listAircraft, getAircraft, airportWaypoint, getAirport, navaidWaypoint, searchAirports, resolveByName } from './data.js';
import { distanceNm, initialBearing, greatCircle, totalDistance } from './geo.js';
import { parseRouteString, parseFile, trackToWaypoints } from './parse.js';
import { buildFpl, routeString } from './fpl.js';
import { suggestAltitudes, recommend, fuelEstimate } from './recommend.js';
import { autoRouteVor } from './route.js';
import { savePlan, listPlans, loadPlan, deletePlan } from './store.js';

const COORD = /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/;
const state = { waypoints: [], aircraftId: null, extraWarnings: [] };
let map, routeLayer;

const $ = id => document.getElementById(id);

// ---------- init ----------
(async function () {
  try { await loadData(); }
  catch { setMsg('Could not load airport/aircraft data. If running locally, use a web server.', true); return; }

  const sel = $('aircraft');
  for (const a of listAircraft()) {
    const o = document.createElement('option');
    o.value = a.id; o.textContent = a.name;
    sel.appendChild(o);
  }
  state.aircraftId = sel.value;

  wireTabs();
  wireControls();
  renderSaved();
  initMap();
  ['from', 'to', 'add-wp'].forEach(id => attachAutocomplete($(id)));
})();

// ---------- tabs ----------
function wireTabs() {
  document.querySelectorAll('.tab').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.tabpanel').forEach(p =>
        p.classList.toggle('hidden', p.dataset.panel !== btn.dataset.tab));
    });
  });
}

// ---------- input wiring ----------
function wireControls() {
  $('plot').addEventListener('click', plotFromIcao);
  $('to').addEventListener('keydown', e => { if (e.key === 'Enter') plotFromIcao(); });
  $('via').addEventListener('keydown', e => { if (e.key === 'Enter') plotFromIcao(); });
  $('parse-route').addEventListener('click', plotFromPaste);
  $('file-in').addEventListener('change', onFile);

  $('aircraft').addEventListener('change', e => { state.aircraftId = e.target.value; render(); });
  $('route-vor').addEventListener('click', () => {
    if (state.waypoints.length < 2) return setMsg('Plot a From and To first.', true);
    const o = state.waypoints[0], d = state.waypoints[state.waypoints.length - 1];
    const mid = autoRouteVor(o, d);
    if (!mid.length) return setMsg('No VOR chain found near this route; kept it as is.', true);
    state.waypoints = [o, ...mid, d];
    const ac = getAircraft(state.aircraftId);
    let note = `Routed through ${mid.length} VOR${mid.length > 1 ? 's' : ''}.`;
    if (ac) { suggestAltitudes(state.waypoints, ac); note += ' Altitudes set.'; }
    setMsg(note);
    render();
  });
  $('suggest-alt').addEventListener('click', () => {
    const { cruise } = suggestAltitudes(state.waypoints, getAircraft(state.aircraftId));
    if (cruise == null) setMsg('Pick an aircraft and plot a route first.', true);
    render();
  });

  $('add-wp-btn').addEventListener('click', addWpFromInput);
  $('add-wp').addEventListener('keydown', e => { if (e.key === 'Enter') addWpFromInput(); });

  $('dl-fpl').addEventListener('click', () => {
    if (!state.waypoints.length) return;
    const wp = state.waypoints;
    download(`${wp[0].id}-${wp[wp.length - 1].id}.fpl`, buildFpl(wp));
  });
  $('copy-route').addEventListener('click', async () => {
    if (!state.waypoints.length) return;
    try { await navigator.clipboard.writeText(routeString(state.waypoints)); flash('copy-route', 'Copied'); }
    catch { flash('copy-route', 'Copy failed'); }
  });

  $('save-plan').addEventListener('click', onSave);
}

function resolveToken(tok, n, ref) {
  const t = (tok || '').trim();
  if (!t) return null;
  if (COORD.test(t)) {
    const [lat, lon] = t.split(',').map(Number);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180)
      return { id: 'WP' + String(n).padStart(2, '0'), type: 'USER WAYPOINT', lat: r5(lat), lon: r5(lon), name: 'User waypoint', elev: null, alt: null };
    return { error: `"${t}" is not a valid LAT,LON` };
  }
  const wp = airportWaypoint(t);
  if (wp) return wp;
  const nv = navaidWaypoint(t, ref);
  if (nv) return nv;
  const byName = resolveByName(t);
  if (byName) return byName;
  return { error: `"${t}" not found (try ICAO, city, airport name, VOR/NDB, or LAT,LON)` };
}

// ---------- autocomplete ----------
function attachAutocomplete(input) {
  if (!input) return;
  const list = document.createElement('ul');
  list.className = 'ac-list hidden';
  input.insertAdjacentElement('afterend', list);
  input.addEventListener('input', () => {
    const matches = searchAirports(input.value, 8);
    list.innerHTML = '';
    if (!matches.length) { list.classList.add('hidden'); return; }
    for (const a of matches) {
      const li = document.createElement('li');
      li.textContent = `${a.icao}${a.iata ? '/' + a.iata : ''} — ${a.name}${a.muni ? ', ' + a.muni : ''}`;
      li.addEventListener('mousedown', e => { e.preventDefault(); input.value = a.icao; list.classList.add('hidden'); });
      list.appendChild(li);
    }
    list.classList.remove('hidden');
  });
  input.addEventListener('blur', () => setTimeout(() => list.classList.add('hidden'), 150));
}

function plotFromIcao() {
  clearMsg();
  const from = $('from').value.trim(), to = $('to').value.trim(), via = $('via').value.trim();
  if (!from || !to) return setMsg('Enter both From and To.', true);
  const wps = [], skipped = [];
  let n = 1;
  const o = resolveToken(from, n++);
  if (o.error) return setMsg(o.error, true);
  wps.push(o);
  if (via) for (const tok of via.split(/\s+/)) {
    const r = resolveToken(tok, n, wps[wps.length - 1]);
    if (r && !r.error) { wps.push(r); n++; } else if (r && r.error) skipped.push(r.error);
  }
  const d = resolveToken(to, n++);
  if (d.error) return setMsg(d.error, true);
  wps.push(d);
  setPlan(wps, skipped);
}

function plotFromPaste() {
  clearMsg();
  const { waypoints, skipped } = parseRouteString($('route-in').value);
  if (waypoints.length < 2) return setMsg('Could not find at least two usable points in that route.', true);
  setPlan(waypoints, skipped);
}

function onFile(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  clearMsg();
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const res = parseFile(file.name, String(reader.result));
      let wps, note;
      if (res.waypoints) { wps = res.waypoints; note = `Loaded ${wps.length} waypoints from the file.`; }
      else { const r = trackToWaypoints(res.track || [], 40); wps = r.waypoints; note = r.note; }
      if (wps.length < 2) return setMsg(note || 'No usable points found in that file.', true);
      setPlan(wps, []);
      setMsg(note);
    } catch {
      setMsg('Could not read that file.', true);
    }
  };
  reader.readAsText(file);
  e.target.value = '';
}

function addWpFromInput() {
  const ref = state.waypoints[state.waypoints.length - 2] || state.waypoints[state.waypoints.length - 1];
  const r = resolveToken($('add-wp').value, state.waypoints.length, ref);
  if (!r || r.error) return setMsg(r ? r.error : 'Enter an ICAO or LAT,LON.', true);
  if (state.waypoints.length >= 2) state.waypoints.splice(state.waypoints.length - 1, 0, r);
  else state.waypoints.push(r);
  $('add-wp').value = '';
  clearMsg();
  render();
}

// ---------- state ----------
function setPlan(waypoints, skipped) {
  state.waypoints = waypoints;
  state.extraWarnings = (skipped || []).map(s => 'Skipped ' + s);
  $('panel').classList.remove('hidden');
  render();
}

function render() {
  const wps = state.waypoints;
  if (!wps.length) return;
  const ac = getAircraft(state.aircraftId);
  const total = totalDistance(wps);

  $('stat-dist').textContent = Math.round(total) + ' nm';
  $('stat-legs').textContent = Math.max(0, wps.length - 1);

  const rec = recommend(wps, ac, total);
  $('stat-alt').textContent = rec.cruise != null ? 'FL' + Math.round(rec.cruise / 100) : '–';
  if (ac) {
    const hrs = total / ac.cruiseKt, h = Math.floor(hrs), m = Math.round((hrs - h) * 60);
    $('stat-ete').textContent = `${h}h ${String(m).padStart(2, '0')}m`;
  } else $('stat-ete').textContent = '–';

  const fuel = fuelEstimate(ac, total);
  $('stat-fuel').textContent = fuel != null ? fuel.toLocaleString() + ' kg' : '–';

  $('reco').textContent = rec.summary || '';
  $('warn').textContent = [...rec.warnings, ...state.extraWarnings].join(' ');

  renderEditor();
  $('route-str').textContent = routeString(wps);
  drawMap();
}

// ---------- editor ----------
function renderEditor() {
  const ul = $('wp-list');
  ul.innerHTML = '';
  state.waypoints.forEach((w, i) => {
    const li = document.createElement('li');
    li.innerHTML =
      `<span class="wp-id">${w.id}</span>` +
      `<span class="wp-name">${w.name || ''}</span>` +
      `<input class="wp-alt" type="number" step="500" placeholder="ft" value="${w.alt != null ? w.alt : ''}">` +
      `<span class="wp-btns">` +
      `<button data-act="up" ${i === 0 ? 'disabled' : ''}>&uarr;</button>` +
      `<button data-act="down" ${i === state.waypoints.length - 1 ? 'disabled' : ''}>&darr;</button>` +
      `<button data-act="del">&times;</button></span>`;
    li.querySelector('.wp-alt').addEventListener('change', e => {
      const v = e.target.value.trim();
      w.alt = v === '' ? null : Math.round(Number(v));
      render();
    });
    li.querySelectorAll('.wp-btns button').forEach(b => b.addEventListener('click', () => {
      const act = b.dataset.act;
      if (act === 'del') state.waypoints.splice(i, 1);
      else if (act === 'up' && i > 0) swap(i, i - 1);
      else if (act === 'down' && i < state.waypoints.length - 1) swap(i, i + 1);
      if (state.waypoints.length) render(); else { $('panel').classList.add('hidden'); if (routeLayer) routeLayer.remove(); }
    }));
    ul.appendChild(li);
  });
}
function swap(a, b) { const w = state.waypoints; [w[a], w[b]] = [w[b], w[a]]; }

// ---------- map ----------
function initMap() {
  if (map || typeof L === 'undefined') return;
  map = L.map('map', { worldCopyJump: true }).setView([49, 6], 5);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
  map.on('click', e => {
    const r = { id: 'WP' + String(state.waypoints.length).padStart(2, '0'), type: 'USER WAYPOINT', lat: r5(e.latlng.lat), lon: r5(e.latlng.lng), name: 'User waypoint', elev: null, alt: null };
    if (state.waypoints.length >= 2) state.waypoints.splice(state.waypoints.length - 1, 0, r);
    else state.waypoints.push(r);
    render();
  });
  // container may lay out after init; make sure Leaflet measures it
  setTimeout(() => map.invalidateSize(), 0);
  window.addEventListener('load', () => map.invalidateSize());
}

function drawMap() {
  if (!map) initMap();
  if (!map) return;
  map.invalidateSize();
  if (routeLayer) routeLayer.remove();
  routeLayer = L.layerGroup().addTo(map);

  const wps = state.waypoints;
  const line = [];
  for (let i = 0; i < wps.length - 1; i++) greatCircle(wps[i], wps[i + 1], 48).forEach(p => line.push(p));
  if (line.length) {
    L.polyline(line, { color: '#000', weight: 5, opacity: 0.35 }).addTo(routeLayer); // casing for contrast on map
    L.polyline(line, { color: '#E85AD1', weight: 3 }).addTo(routeLayer);
  }

  wps.forEach((w, i) => {
    const end = i === 0 || i === wps.length - 1;
    const icon = L.divIcon({ className: 'wp-dot' + (end ? ' end' : ''), iconSize: [14, 14] });
    const mk = L.marker([w.lat, w.lon], { icon, draggable: true }).addTo(routeLayer);
    mk.bindTooltip(`${w.id}${w.name ? ' — ' + w.name : ''}`, { direction: 'top' });
    mk.on('dragend', ev => {
      const ll = ev.target.getLatLng();
      w.lat = r5(ll.lat); w.lon = r5(ll.lng);
      if (w.type === 'AIRPORT') { w.type = 'USER WAYPOINT'; w.name = 'User waypoint'; w.elev = null; }
      render();
    });
  });

  if (wps.length) map.fitBounds(L.latLngBounds(wps.map(w => [w.lat, w.lon])).pad(0.25));
}

// ---------- save / load ----------
function onSave() {
  const name = $('plan-name').value.trim();
  if (!name) return setMsg('Name the plan first.', true);
  if (!state.waypoints.length) return setMsg('Nothing to save yet.', true);
  const ok = savePlan(name, { waypoints: state.waypoints, aircraftId: state.aircraftId });
  if (!ok) return setMsg('Could not save (storage full or blocked).', true);
  $('plan-name').value = '';
  renderSaved();
}
function renderSaved() {
  const ul = $('saved-list');
  ul.innerHTML = '';
  for (const name of listPlans()) {
    const li = document.createElement('li');
    li.innerHTML = `<button class="link" data-act="load">${name}</button><button class="del" data-act="del">&times;</button>`;
    li.querySelector('[data-act="load"]').addEventListener('click', () => {
      const p = loadPlan(name);
      if (!p) return;
      state.waypoints = p.waypoints.map(w => ({ ...w }));
      if (p.aircraftId) { state.aircraftId = p.aircraftId; $('aircraft').value = p.aircraftId; }
      state.extraWarnings = [];
      $('panel').classList.remove('hidden');
      render();
    });
    li.querySelector('[data-act="del"]').addEventListener('click', () => { deletePlan(name); renderSaved(); });
    ul.appendChild(li);
  }
}

// ---------- helpers ----------
// On iOS, a direct blob download of XML content gets saved as ".xml" (the browser sniffs the
// <?xml> content and ignores the download name), and Infinite Flight only opens ".fpl". The
// share sheet saves a File with its exact name, so use it on touch devices; desktop keeps the
// normal download, where the download attribute is honoured.
async function download(filename, text) {
  const blob = new Blob([text], { type: 'application/octet-stream' });
  const isTouch = navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
  try {
    const file = new File([blob], filename, { type: 'application/octet-stream' });
    if (isTouch && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: filename });
      return;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return; // user dismissed the share sheet
    // any other failure: fall through to the direct download
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function flash(id, text) {
  const b = $(id), old = b.textContent;
  b.textContent = text; setTimeout(() => { b.textContent = old; }, 1200);
}
function setMsg(t, err) { const m = $('msg'); m.textContent = t; m.className = 'msg' + (err ? ' err' : ''); }
function clearMsg() { setMsg(''); }
const r5 = v => Math.round(v * 1e5) / 1e5;
