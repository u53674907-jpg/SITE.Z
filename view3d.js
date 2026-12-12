/* view3d.js - The 3D view: buildings, trees, sun path, wind and height editing.
   Functions only. Nothing here runs until boot.js calls it, so file order does not matter. */

async function loadBuildingFootprints(lat, lng, radiusM) {
  const bufDeg = radiusM / 111320;
  const bbox = `${lat - bufDeg},${lng - bufDeg},${lat + bufDeg},${lng + bufDeg}`;
  const q = `[out:json][timeout:25];(` +
    `way["building"](${bbox});` +
    `way["natural"~"wood|scrub|wetland|grassland"](${bbox});` +
    `way["landuse"~"forest|meadow|grass"](${bbox});` +
    `node["natural"="tree"](${bbox});` +
    `);out tags geom 4000;`;
  const d = await getJSON('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(q));
  const buildings = [], veg = [], trees = [];
  d.elements.forEach(el => {
    const t = el.tags || {};
    if (el.type === 'node' && t.natural === 'tree') {
      trees.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [el.lon, el.lat] }, properties: {} });
      return;
    }
    if (el.type !== 'way' || !el.geometry || el.geometry.length < 3) return;
    const ring = el.geometry.map(p => [p.lon, p.lat]);
    if (t.building) {
      const bh = estBuildingHeight(t, ring);
      buildings.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: { id: el.id, height: bh.h, est: bh.h, tagged: bh.tagged } });
    } else {
      veg.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: { dense: t.natural === 'wood' || t.landuse === 'forest' } });
    }
  });
  const rnd = mulberry32(Math.floor(lat * 1e5) ^ Math.floor(lng * 1e5));
  const treeSolids = [];
  const addTree = (lo, la, h, r) => {
    const kx = 111320 * Math.cos(la * Math.PI / 180);
    const oct = rad => Array.from({ length: 9 }, (_, i) => [lo + Math.cos(i / 8 * Math.PI * 2) * rad / kx, la + Math.sin(i / 8 * Math.PI * 2) * rad / 111320]);
    treeSolids.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [oct(.35)] }, properties: { base: 0, height: h * .45, kind: 'trunk' } });
    treeSolids.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [oct(r)] }, properties: { base: h * .4, height: h, kind: 'canopy' } });
  };
  let nMapped = 0, nEst = 0;
  trees.forEach(f => { if (nMapped < 400) { addTree(f.geometry.coordinates[0], f.geometry.coordinates[1], 6 + rnd() * 5, 2 + rnd() * 1.5); nMapped++; } });
  veg.forEach(f => {
    const ring = f.geometry.coordinates[0], want = Math.min(120, Math.floor(ringAreaM2(ring) / (f.properties.dense ? 60 : 350)));
    const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    for (let k = 0, got = 0; k < want * 6 && got < want && nEst < 500; k++) {
      const x = x0 + rnd() * (x1 - x0), y = y0 + rnd() * (y1 - y0);
      if (inPoly(x, y, ring)) { addTree(x, y, 6 + rnd() * 6, 2 + rnd() * 1.8); got++; nEst++; }
    }
  });
  return { buildings, veg, trees, treeSolids, nMapped, nEst };
}


function sunPosition(date, lat, lng) {
  const rad = Math.PI / 180;
  const start = Date.UTC(date.getFullYear(), 0, 1);
  const dayOfYear = Math.floor((date - start) / 864e5) + 1;
  const fracYear = 2 * Math.PI / 365 * (dayOfYear - 1 + (date.getUTCHours() - 12) / 24);
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(fracYear) - 0.032077 * Math.sin(fracYear)
    - 0.014615 * Math.cos(2 * fracYear) - 0.040849 * Math.sin(2 * fracYear));
  const decl = 0.006918 - 0.399912 * Math.cos(fracYear) + 0.070257 * Math.sin(fracYear)
    - 0.006758 * Math.cos(2 * fracYear) + 0.000907 * Math.sin(2 * fracYear)
    - 0.002697 * Math.cos(3 * fracYear) + 0.00148 * Math.sin(3 * fracYear);
  const timeOffset = eqTime + 4 * lng;
  const trueSolarTime = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60 + timeOffset;
  const hourAngle = (trueSolarTime / 4 - 180) * rad;
  const latR = lat * rad;
  const cosZenith = Math.sin(latR) * Math.sin(decl) + Math.cos(latR) * Math.cos(decl) * Math.cos(hourAngle);
  const zenith = Math.acos(Math.max(-1, Math.min(1, cosZenith)));
  const altitude = 90 - zenith / rad;
  let cosAz = (Math.sin(decl) - Math.sin(latR) * Math.cos(zenith)) / (Math.cos(latR) * Math.sin(zenith));
  cosAz = Math.max(-1, Math.min(1, cosAz));
  let az = Math.acos(cosAz) / rad;
  if (hourAngle > 0) az = 360 - az;
  return { altitude, azimuth: az };
}

