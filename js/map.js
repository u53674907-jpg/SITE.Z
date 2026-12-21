/* map.js - Map helpers: drawing a boundary, address lookup, contours.
   Functions only. Nothing here runs until boot.js calls it, so file order does not matter. */

function offerPoint(ll) {
  const box = document.createElement('div');
  const t = document.createElement('div');
  t.style.cssText = 'font:600 13px "Public Sans",sans-serif;margin-bottom:6px';
  t.textContent = ll.lat.toFixed(5) + ', ' + ll.lng.toFixed(5);
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = 'Analyse this point'; b.style.cssText = 'padding:6px 10px;font-size:13px';
  b.addEventListener('click', () => {
    map.closePopup();
    siteBoundary = null;
    if (boundaryPoly) { map.removeLayer(boundaryPoly); boundaryPoly = null; }
    analyse(ll.lat, ll.lng);
  });
  box.appendChild(t); box.appendChild(b);
  L.popup().setLatLng(ll).setContent(box).openOn(map);
}


function handleBoundaryClick(latlng) {
  boundaryPts.push(latlng);
  if (boundaryLine) map.removeLayer(boundaryLine);
  boundaryLine = L.polyline(boundaryPts, { color: '#E8590C', weight: 2, dashArray: '4 4' }).addTo(map);
  setStatus(`${boundaryPts.length} point${boundaryPts.length > 1 ? 's' : ''} — click to add more, or press Finish boundary.`);
}


function polygonArea(pts) {
  const refLat = pts.reduce((s, p) => s + p.lat, 0) / pts.length;
  const refLng = pts.reduce((s, p) => s + p.lng, 0) / pts.length;
  const xy = pts.map(p => metersXY(p.lat, p.lng, refLat, refLng));
  let a = 0;
  for (let i = 0; i < xy.length; i++) { const j = (i + 1) % xy.length; a += xy[i].x * xy[j].y - xy[j].x * xy[i].y; }
  return Math.abs(a) / 2;
}


function finishBoundary() {
  if (boundaryPts.length < 3) { setStatus('Add at least 3 points before finishing.'); return; }
  const prev = boundaryPoly;
  boundaryMode = false;
  $('#drawBoundary').textContent = 'Draw site boundary';
  const btn = $('#finishBoundary'); if (btn) btn.remove();
  if (boundaryLine) { map.removeLayer(boundaryLine); boundaryLine = null; }
  if (boundaryPoly) map.removeLayer(boundaryPoly);
  boundaryPoly = L.polygon(boundaryPts, { color: '#E8590C', weight: 2, fillOpacity: .12 }).addTo(map);
  enableBoundaryEdit(boundaryPoly);
  const centroid = { lat: boundaryPts.reduce((s, p) => s + p.lat, 0) / boundaryPts.length, lng: boundaryPts.reduce((s, p) => s + p.lng, 0) / boundaryPts.length };
  const lats = boundaryPts.map(p => p.lat), lngs = boundaryPts.map(p => p.lng);
  siteBoundary = {
    points: boundaryPts.slice(), area: polygonArea(boundaryPts),
    bounds: { south: Math.min(...lats), north: Math.max(...lats), west: Math.min(...lngs), east: Math.max(...lngs) }
  };
  boundaryPts = [];
  analyse(centroid.lat, centroid.lng);
  if (boundaryPoly && boundaryPoly !== prev) {
    const bp = boundaryPoly;
    record({
      undo() { map.removeLayer(bp); if (boundaryPoly === bp) boundaryPoly = null; setStatus('Boundary removed. Results stay until you pick another site.'); },
      redo() { bp.addTo(map); boundaryPoly = bp; enableBoundaryEdit(bp); }
    });
  }
}


function setStatus(t) { $('#status').textContent = t; }


