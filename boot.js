/* boot.js - state, event wiring and start-up code, in the original order.
   Loaded last, after every functions file. */


/* ---------- helpers ---------- */
window.addEventListener('error', e => { const st = document.getElementById('status'); if (st) st.textContent = 'Script error: ' + e.message + ' (line ' + e.lineno + ')'; });
window.addEventListener('unhandledrejection', e => { const st = document.getElementById('status'); if (st) st.textContent = 'Error: ' + ((e.reason && e.reason.message) || e.reason); });
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const COMPASS = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
const bearingName = d => COMPASS[Math.round(((d % 360) + 360) % 360 / 22.5) % 16];
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
const fmt = (n, dp = 1) => Number.isFinite(n) ? n.toFixed(dp) : '–';
const iso = d => d.toISOString().slice(0, 10);
const OVQ = new Map(); let ovChain = Promise.resolve();
const OV_URLS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const row = (label, value, note, cls) =>
  `<div class="row"><dt>${esc(label)}</dt><dd class="${cls || ''}">${value}</dd>${note ? `<div class="note">${note}</div>` : ''}</div>`;
const section = (title, rows) => `<h2>${esc(title)}</h2><dl>${rows}</dl>`;
const failed = what => `<div class="err">Could not load ${esc(what)}. Check your internet connection and try again.</div>`;
const failedRetry = (what, key, err) =>
  `<div class="err" id="err-${key}">Could not load ${esc(what)}: ${esc(reasonFor(err))}.
    <button class="quiet retry" data-key="${key}" type="button">Retry</button></div>`;

/* ---------- map ---------- */
const map = L.map('map').setView([51.5074, -0.1278], 13);
const street = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Tiles &copy; Esri, map data &copy; OpenStreetMap contributors' });
const streetOSM = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 16, attribution: 'Tiles &copy; Esri' });
const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Imagery &copy; Esri' });
const topo = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, subdomains: 'abc', attribution: '&copy; OpenTopoMap, OpenStreetMap' });
street.addTo(map);
L.control.layers({ Street: street, 'Light grey (Esri)': streetOSM, Satellite: sat, 'Contours (topo)': topo }).addTo(map);
const North = L.Control.extend({
  options: { position: 'topleft' },
  onAdd() {
    const d = L.DomUtil.create('div', 'leaflet-bar');
    d.style.cssText = 'background:var(--panel);color:var(--ink);width:34px;height:34px;display:flex;align-items:center;justify-content:center;font:700 13px "Archivo",sans-serif;';
    d.innerHTML = '&#8593;N';
    d.title = 'North is up';
    return d;
  }
});
map.addControl(new North());
L.control.scale({ metric: true, imperial: false, position: 'bottomleft' }).addTo(map);
const RatioCtl = L.Control.extend({
  options: { position: 'bottomleft' },
  onAdd(m) {
    const d = L.DomUtil.create('div', 'leaflet-bar');
    d.style.cssText = 'background:var(--panel);color:var(--ink);padding:3px 8px;font:12px monospace';
    d.title = 'Approximate ratio at 96 dpi screen resolution';
    const upd = () => {
      const mpp = 156543.03392 * Math.cos(m.getCenter().lat * Math.PI / 180) / Math.pow(2, m.getZoom());
      d.textContent = '≈ 1 : ' + Math.round(mpp / 0.000264583).toLocaleString();
    };
    m.on('zoomend moveend', upd); upd();
    return d;
  }
});

const GridTiles = L.GridLayer.extend({
  createTile() {
    const s = this.getTileSize(), t = document.createElement('canvas');
    t.width = s.x; t.height = s.y;
    const g = t.getContext('2d');
    g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 1;
    g.strokeRect(.5, .5, s.x - 1, s.y - 1);
    return t;
  }
});
L.control.layers(null, { Grid: new GridTiles({ tileSize: 128 }) }).addTo(map);
const overlay = L.layerGroup().addTo(map);
const shadeGroup = L.layerGroup().addTo(map);
let marker = null, lastResult = null;