function sunPathGeoJSON(dateStr, lat, lng, radiusM) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const coords = [], hourMarks = [];
  for (let h = 0; h <= 24 * 4; h++) {
    const dt = new Date(Date.UTC(y, m - 1, d, 0, h * 15));
    const dtLocal = new Date(dt.getTime() - dt.getTimezoneOffset() * 0); // stays UTC-based, fine for a schematic diagram
    const { altitude, azimuth } = sunPosition(dt, lat, lng);
    if (altitude <= 0) continue;
    const r = radiusM * (1 - altitude / 90);
    const az = azimuth * Math.PI / 180;
    const dx = r * Math.sin(az), dy = r * Math.cos(az);
    const plng = lng + dx / (111320 * Math.cos(lat * Math.PI / 180));
    const plat = lat + dy / 111320;
    coords.push([plng, plat]);
    if (h % 8 === 0) hourMarks.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [plng, plat] }, properties: { t: ((Math.round(dt.getUTCHours() + lng / 15) % 24 + 24) % 24) + ':00' } });
  }
  return {
    line: { type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: {} },
    marks: { type: 'FeatureCollection', features: hourMarks }
  };
}


function windParticleGeoJSON(lat, lng, bearingDeg, radiusM, n) {
  if (!windParticles.length) for (let i = 0; i < n; i++) windParticles.push({ t: Math.random() * radiusM * 2, off: (Math.random() - 0.5) * radiusM * 1.4 });
  const az = bearingDeg * Math.PI / 180, ux = Math.sin(az), uy = Math.cos(az), px = -uy, py = ux;
  const mLng = 111320 * Math.cos(lat * Math.PI / 180);
  const at = (s, off) => [lng + (s * ux + off * px) / mLng, lat + (s * uy + off * py) / 111320];
  const feats = windParticles.map(p => {
    p.t += 5;
    if (p.t > radiusM * 2) { p.t = 0; p.off = (Math.random() - 0.5) * radiusM * 1.4; }
    const s = p.t - radiusM;
    return { type: 'Feature', geometry: { type: 'LineString', coordinates: [at(s - 22, p.off), at(s, p.off)] }, properties: {} };
  });
  return { type: 'FeatureCollection', features: feats };
}