function roseSVG(bins) {
  const max = Math.max(...bins), cx = 100, cy = 100, R = 76;
  const pt = (deg, r) => `${(cx + r * Math.sin(deg * Math.PI / 180)).toFixed(1)},${(cy - r * Math.cos(deg * Math.PI / 180)).toFixed(1)}`;
  let petals = '';
  bins.forEach((v, i) => {
    const r = max ? (v / max) * R : 0;
    petals += `<polygon points="${cx},${cy} ${pt(i * 22.5 - 10, r)} ${pt(i * 22.5 + 10, r)}" fill="currentColor" opacity=".85"/>`;
  });
  return `<svg class="rose" viewBox="0 0 200 200" role="img" aria-label="Wind rose showing how often wind blows from each direction">
    <circle cx="100" cy="100" r="76" fill="none" style="stroke:var(--line)"/><circle cx="100" cy="100" r="38" fill="none" style="stroke:var(--line)"/>
    ${petals}
    <text x="100" y="13" text-anchor="middle">N</text><text x="190" y="104" text-anchor="middle">E</text>
    <text x="100" y="196" text-anchor="middle">S</text><text x="10" y="104" text-anchor="middle">W</text></svg>`;
}

function rainBars(w) {
  if (!Array.isArray(w) || !w.length) return `<div class="note">No rainfall data available for this window.</div>`;
  const max = Math.max(...w);
  if (max <= 0) return `<div class="note">No rain recorded in the last 90 days.</div>`;
  const W = 300, H = 90, bw = W / w.length;
  const bars = w.map((v, i) => { const h = Math.max(2, v / max * (H - 20)); return `<rect x="${(i * bw + 2).toFixed(1)}" y="${(H - 14 - h).toFixed(1)}" width="${(bw - 4).toFixed(1)}" height="${h.toFixed(1)}" rx="2" style="fill:var(--accent)"><title>Week ${i + 1}: ${v.toFixed(0)} mm</title></rect><text x="${(i * bw + bw / 2).toFixed(1)}" y="${H - 3}" text-anchor="middle" font-size="8" style="fill:var(--muted)">${i + 1}</text>`; }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:340px;height:auto;display:block;margin:8px 0" role="img" aria-label="Rainfall by week, last 90 days"><text x="0" y="8" font-size="8" style="fill:var(--muted)">${max.toFixed(0)} mm</text>${bars}</svg>`;
}

function drawGrid(T) {
  shadeGroup.clearLayers();
  const range = T.max - T.min || 1;
  for (let i = 0; i < T.n; i++) for (let j = 0; j < T.n; j++) {
    const z = T.z[i * T.n + j], t = (z - T.min) / range;
    const cLat = T.centerLat + (2 - i) * T.dLat, cLng = T.centerLng + (j - 2) * T.dLng;
    L.rectangle([[cLat - T.dLat / 2, cLng - T.dLng / 2], [cLat + T.dLat / 2, cLng + T.dLng / 2]], {
      weight: 0, fillColor: shadeColor(t), fillOpacity: .45
    }).bindTooltip(z.toFixed(0) + ' m').addTo(shadeGroup);
  }
}


async function reverseAddress(lat, lng) {
  try {
    const r = await getJSON(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=18&lat=${lat}&lon=${lng}`);
    return r && r.display_name ? r.display_name : null;
  } catch (e) { return null; }
}


function niceStep(range) {
  const raw = range / 8, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
}

function boundaryFromLayer(l) {
  if (l.getRadius) {
    const c = l.getLatLng(), r = l.getRadius(), pts = [];
    for (let i = 0; i < 48; i++) {
      const a = i / 48 * 2 * Math.PI;
      pts.push(L.latLng(c.lat + r / 111320 * Math.cos(a), c.lng + r / (111320 * Math.cos(c.lat * Math.PI / 180)) * Math.sin(a)));
    }
    return pts;
  }
  const ring = l.getLatLngs()[0];
  return ring ? ring.map(p => L.latLng(p.lat, p.lng)) : null;
}
function enableBoundaryEdit(poly) {
  if (!map.pm || !poly) return;
  try { poly.pm.enable({ allowSelfIntersection: false }); poly.pm.enableLayerDrag(); } catch (e) { return; }
  poly._snap = getGeom(poly);
  poly.on('pm:edit pm:dragend', () => boundaryEdited(poly));
}
function boundaryEdited(poly) {
  const before = poly._snap, after = getGeom(poly);
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  poly._snap = after;
  record({
    undo() { setGeom(poly, before); poly._snap = before; refreshBoundary(poly); },
    redo() { setGeom(poly, after); poly._snap = after; refreshBoundary(poly); }
  });
  refreshBoundary(poly);
}
let boundaryTimer = null;
function refreshBoundary(poly) {
  const ring = poly.getLatLngs()[0].map(p => L.latLng(p.lat, p.lng));
  const lats = ring.map(p => p.lat), lngs = ring.map(p => p.lng);
  siteBoundary = { points: ring, area: polygonArea(ring), bounds: { south: Math.min(...lats), north: Math.max(...lats), west: Math.min(...lngs), east: Math.max(...lngs) } };
  setStatus('Boundary changed. Updating the analysis…');
  clearTimeout(boundaryTimer);
  boundaryTimer = setTimeout(() => { if (boundaryPoly === poly) analyse(lats.reduce((a, b) => a + b, 0) / lats.length, lngs.reduce((a, b) => a + b, 0) / lngs.length); }, 1200);
}

/* ---- Measure tool: distance, bearing, perimeter and area ---- */
function haversine(a, b) {
  const R = 6371008.8, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function bearingDeg(a, b) {
  const r = Math.PI / 180, f1 = a.lat * r, f2 = b.lat * r, dl = (b.lng - a.lng) * r;
  return (Math.atan2(Math.sin(dl) * Math.cos(f2), Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl)) / r + 360) % 360;
}
function pathLength(pts, closed) { let d = 0; for (let i = 1; i < pts.length; i++) d += haversine(pts[i - 1], pts[i]); if (closed && pts.length > 2) d += haversine(pts[pts.length - 1], pts[0]); return d; }
function fmtLen(m) { return m >= 1000 ? (m / 1000).toFixed(2) + ' km' : m.toFixed(1) + ' m'; }
function fmtArea(m2) { return m2 >= 10000 ? (m2 / 10000).toFixed(2) + ' ha (' + Math.round(m2).toLocaleString('en') + ' m²)' : Math.round(m2).toLocaleString('en') + ' m²'; }
function clearMeasure() { measureLayer.clearLayers(); measurePts = []; measureClosed = false; }
function startMeasure() {
  clearMeasure(); measureMode = true;
  setStatus('Measure: click points along what you want to measure. Click the first point again to close it and get the area. Undo removes a point. Esc stops.');
}
function measureClick(ll) {
  if (measureClosed) clearMeasure();
  if (measurePts.length >= 3) {
    const a = map.latLngToContainerPoint(ll), b = map.latLngToContainerPoint(measurePts[0]);
    if (a.distanceTo(b) < 12) { measureClosed = true; drawMeasure(); return; }
  }
  measurePts.push({ lat: ll.lat, lng: ll.lng }); drawMeasure();
}
function drawMeasure() {
  measureLayer.clearLayers();
  const pts = measurePts, c = '#E8590C';
  if (!pts.length) { setStatus('Measure: click the first point.'); return; }
  if (measureClosed) L.polygon(pts, { color: c, weight: 3, fillOpacity: .12 }).addTo(measureLayer);
  else if (pts.length > 1) L.polyline(pts, { color: c, weight: 3 }).addTo(measureLayer);
  pts.forEach(p => L.circleMarker(p, { radius: 4, color: c, fillColor: '#fff', fillOpacity: 1, weight: 2 }).addTo(measureLayer));
  const segs = measureClosed ? pts.length : pts.length - 1;
  for (let i = 0; i < segs; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    L.circleMarker({ lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 }, { radius: 0, opacity: 0, fillOpacity: 0 }).bindTooltip(fmtLen(haversine(a, b)), { permanent: true, direction: 'center', className: 'measure-seg' }).addTo(measureLayer);
  }
  const total = pathLength(pts, measureClosed);
  let msg;
  if (measureClosed) msg = 'Perimeter ' + fmtLen(total) + '. Area ' + fmtArea(polygonArea(pts)) + '.';
  else msg = 'Distance ' + fmtLen(total) + (pts.length > 1 ? '. Last segment bearing ' + bearingDeg(pts[pts.length - 2], pts[pts.length - 1]).toFixed(0) + '°' : '') + (pts.length >= 3 ? '. Click the first point to close and get the area.' : '.');
  setStatus(msg);
}
