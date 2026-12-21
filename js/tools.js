/* tools.js - Toolbar, shapes, undo and redo.
   Functions only. Nothing here runs until boot.js calls it, so file order does not matter. */

function shadeColor(t) { return RAMPS[shadeRamp](t); }

function cancelModes() {
  if (boundaryMode) $('#drawBoundary').click();
  if (map.pm) map.pm.disableDraw();
  activeShape = null;
  secMode = false; secPts = [];
  measureMode = false; clearMeasure();
  if (secPreview) { map.removeLayer(secPreview); secPreview = null; }
}

function redrawBoundary() {
  if (boundaryLine) { map.removeLayer(boundaryLine); boundaryLine = null; }
  if (boundaryPts.length) boundaryLine = L.polyline(boundaryPts, { color: '#E8590C', weight: 2, dashArray: '4 4' }).addTo(map);
  setStatus(`${boundaryPts.length} point${boundaryPts.length === 1 ? '' : 's'} placed.`);
}

function noLib() { setStatus('The drawing library did not load. Check your connection and reload.'); }

function setActive() {
  el('tSelect').classList.toggle('on', !boundaryMode && !secMode && !measureMode && !activeShape);
  el('tMeasure').classList.toggle('on', measureMode);
  el('tBoundary').classList.toggle('on', boundaryMode);
  el('tSection').classList.toggle('on', secMode);
  ['Rect', 'Circle'].forEach(n => el('t' + n).classList.toggle('on', activeShape === n));
  const is3d = document.body.classList.contains('mode3d');
  el('t3D').classList.toggle('on', is3d); el('t2D').classList.toggle('on', !is3d);
}

function record(op) { hist.push(op); fut.length = 0; }

function undo() {
  if (measureMode && measurePts.length && !measureClosed) { measurePts.pop(); drawMeasure(); return; }
  if (secMode && secPts.length) { secPts.pop(); if (secPreview) { map.removeLayer(secPreview); secPreview = null; } setStatus('Point removed. Click the first point again.'); return; }
  if (boundaryMode && boundaryPts.length) { boundaryRedo.push(boundaryPts.pop()); redrawBoundary(); return; }
  const op = hist.pop(); if (op) { op.undo(); fut.push(op); }
}

function redo() {
  if (boundaryMode && boundaryRedo.length) { boundaryPts.push(boundaryRedo.pop()); redrawBoundary(); return; }
  const op = fut.pop(); if (op) { op.redo(); hist.push(op); }
}

function getGeom(l) { return l.getRadius ? { c: L.latLng(l.getLatLng()), r: l.getRadius() } : { p: cl(l.getLatLngs()) }; }

function setGeom(l, g) {
  if (g.c) { l.setLatLng(g.c); l.setRadius(g.r); } else l.setLatLngs(cl(g.p));
  try { if (l.pm && l.pm.enabled()) { l.pm.disable(); l.pm.enable({ allowSelfIntersection: false }); } } catch (e) {}
}

function recordLine() {
  if (!lineLayer || lineLayer === lastLineRef) return;
  const ly = lineLayer; lastLineRef = ly;
  record({
    undo() { map.removeLayer(ly); $('#sectionWrap').innerHTML = ''; },
    redo() { ly.addTo(map); lineLayer = ly; const q = ly.getLatLngs(); buildSection(q[0], q[1]); }
  });
}