async function open3D() {
  const wrap = $('#view3dWrap');
  const lat = currentSite.lat, lng = currentSite.lng;
  const todayStr = new Date().toISOString().slice(0, 10);
  wrap.innerHTML = `<div class="section-card">
    <h2>3D view</h2>
    <p class="lede">Buildings and vegetation nearby (OpenStreetMap), the sun's path across the sky for the chosen date, and an indicative wind animation. Drag to orbit, scroll to zoom. Building heights are estimates, same caveats as the cross-section.</p>
    <div class="view3d-controls">
      <label>Sun-path date <input type="date" id="sunDate" value="${todayStr}"></label>
      <button class="quiet" id="windToggle" type="button">Start wind animation</button>
      <label>Rotate <input type="range" id="bearingSlider" min="0" max="360" value="0"></label>
      <label>Tilt <input type="range" id="pitchSlider" min="0" max="75" value="60"></label>
    </div>
    <div id="map3d"></div>
    <div class="section-legend">
      <span><i class="swatch" style="background:var(--accent);opacity:.6"></i>Buildings</span>
      <span><i class="swatch" style="background:#2F855A;opacity:.6"></i>Vegetation / trees</span>
      <span><i class="swatch" style="background:#F2B705"></i>Sun path (ring = time of day, closer to centre = higher in sky)</span>
      <span><i class="swatch" style="background:#7EC8E3"></i>Wind (toward prevailing direction)</span>
      <span>Data quality: buildings ${qualityBadge('buildings')} trees ${qualityBadge('trees')} sun path ${qualityBadge('sun')} wind ${qualityBadge('wind3d')}</span>
    </div>
  </div>`;

  map3d = new maplibregl.Map({
    container: 'map3d',
    style: { version: 8, sources: { base: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, attribution: 'Tiles &copy; Esri' } }, layers: [{ id: 'base', type: 'raster', source: 'base' }] },
    center: [lng, lat], zoom: 17.2, pitch: 60, bearing: 0, antialias: false
  });
  map3d.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-left');

  const siteEl = document.createElement('div');
  siteEl.style.cssText = 'width:16px;height:16px;border-radius:50%;background:#E8590C;border:2px solid #fff;box-shadow:0 0 0 2px rgba(0,0,0,.25)';
  new maplibregl.Marker({ element: siteEl }).setLngLat([lng, lat]).addTo(map3d);

  map3d.on('style.load', async () => {
    let feats;
    try { feats = await loadBuildingFootprints(lat, lng, RADIUS_M); }
    catch (e) { feats = { buildings: [], veg: [], trees: [], failed: true }; }

    map3d.addSource('veg', { type: 'geojson', data: { type: 'FeatureCollection', features: feats.veg } });
    map3d.addLayer({ id: 'veg', type: 'fill', source: 'veg', paint: { 'fill-color': '#2F855A', 'fill-opacity': .45 } });

    map3d.addSource('trees', { type: 'geojson', data: { type: 'FeatureCollection', features: feats.trees } });
    

    bldFeats = applyBuildingOverrides(feats.buildings);
    map3d.addSource('buildings', { type: 'geojson', data: { type: 'FeatureCollection', features: bldFeats } });
    map3d.addLayer({ id: 'buildings', type: 'fill-extrusion', source: 'buildings', paint: {
      'fill-extrusion-color': ['case', ['==', ['get', 'status'], 'edited'], ['interpolate', ['linear'], ['get', 'height'], 0, '#F4B183', 30, '#E8590C', 100, '#7A2A00'], ['==', ['get', 'status'], 'estimated'], ['interpolate', ['linear'], ['get', 'height'], 0, '#C3CCD6', 30, '#8FA3B8', 100, '#4A5B6E'], ['interpolate', ['linear'], ['get', 'height'], 0, '#9BBAB7', 30, '#0B6E6E', 100, '#14323A']], 'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-base': 0, 'fill-extrusion-opacity': ['case', ['get', 'tagged'], 0.85, 0.6]
    } });

    map3d.on('click', e => {
      try {
        const k = 6, hit = map3d.queryRenderedFeatures([[e.point.x - k, e.point.y - k], [e.point.x + k, e.point.y + k]], { layers: ['buildings'] });
        if (!hit.length) { setStatus('No building under that click. Click a roof or wall, or use the building list under the 3D map.'); return; }
        const f = hit[0], full = bldFeats.find(x => x.properties.id === f.properties.id) || f;
        const pop = new maplibregl.Popup({ maxWidth: '270px' }).setLngLat(e.lngLat);
        pop.setDOMContent(buildingPopup(full, () => pop.remove())).addTo(map3d);
        setStatus('Building ' + full.properties.id + ' selected.');
      } catch (err) { setStatus('Building click error: ' + err.message); }
    });
    map3d.on('mousemove', e => { try { map3d.getCanvas().style.cursor = map3d.queryRenderedFeatures(e.point, { layers: ['buildings'] }).length ? 'pointer' : ''; } catch (err) {} });
    renderBuildingList();
    { const lg2 = document.querySelector('#view3dWrap .section-legend');
      if (lg2) lg2.insertAdjacentHTML('beforeend', '<span><i class="swatch" style="background:#0B6E6E"></i>recorded height</span><span><i class="swatch" style="background:#8FA3B8"></i>estimated height</span><span><i class="swatch" style="background:#E8590C"></i>corrected by you (click any building to set its height)</span>'); }
    map3d.addSource('trees3d', { type: 'geojson', data: { type: 'FeatureCollection', features: feats.treeSolids || [] } });
    map3d.addLayer({ id: 'trees3d', type: 'fill-extrusion', source: 'trees3d', paint: { 'fill-extrusion-color': ['match', ['get', 'kind'], 'trunk', '#6b4a2b', '#2F855A'], 'fill-extrusion-base': ['get', 'base'], 'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-opacity': .9 } });
    const bd = currentSite && currentSite.boundary;
    if (bd && bd.points && bd.points.length > 2) {
      const ring = bd.points.map(p => [p.lng, p.lat]); ring.push(ring[0]);
      map3d.addSource('siteb', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: {} } });
      map3d.addLayer({ id: 'siteb-fill', type: 'fill', source: 'siteb', paint: { 'fill-color': '#E8590C', 'fill-opacity': .25 } }, 'buildings');
      map3d.addLayer({ id: 'siteb-line', type: 'line', source: 'siteb', paint: { 'line-color': '#E8590C', 'line-width': 4 } }, 'buildings');
      map3d.fitBounds([[bd.bounds.west, bd.bounds.south], [bd.bounds.east, bd.bounds.north]], { padding: 80, maxZoom: 19, pitch: 60, duration: 0 });
    }
    const lg = document.querySelector('#view3dWrap .section-legend');
    if (lg) lg.insertAdjacentHTML('beforeend', '<span>' + (feats.failed ? 'Buildings could not be loaded just now.' : feats.buildings.length + ' buildings, ' + feats.buildings.filter(b => b.properties.tagged).length + ' with a recorded height, the rest estimated from building type and footprint. Trees: ' + (feats.nMapped || 0) + ' mapped, ' + (feats.nEst || 0) + ' estimated from vegetation areas') + '</span>');
    drawSunPath($('#sunDate').value);
  });

  $('#sunDate').addEventListener('change', e => drawSunPath(e.target.value));
  $('#windToggle').addEventListener('click', toggleWind);
  $('#bearingSlider').oninput = e => map3d.setBearing(+e.target.value);
  $('#pitchSlider').oninput = e => map3d.setPitch(+e.target.value);
  map3d.on('rotate', () => { const b = $('#bearingSlider'); if (b) b.value = (map3d.getBearing() + 360) % 360; });
}