let lineMode = false, linePts = [], lineLayer = null;
let boundaryMode = false, boundaryPts = [], boundaryLine = null, boundaryPoly = null, siteBoundary = null;
map.on('click', e => {
  if (secMode) { sectionClick(e.latlng); return; }
  if (lineMode) { handleLineClick(e.latlng); return; }
  if (boundaryMode) { handleBoundaryClick(e.latlng); return; }
  if (shapeMode) { handleShapeClick(e.latlng); return; }
  if (map.pm && map.pm.globalDrawModeEnabled && map.pm.globalDrawModeEnabled()) return;
  offerPoint(e.latlng);
});
$('#drawBoundary').addEventListener('click', () => {
  boundaryMode = !boundaryMode;
  boundaryPts = [];
  if (boundaryLine) { map.removeLayer(boundaryLine); boundaryLine = null; }
  $('#drawBoundary').textContent = boundaryMode ? 'Cancel (click points, then Finish)' : 'Draw site boundary';
  setStatus(boundaryMode ? 'Click points around the site, then press Finish boundary.' : 'Waiting for a site.');
  const finishBtn = $('#finishBoundary');
  if (finishBtn) finishBtn.remove();
  if (boundaryMode) {
    const btn = document.createElement('button');
    btn.className = 'quiet'; btn.id = 'finishBoundary'; btn.type = 'button'; btn.textContent = 'Finish boundary';
    btn.style.marginTop = '6px';
    btn.addEventListener('click', finishBoundary);
    $('#status').insertAdjacentElement('afterend', btn);
  }
});

