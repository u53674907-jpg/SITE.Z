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
  boundaryMode = false;
  $('#drawBoundary').textContent = 'Draw site boundary';
  const btn = $('#finishBoundary'); if (btn) btn.remove();
  if (boundaryLine) { map.removeLayer(boundaryLine); boundaryLine = null; }
  if (boundaryPoly) map.removeLayer(boundaryPoly);
  boundaryPoly = L.polygon(boundaryPts, { color: '#E8590C', weight: 2, fillOpacity: .12 }).addTo(map);
  const centroid = { lat: boundaryPts.reduce((s, p) => s + p.lat, 0) / boundaryPts.length, lng: boundaryPts.reduce((s, p) => s + p.lng, 0) / boundaryPts.length };
  const lats = boundaryPts.map(p => p.lat), lngs = boundaryPts.map(p => p.lng);
  siteBoundary = {
    points: boundaryPts.slice(), area: polygonArea(boundaryPts),
    bounds: { south: Math.min(...lats), north: Math.max(...lats), west: Math.min(...lngs), east: Math.max(...lngs) }
  };
  boundaryPts = [];
  analyse(centroid.lat, centroid.lng);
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