function drawSunPath(dateStr) {
  if (!map3d || !currentSite || !lastResult) return;
  const { line, marks } = sunPathGeoJSON(dateStr, currentSite.lat, currentSite.lng, RADIUS_M * 1.6);
  const setup = () => {
    if (map3d.getSource('sunline')) { map3d.getSource('sunline').setData(line); map3d.getSource('sunmarks').setData(marks); }
    else {
      map3d.addSource('sunline', { type: 'geojson', data: line });
      map3d.addLayer({ id: 'sunline-halo', type: 'line', source: 'sunline', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#FFFFFF', 'line-width': 12, 'line-opacity': .6 } });
      map3d.addLayer({ id: 'sunline', type: 'line', source: 'sunline', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#F2B705', 'line-width': 6 } });
      map3d.addSource('sunmarks', { type: 'geojson', data: marks });
      map3d.addLayer({ id: 'sunmarks', type: 'circle', source: 'sunmarks', paint: { 'circle-radius': 9, 'circle-color': '#F2B705', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
    }
    sunMarkers.forEach(m => m.remove()); sunMarkers = [];
    marks.features.forEach(f => {
      const d = document.createElement('div');
      d.textContent = f.properties.t;
      d.style.cssText = 'font:700 12px "Public Sans",sans-serif;color:#6b4e00;background:rgba(255,255,255,.9);padding:1px 6px;border-radius:3px;border:1px solid #F2B705;pointer-events:none;margin-top:-22px';
      sunMarkers.push(new maplibregl.Marker({ element: d }).setLngLat(f.geometry.coordinates).addTo(map3d));
    });
  };
  try { setup(); } catch (e) { map3d.once('style.load', setup); }
}


function toggleWind() {
  const btn = $('#windToggle');
  if (windTimer) {
    clearInterval(windTimer); windTimer = null; windParticles = [];
    if (map3d && map3d.getLayer('wind')) { map3d.removeLayer('wind'); map3d.removeSource('wind'); }
    btn.textContent = 'Start wind animation';
    return;
  }
  const bearing = lastResult && lastResult.climate ? (lastResult.climate.windTop * 22.5 + 180) % 360 : 0; // animate air moving TOWARD the leeward side
  const initial = windParticleGeoJSON(currentSite.lat, currentSite.lng, bearing, RADIUS_M * 0.7, 70);
  map3d.addSource('wind', { type: 'geojson', data: initial });
  map3d.addLayer({ id: 'wind', type: 'line', source: 'wind', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#4FA8D8', 'line-width': 3, 'line-opacity': .85 } });
  windTimer = setInterval(() => {
    const gj = windParticleGeoJSON(currentSite.lat, currentSite.lng, bearing, RADIUS_M * 0.7, 70);
    if (map3d.getSource('wind')) map3d.getSource('wind').setData(gj);
  }, 90);
  btn.textContent = 'Stop wind animation';
}


function ringAreaM2(ring) {
  const la0 = ring[0][1], kx = 111320 * Math.cos(la0 * Math.PI / 180), ky = 111320;
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) a += (ring[i][0] * kx) * (ring[i + 1][1] * ky) - (ring[i + 1][0] * kx) * (ring[i][1] * ky);
  return Math.abs(a) / 2;
}

function inPoly(x, y, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    if ((ring[i][1] > y) !== (ring[j][1] > y) && x < (ring[j][0] - ring[i][0]) * (y - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) c = !c;
  }
  return c;
}

function estBuildingHeight(t, ring) {
  const num = v => { const x = parseFloat(String(v || '').replace(',', '.')); return x > 0 ? x : 0; };
  const h = num(t.height) || num(t['building:height']);
  if (h) return { h, tagged: true };
  const lv = num(t['building:levels']);
  if (lv) return { h: lv * 3.2 + (num(t['roof:levels']) ? 2 : 0), tagged: true };
  if (BTYPE_H[t.building]) return { h: BTYPE_H[t.building], tagged: false };
  const a = ringAreaM2(ring);
  return { h: a < 60 ? 4 : a < 200 ? 7 : a < 800 ? 10 : 14, tagged: false };
}


function bhLoad() { try { return JSON.parse(localStorage.getItem(BH_KEY) || '{}'); } catch (e) { return {}; } }

function bhSave(o) { try { localStorage.setItem(BH_KEY, JSON.stringify(o)); } catch (e) {} if (lastResult) lastResult.heightOverrides = o; }

function applyBuildingOverrides(feats) {
  const o = bhLoad();
  feats.forEach(f => {
    const p = f.properties, v = o[p.id];
    if (p.est === undefined) p.est = p.height;
    if (v > 0) { p.height = v; p.status = 'edited'; } else { p.height = p.est; p.status = p.tagged ? 'recorded' : 'estimated'; }
  });
  return feats;
}

function refreshBuildings() { if (map3d && map3d.getSource && map3d.getSource('buildings')) map3d.getSource('buildings').setData({ type: 'FeatureCollection', features: bldFeats }); renderBuildingList(); }

function setBuildingHeight(id, h) {
  if (!(h > 0 && h <= 500)) return false;
  const o = bhLoad(); o[id] = h; bhSave(o);
  const f = bldFeats.find(x => x.properties.id === id);
  if (f) { f.properties.height = h; f.properties.status = 'edited'; }
  refreshBuildings(); return true;
}

function resetBuildingHeight(id) {
  const o = bhLoad(); delete o[id]; bhSave(o);
  const f = bldFeats.find(x => x.properties.id === id);
  if (f) { f.properties.height = f.properties.est; f.properties.status = f.properties.tagged ? 'recorded' : 'estimated'; }
  refreshBuildings();
}

function buildingPopup(f, done) {
  const p = f.properties, box = document.createElement('div');
  box.style.cssText = 'font:13px "Public Sans",sans-serif;color:#16324F;min-width:210px';
  const status = p.status === 'edited' ? 'Corrected by you' : p.status === 'recorded' ? 'Height recorded in OpenStreetMap' : 'Height estimated';
  box.innerHTML = `<b>Building ${p.id}</b><div style="color:#555;margin:2px 0 6px">${status}: ${(+p.height).toFixed(1)} m${p.status === 'edited' ? ' (estimate was ' + (+p.est).toFixed(1) + ' m)' : ''}</div>` +
    `<label>Height (m) <input type="text" size="5" class="bh-m" value="${(+p.height).toFixed(1)}"></label> <label>or storeys <input type="text" size="3" class="bh-s"></label>` +
    `<div style="margin-top:8px;display:flex;gap:6px"><button type="button" class="bh-set" style="padding:5px 10px;font-size:12px">Set height</button>${p.status === 'edited' ? '<button type="button" class="bh-reset" style="padding:5px 10px;font-size:12px">Reset</button>' : ''}</div>` +
    `<div style="color:#555;margin-top:6px;font-size:11px">The footprint keeps its exact shape. Only the height changes. Roofs are drawn flat, and storeys count as 3 m each.</div>`;
  box.querySelector('.bh-set').onclick = () => {
    const st = parseFloat(box.querySelector('.bh-s').value.replace(/[^0-9.]/g, '')), m = parseFloat(box.querySelector('.bh-m').value.replace(/[^0-9.]/g, ''));
    const h = st > 0 ? st * 3 : m;
    if (setBuildingHeight(p.id, h)) done(); else box.querySelector('.bh-m').style.borderColor = '#B02A2A';
  };
  const rb = box.querySelector('.bh-reset'); if (rb) rb.onclick = () => { resetBuildingHeight(p.id); done(); };
  return box;
}


function ringCentre(ring) { let x = 0, y = 0; ring.forEach(p => { x += p[0]; y += p[1]; }); return [x / ring.length, y / ring.length]; }

function renderBuildingList() {
  const card = document.querySelector('#view3dWrap .section-card');
  if (!card || !currentSite) return;
  let box = document.getElementById('bldList');
  if (!box) { box = document.createElement('div'); box.id = 'bldList'; card.appendChild(box); }
  const kx = 111320 * Math.cos(currentSite.lat * Math.PI / 180);
  const rows = bldFeats.map(f => { const c = ringCentre(f.geometry.coordinates[0]); return { f, c, d: Math.hypot((c[0] - currentSite.lng) * kx, (c[1] - currentSite.lat) * 111320) }; }).sort((a, b) => a.d - b.d).slice(0, 30);
  box.innerHTML = '<h2>Building heights</h2><p class="small">The 30 nearest buildings. Type a height in metres and press Enter, or press Zoom to find the building in 3D.</p>';
  rows.forEach(({ f, c, d }) => {
    const p = f.properties, r = document.createElement('div');
    r.style.cssText = 'display:grid;grid-template-columns:1fr 64px auto;gap:6px;align-items:center;padding:5px 0;border-bottom:1px solid var(--line);font-size:.8rem';
    const st = p.status === 'edited' ? 'corrected' : p.status === 'recorded' ? 'recorded' : 'estimated';
    r.innerHTML = `<span>#${p.id} · ${Math.round(d)} m away · ${st}</span><input type="text" value="${(+p.height).toFixed(1)}" style="font:inherit;padding:2px 4px;border:1px solid var(--line);background:var(--paper);color:var(--ink);width:64px"><button type="button" class="quiet" style="padding:3px 8px;font-size:.75rem">Zoom</button>`;
    const inp = r.querySelector('input');
    inp.onkeydown = e => { if (e.key === 'Enter') { const v = parseFloat(inp.value.replace(/[^0-9.]/g, '')); if (!setBuildingHeight(p.id, v)) inp.style.borderColor = '#B02A2A'; } };
    r.querySelector('button').onclick = () => map3d.flyTo({ center: c, zoom: 19, pitch: 60, duration: 800 });
    box.appendChild(r);
  });
}