$('#search').addEventListener('submit', async ev => {
  ev.preventDefault();
  const q = $('#q').value.trim();
  if (!q) return;
  setStatus('Searching…');
  try {
    const r = await getJSON('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(q));
    if (!r.length) { setStatus('No match for that search. Try a fuller address.'); return; }
    const lat = parseFloat(r[0].lat), lng = parseFloat(r[0].lon);
    map.setView([lat, lng], 16);
    analyse(lat, lng);
  } catch (e) { setStatus('Search failed. Check your connection and try again.'); }
});

/* ---------- data loaders ---------- */
/* ---------- drawing ---------- */
/* ---------- main ---------- */
let currentSite = null;
const SECTIONS = {
  terrain: { what: 'terrain', loader: (lat, lng) => loadTerrain(lat, lng, currentSite && currentSite.boundary), render: (v) => renderTerrain(v) },
  climate: { what: 'wind and climate data', loader: (lat, lng) => loadClimate(lat, lng), render: renderClimate },
  flood: { what: 'flood data', loader: (lat, lng) => loadFlood(lat, lng), render: renderFlood },
  around: { what: 'surroundings', loader: (lat, lng) => loadAround(lat, lng), render: renderAround },
  future: { what: 'future climate', loader: (lat, lng) => loadFuture(lat, lng), render: renderFuture }
};

$('#out').addEventListener('click', e => {
  const btn = e.target.closest('.retry');
  if (btn) retrySection(btn.dataset.key);
});

/* ---------- cross-section (user-picked line) ---------- */
$('#drawLine').addEventListener('click', () => {
  lineMode = !lineMode;
  linePts = [];
  $('#drawLine').textContent = lineMode ? 'Cancel (click two points)' : 'Draw section line';
  setStatus(lineMode ? 'Click two points on the map to define the section line.' : (currentSite ? `Site at ${currentSite.lat}, ${currentSite.lng}.` : 'Waiting for a site.'));
});

let secScale = 500, secTab = 'cross', secGeo = null;
$('#sectionWrap').addEventListener('click', e => {
  if (e.target.closest('[data-key="crosssection"]') && lineLayer) {
    const ll = lineLayer.getLatLngs();
    buildSection(ll[0], ll[1]);
  }
});

$('#dl').addEventListener('click', () => {
  if (!lastResult) return;
  const blob = new Blob([JSON.stringify(lastResult, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `site-brief-${lastResult.lat}_${lastResult.lng}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

/* ================= 3D view: buildings, vegetation, sun path, wind particles ================= */
let map3d = null, windTimer = null, windParticles = [];
const RADIUS_M = 260; // how far around the site the 3D scene pulls features from

/* Sun position (NOAA simplified algorithm) -> {altitudeDeg, azimuthDeg} */
let sunMarkers = [];
$('#open3d').addEventListener('click', () => { if (currentSite) open3D(); });

/* ================= Address, contour map, automatic section ================= */
let contourGroup = null;
$('#contourBtn').addEventListener('click', async () => {
  if (contourGroup && overlay.hasLayer(contourGroup)) { overlay.removeLayer(contourGroup); return; }
  const c = currentSite; if (!c) return;
  let s, n, w, e;
  if (c.boundary) {
    const b = c.boundary.bounds, pl = (b.north - b.south) * .4 + .0003, pg = (b.east - b.west) * .4 + .0003;
    s = b.south - pl; n = b.north + pl; w = b.west - pg; e = b.east + pg;
  } else {
    const dl = 500 / 111320, dg = 500 / (111320 * Math.cos(c.lat * Math.PI / 180));
    s = c.lat - dl; n = c.lat + dl; w = c.lng - dg; e = c.lng + dg;
  }
  const N = 10, M = 30, lats = [], lngs = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    lats.push((n - (n - s) * i / (N - 1)).toFixed(6));
    lngs.push((w + (e - w) * j / (N - 1)).toFixed(6));
  }
  setStatus('Building contours…');
  try {
    const z = (await getJSON(`https://api.open-meteo.com/v1/elevation?latitude=${lats.join(',')}&longitude=${lngs.join(',')}`)).elevation;
    const G = [];
    for (let i = 0; i < M; i++) {
      G.push([]);
      const fi = i * (N - 1) / (M - 1), i0 = Math.min(N - 2, Math.floor(fi)), ti = fi - i0;
      for (let j = 0; j < M; j++) {
        const fj = j * (N - 1) / (M - 1), j0 = Math.min(N - 2, Math.floor(fj)), tj = fj - j0;
        const a = z[i0 * N + j0], b = z[i0 * N + j0 + 1], cc = z[(i0 + 1) * N + j0], d = z[(i0 + 1) * N + j0 + 1];
        G[i].push(a * (1 - ti) * (1 - tj) + b * (1 - ti) * tj + cc * ti * (1 - tj) + d * ti * tj);
      }
    }
    for (let pass = 0; pass < 4; pass++) {
      const H = G.map(r => r.slice());
      for (let i = 1; i < M - 1; i++) for (let j = 1; j < M - 1; j++)
        H[i][j] = (G[i - 1][j] + G[i + 1][j] + G[i][j - 1] + G[i][j + 1] + 4 * G[i][j]) / 8;
      for (let i = 0; i < M; i++) G[i] = H[i];
    }
    const lo = Math.min(...z), hi = Math.max(...z);
    if (hi - lo < 2) { setStatus('Terrain is essentially flat at this data resolution, so no contours were drawn.'); return; }
    const step = Math.max(2, niceStep(hi - lo)), grp = L.layerGroup();
    L.rectangle([[s, w], [n, e]], { weight: 1, color: '#000', fillColor: '#fff', fillOpacity: .93, interactive: false }).addTo(grp);
    const latAt = i => n - (n - s) * i / (M - 1), lngAt = j => w + (e - w) * j / (M - 1);
    for (let lv = Math.ceil(lo / step) * step, k = 0; lv <= hi; lv += step, k++) {
      const P = (i0, j0, i1, j1) => {
        const a = G[i0][j0], b = G[i1][j1], t = (lv - a) / (b - a);
        return [latAt(i0 + (i1 - i0) * t), lngAt(j0 + (j1 - j0) * t)];
      };
      const segs = [];
      for (let i = 0; i < M - 1; i++) for (let j = 0; j < M - 1; j++) {
        const idx = (G[i][j] >= lv ? 8 : 0) | (G[i][j + 1] >= lv ? 4 : 0) | (G[i + 1][j + 1] >= lv ? 2 : 0) | (G[i + 1][j] >= lv ? 1 : 0);
        if (idx === 0 || idx === 15) continue;
        const T = () => P(i, j, i, j + 1), R = () => P(i, j + 1, i + 1, j + 1), B = () => P(i + 1, j, i + 1, j + 1), Lf = () => P(i, j, i + 1, j);
        const table = { 1: [[Lf, B]], 2: [[B, R]], 3: [[Lf, R]], 4: [[T, R]], 5: [[T, R], [Lf, B]], 6: [[T, B]], 7: [[Lf, T]], 8: [[Lf, T]], 9: [[T, B]], 10: [[Lf, T], [B, R]], 11: [[T, R]], 12: [[Lf, R]], 13: [[B, R]], 14: [[Lf, B]] };
        table[idx].forEach(([p, q]) => segs.push([p(), q()]));
      }
      if (!segs.length) continue;
      const bold = k % 5 === 0;
      const line = L.polyline(segs, { color: '#000', weight: bold ? 2.2 : 1, interactive: bold });
      if (bold) line.bindTooltip(Math.round(lv) + ' m', { sticky: true });
      line.addTo(grp);
    }
    contourGroup = grp;
    overlay.addLayer(grp);
    map.fitBounds([[s, w], [n, e]]);
    setStatus(`Contours every ${step} m, bold lines at index levels. Generalised from ~90 m elevation data, so not a survey.`);
  } catch (err) { setStatus('Could not build contours: ' + reasonFor(err) + '.'); }
});

$('#autoSection').addEventListener('click', () => {
  const c = currentSite; if (!c) return;
  let A, B;
  if (c.boundary) {
    const b = c.boundary.bounds, lat = (b.north + b.south) / 2, pg = (b.east - b.west) * .25;
    A = { lat, lng: b.west - pg }; B = { lat, lng: b.east + pg };
  } else {
    const dg = 200 / (111320 * Math.cos(c.lat * Math.PI / 180));
    A = { lat: c.lat, lng: c.lng - dg }; B = { lat: c.lat, lng: c.lng + dg };
  }
  if (lineLayer) map.removeLayer(lineLayer);
  lineLayer = L.polyline([A, B], { color: '#E8590C', weight: 3, dashArray: '6 4' }).addTo(map);
  buildSection(A, B);
});

/* ================= Illustrative demo data (clearly fake, for showing the concept) ================= */
let demoShown = false;
$('#toggleDemo').addEventListener('click', () => {
  demoShown = !demoShown;
  const wrap = $('#demoWrap');
  $('#toggleDemo').textContent = demoShown ? 'Hide illustrative demo data' : 'Show illustrative demo data';
  if (!demoShown) { wrap.innerHTML = ''; return; }
  const { lat, lng } = currentSite;
  const rnd = mulberry32(Math.floor((lat + 90) * 100000) ^ Math.floor((lng + 180) * 100000));
  const geologies = ['Granite', 'Shale', 'Sandstone', 'Dolomite', 'Alluvium', 'Mudstone'];
  const fireRisks = ['Low', 'Moderate', 'High', 'Extreme'];
  const geology = geologies[Math.floor(rnd() * geologies.length)];
  const fire = fireRisks[Math.floor(rnd() * fireRisks.length)];
  const landValue = Math.round((800 + rnd() * 4200) / 10) * 10;
  const buildCost = Math.round((8000 + rnd() * 17000) / 100) * 100;
  wrap.innerHTML = `<div class="section-card">
    <div class="demo-banner">⚠ Illustrative demo data — made up for showing the tool's interface, not sourced from any real dataset. Never use these figures for a real decision.</div>
    ${demoDetail(rnd, geology, fire, landValue, buildCost)}
  </div>`;
});

/* ================= CAD toolbar, shapes, undo/redo, layers, 2D/3D ================= */
let shapeMode = null, shapePts = [], shapes = [], shapeRedo = [], boundaryRedo = [], lineRedo = [];
let lastTerrainObj = null, shadeRamp = 'terrain';
const drawnShapes = L.layerGroup().addTo(map);
const RAMPS = {
  terrain: t => `hsl(${200 - t * 160}, 55%, ${72 - t * 32}%)`,
  grey: t => `hsl(0, 0%, ${92 - t * 62}%)`,
  warm: t => `hsl(${50 - t * 45}, 85%, ${88 - t * 45}%)`,
  cool: t => `hsl(${210 + t * 50}, 60%, ${90 - t * 50}%)`
};
const el = id => document.getElementById(id);

document.addEventListener('click', () => setTimeout(setActive, 0));
map.on('click', () => { if (boundaryMode) boundaryRedo = []; if (lineMode) lineRedo = []; });

el('tSelect').onclick = () => { cancelModes(); setActive(); };
el('tBoundary').onclick = () => { const was = boundaryMode; cancelModes(); if (!was) $('#drawBoundary').click(); setActive(); };
el('tSection').onclick = () => { const was = lineMode; cancelModes(); if (!was) $('#drawLine').click(); setActive(); };
['Rect', 'Circle', 'Line'].forEach(n => {
  el('t' + n).onclick = () => {
    const was = shapeMode === n.toLowerCase();
    cancelModes();
    if (!was) { shapeMode = n.toLowerCase(); setStatus('Click two points to place the ' + shapeMode + '.'); }
    setActive();
  };
});
el('tUndo').onclick = undo;
el('tRedo').onclick = redo;
el('tClear').onclick = () => { drawnShapes.clearLayers(); shapes = []; shapeRedo = []; };
document.addEventListener('keydown', e => {
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); undo(); }
  else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); }
  else if (k === 'escape') { cancelModes(); setActive(); }
});

el('lyShade').onchange = e => { e.target.checked ? shadeGroup.addTo(map) : map.removeLayer(shadeGroup); };
el('lyShapes').onchange = e => { e.target.checked ? drawnShapes.addTo(map) : map.removeLayer(drawnShapes); };
el('lyContour').onchange = e => {
  if (!currentSite) { e.target.checked = false; setStatus('Pick a site first.'); return; }
  const on = !!(contourGroup && overlay.hasLayer(contourGroup));
  if (e.target.checked !== on) $('#contourBtn').click();
};
el('rampSel').onchange = e => { shadeRamp = e.target.value; if (lastTerrainObj) drawGrid(lastTerrainObj); };

el('t2D').onclick = () => {
  document.body.classList.remove('mode3d');
  setTimeout(() => { if (map3d) map3d.resize(); }, 50);
  setActive();
};
el('t3D').onclick = () => {
  if (!currentSite) { setStatus('Pick a site first, then press 3D.'); return; }
  if (!map3d) $('#open3d').click();
  document.body.classList.add('mode3d');
  setTimeout(() => { if (map3d) map3d.resize(); }, 50);
  setActive();
};

/* ===== Shape drawing and editing (Leaflet-Geoman) ===== */
let activeShape = null, editOn = false, moveOn = false;
const _cancelOld = cancelModes;
cancelModes = function () {
  _cancelOld();
  if (map.pm) map.pm.disableDraw();
  activeShape = null; editOn = false; moveOn = false; applyEdit();
};
['Rect', 'Circle', 'Line'].forEach(n => {
  el('t' + n).onclick = () => {
    if (!map.pm) return noLib();
    const was = activeShape === n;
    cancelModes();
    if (!was) {
      activeShape = n;
      map.pm.enableDraw(n === 'Rect' ? 'Rectangle' : n, { pathOptions: { color: '#E8590C', weight: 2, fillOpacity: .1 } });
      setStatus(n === 'Line' ? 'Click points, then click the last point again to finish.' : 'Click two points to draw it.');
    }
    setActive();
  };
});
if (map.pm) map.on('pm:create', e => {
  drawnShapes.addLayer(e.layer); shapes.push(e.layer); shapeRedo = [];
  activeShape = null; applyEdit(); setActive();
  setStatus('Shape placed. Use Edit to resize it or Move to drag it.');
});
el('tEdit').onclick = () => {
  if (!map.pm) return noLib();
  const was = editOn; cancelModes(); editOn = !was; applyEdit(); setActive();
  setStatus(editOn ? 'Drag a corner, side or circle handle to resize a shape.' : 'Edit off.');
};
el('tMove').onclick = () => {
  if (!map.pm) return noLib();
  const was = moveOn; cancelModes(); moveOn = !was; applyEdit(); setActive();
  setStatus(moveOn ? 'Drag a shape to move it.' : 'Move off.');
};

/* ===== Illustrative demo detail (made up) ===== */
/* ===== Undo/redo history for every drawing input ===== */
const hist = [], fut = [];
el('tUndo').onclick = undo; el('tRedo').onclick = redo;
const cl = x => Array.isArray(x) ? x.map(cl) : L.latLng(x.lat, x.lng);
if (map.pm) map.on('pm:create', e => {
  const l = e.layer; track(l);
  record({
    undo() { drawnShapes.removeLayer(l); const i = shapes.indexOf(l); if (i >= 0) shapes.splice(i, 1); },
    redo() { drawnShapes.addLayer(l); shapes.push(l); applyEdit(); }
  });
});
el('tClear').onclick = () => {
  if (!shapes.length) return;
  const removed = shapes.slice(); drawnShapes.clearLayers(); shapes.length = 0;
  record({
    undo() { removed.forEach(l => { drawnShapes.addLayer(l); shapes.push(l); }); applyEdit(); },
    redo() { drawnShapes.clearLayers(); shapes.length = 0; }
  });
};
let lastLineRef = null;
const _hlc = handleLineClick;
handleLineClick = function (ll) { _hlc(ll); recordLine(); };
$('#autoSection').addEventListener('click', recordLine);
const _fb = finishBoundary;
finishBoundary = function () {
  const prev = boundaryPoly; _fb();
  if (boundaryPoly && boundaryPoly !== prev) {
    const bp = boundaryPoly;
    record({
      undo() { map.removeLayer(bp); if (boundaryPoly === bp) boundaryPoly = null; setStatus('Boundary removed. Results stay until you pick another site.'); },
      redo() { bp.addTo(map); boundaryPoly = bp; }
    });
  }
};

/* ===== Section drawing docked on the map ===== */
const secWrap = $('#sectionWrap');
new MutationObserver(() => {
  const card = secWrap.firstElementChild;
  secWrap.classList.toggle('docked', !!card);
  if (card && !card.querySelector('.secx')) {
    const x = document.createElement('button');
    x.className = 'secx'; x.type = 'button'; x.textContent = '×'; x.title = 'Close section';
    x.onclick = () => { secWrap.innerHTML = ''; };
    card.prepend(x);
  }
}).observe(secWrap, { childList: true });

/* ===== Layer stack view (exploded layers) ===== */
let stackRatio = 7500, stackEls = null, stackSite = '', stackLoading = false, stackBg = 'auto', stackCtx = true;
const STACK_PLANES = [
  ['terrain', 'elevation'], ['roads', 'roads'], ['paths', 'footpaths and cycle routes'], ['transit', 'transit stops'],
  ['water', 'water'], ['green', 'vegetation and parks'], ['built', 'built form'],
  ['geology', 'geology (illustrative)'], ['fire', 'fire hazard (illustrative)'], ['value', 'land value (illustrative)'], ['ped', 'pedestrian movement (illustrative)']
];
const stackOn = new Set(STACK_PLANES.map(p => p[0]));
(function () { const v = document.createElement('div'); v.id = 'stackView'; document.body.appendChild(v); })();
/* ===== Section tool (own click handling), editable map ratio ===== */
let secMode = false, secPts = [], secPreview = null;
const _c2 = cancelModes;
cancelModes = function () { _c2(); secMode = false; secPts = []; if (secPreview) { map.removeLayer(secPreview); secPreview = null; } };
const _sa = setActive;
setActive = function () { _sa(); el('tSection').classList.toggle('on', secMode); if (secMode) el('tSelect').classList.remove('on'); };
el('tSection').onclick = () => { const was = secMode; cancelModes(); if (!was) startSection(); setActive(); };
const _u2 = undo;
undo = function () {
  if (secMode && secPts.length) { secPts.pop(); if (secPreview) { map.removeLayer(secPreview); secPreview = null; } setStatus('Point removed. Click the first point again.'); return; }
  _u2();
};
el('tUndo').onclick = undo;

(function () {
  const Ctl = L.Control.extend({
    options: { position: 'bottomleft' },
    onAdd(m) {
      const d = L.DomUtil.create('div', 'leaflet-bar');
      d.style.cssText = 'background:var(--panel);color:var(--ink);padding:3px 8px;font:12px monospace;display:flex;gap:4px;align-items:center';
      d.innerHTML = '1 : <input type="text" size="7" title="Type a scale ratio and press Enter" style="font:inherit;padding:1px 4px;border:1px solid var(--line);background:var(--paper);color:var(--ink)">';
      L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
      const inp = d.querySelector('input');
      const k = () => 156543.03392 * Math.cos(m.getCenter().lat * Math.PI / 180) / 0.000264583;
      const upd = () => { if (document.activeElement !== inp) inp.value = Math.round(k() / Math.pow(2, m.getZoom())); };
      inp.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        const n = parseFloat(inp.value.replace(/[^0-9.]/g, ''));
        if (n > 50) { m.options.zoomSnap = 0; m.setZoom(Math.log2(k() / n)); }
        inp.blur();
      });
      m.on('zoomend moveend', upd); upd();
      return d;
    }
  });
  map.addControl(new Ctl());
})();

el('tStack').onclick = openStack;

/* ===== Charts and design indicators ===== */
/* ===== helpers for 3D heights and trees ===== */
const BTYPE_H = { house: 7, detached: 7, semidetached_house: 7, terrace: 8, residential: 9, apartments: 15, dormitory: 15, commercial: 12, retail: 7, office: 18, industrial: 9, warehouse: 8, garage: 3, garages: 3, shed: 3, church: 14, school: 10, hospital: 20, hotel: 18, university: 14, public: 10, civic: 10, roof: 4, hut: 3, cabin: 4, farm: 6, barn: 7 };
/* ===== Click a 3D building to set its height (footprint keeps its shape) ===== */
let bldFeats = [];
const BH_KEY = 'sitez_building_heights';
/* ===== Export: SVG and PDF ===== */
let secData = null;
const xe = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const SEC_NAMES = { cross: 'Cross-section', topo: 'Topographic section', geo: 'Geological section (illustrative)' };
const PRINT_CSS = `@page{size:A4;margin:12mm}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{height:auto;overflow:visible;background:#fff;color:#16324F}
body{padding:0;font-size:11px}
.rp-head{border-bottom:2px solid #16324F;margin-bottom:10px;padding-bottom:6px}
.rp-brand{font:700 13px "Archivo",sans-serif;letter-spacing:.08em}
h1{margin:2px 0;font-size:22px;max-width:none}
h2{break-after:avoid;margin-top:14px;max-width:none}
.row{break-inside:avoid}
.rp-fig{break-inside:avoid;margin:0 0 10px}.rp-fig h3{margin:4px 0;font-size:12px}
.rp-fig svg,.rp-out svg{max-width:100%;height:auto}
.pb{break-after:page}
.rp-planes{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.stk-plane{position:relative;height:auto;display:block;break-inside:avoid;border:1px solid #ddd;padding:4px}
.stk-plane::after{display:none}
.stk-label{position:static;max-width:none;font:11px monospace;margin-bottom:2px}
.stk-svg{transform:none;width:100%;height:auto;max-width:78mm}
.stk-legend{position:static;transform:none;margin-top:4px}
.stk-msg,.err button,.retry{display:none}
.rp-foot{margin-top:14px;color:#555}`;
$('#sectionWrap').addEventListener('click', e => { const b = e.target.closest('.sec-exp'); if (b) exportSection(b.dataset.fmt); });
document.addEventListener('click', e => { const b = e.target.closest('#stackView [data-exp]'); if (b) { if (b.dataset.exp === 'svg') exportStackSVG(); else printReport(['stack']); } });
$('#exportPdf').addEventListener('click', () => printReport(['summary', 'section', 'stack']));

/* ===== SVG export (plan layers and section) ===== */
let stackExport = null;
const SVG_COLOURS = { '--ink': '#16324F', '--panel': '#FBF9F2', '--muted': '#6B6355', '--line': '#D9D2BE', '--accent': '#0B6E6E', '--paper': '#F2EEE0', '--contour': '#4B6B4F', '--flag': '#E8590C' };
const svgFix = t => t.replace(/var\((--[a-z-]+)\)/g, (m, k) => SVG_COLOURS[k] || '#16324F');
(function () {
  const addBtn = (host, cls, label, fn) => {
    if (!host || host.querySelector('.' + cls)) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'quiet ' + cls; b.textContent = label; b.onclick = fn;
    b.style.cssText = 'padding:3px 10px;font-size:.75rem;margin-left:6px';
    host.appendChild(b);
  };
  new MutationObserver(() => addBtn(document.querySelector('#stackView .stk-bar'), 'stk-dl', 'Download SVG', exportStackSVG)).observe(document.getElementById('stackView'), { childList: true });
  new MutationObserver(() => {
    const card = document.querySelector('#sectionWrap .section-card');
    if (card && !card.querySelector('.sec-dl')) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'quiet sec-dl'; b.textContent = 'Download SVG'; b.onclick = exportSectionSVG;
      b.style.cssText = 'position:absolute;top:2px;right:44px;padding:3px 10px;font-size:.75rem';
      card.appendChild(b);
    }
  }).observe(document.getElementById('sectionWrap'), { childList: true });
})();

