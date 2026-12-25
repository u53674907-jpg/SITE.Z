/* export.js - SVG, PDF and report export.
   Functions only. Nothing here runs until boot.js calls it, so file order does not matter. */

function resolveVars(markup, el) {
  const cs = getComputedStyle(el);
  for (let i = 0; i < 6 && /var\(/.test(markup); i++)
    markup = markup.replace(/var\((--[\w-]+)\s*(?:,\s*([^()]*))?\)/g, (m, name, fb) => cs.getPropertyValue(name).trim() || (fb ? fb.trim() : '#000000'));
  return markup;
}

function svgMarkup(svgEl) {
  let m = svgEl.outerHTML;
  if (!/^<svg[^>]*xmlns=/.test(m)) m = m.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  const vb = (svgEl.getAttribute('viewBox') || '0 0 900 360').split(/\s+/).map(Number);
  return { markup: resolveVars(m, svgEl), w: vb[2], h: vb[3] };
}

function siteLabel() { if (!currentSite) return ''; const c = currentSite.lat + ', ' + currentSite.lng; return currentSite.address ? currentSite.address + ' (' + c + ')' : c; }

function downloadFile(name, text, mime) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

function framedSVG(svgEl, info) {
  const { markup, w, h } = svgMarkup(svgEl), tb = 64, pad = 16, W = w + pad * 2, H = h + tb + pad * 2, ty = pad + h + 6;
  const inner = markup.replace(/^<svg/, `<svg x="${pad}" y="${pad}" width="${w}" height="${h}"`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Public Sans, Arial, sans-serif">
<rect width="${W}" height="${H}" fill="#ffffff"/>
${inner}
<rect x="${pad}" y="${ty}" width="${w}" height="${tb - 6}" fill="none" stroke="#16324F" stroke-width="1.2"/>
<text x="${pad + 10}" y="${ty + 22}" font-size="16" font-weight="700" fill="#16324F">${xe(info.title)}</text>
<text x="${pad + 10}" y="${ty + 40}" font-size="11" fill="#555555">${xe(info.sub)}</text>
<text x="${pad + 10}" y="${ty + 54}" font-size="9" fill="#555555">${xe(info.data || sectionDataNote(info.title))}</text>
<text x="${pad + w - 10}" y="${ty + 22}" text-anchor="end" font-size="12" fill="#16324F">${xe(info.r1)}</text>
<text x="${pad + w - 10}" y="${ty + 40}" text-anchor="end" font-size="10" fill="#555555">${xe(info.r2)}</text>
</svg>`;
}

function exportSection(fmt) {
  const svg = document.querySelector('#sectionWrap svg');
  if (!svg) { setStatus('Draw a section first.'); return; }
  if (fmt === 'pdf') { printReport(['section']); return; }
  downloadFile(`site-z-${secTab}-section-1to${secScale}.svg`, framedSVG(svg, {
    title: 'SITE.Z · ' + SEC_NAMES[secTab], sub: siteLabel(),
    r1: 'Scale 1 : ' + secScale + ' · ' + new Date().toISOString().slice(0, 10),
    r2: 'Screening level only, not for construction' + (secTab === 'geo' ? ' · ILLUSTRATIVE DATA' : '')
  }), 'image/svg+xml');
  setStatus('Section exported as SVG.');
}

function sectionTabSVGs() {
  if (!secData) return null;
  const { elevs, n, len, S } = secData;
  return [[SEC_NAMES.cross, sectionSVG(elevs, n, len, S.feats, secScale, S.water)], [SEC_NAMES.topo, topoSVG(elevs, n, len, secScale)], [SEC_NAMES.geo, geoSVG(elevs, n, len, secScale, secGeo)]];
}

function reportHTML(parts) {
  const css = '@import url("' + new URL('styles.css', location.href).href + '");\n' + [...document.querySelectorAll('style')].map(x => x.textContent).join('\n'), when = new Date().toISOString().slice(0, 10);
  let body = `<div class="rp-head"><div class="rp-brand">SITE.Z</div><h1>Site brief</h1><div>${xe(siteLabel())}</div><div class="small">${when} · Screening-level data from free public sources. Not for construction or design decisions.</div></div>`;
  if (parts.includes('summary')) body += `<div class="rp-out">${$('#out').innerHTML}</div>`;
  if (parts.includes('section')) {
    const t = sectionTabSVGs();
    body += t ? (parts.includes('summary') ? '<div class="pb"></div>' : '') + `<h2>Sections</h2><p class="small">Drawn along the line you chose on the map, drawn to a nominal 1 : ${secScale}. Printed size varies with the paper, so use the SVG export for true scale. The geological section is illustrative.</p>` + t.map(([nm, sv]) => `<div class="rp-fig"><h3>${nm}</h3>${sv}</div>`).join('') : '<p>No section has been drawn yet.</p>';
  }
  if (parts.includes('stack')) {
    const planes = [...document.querySelectorAll('#stkBody .stk-plane')];
    body += planes.length ? (parts.length > 1 ? '<div class="pb"></div>' : '') + '<h2>Layer maps</h2><p class="small">Scale 1 : ' + stackRatio + '. Layers marked illustrative are made up.</p><div class="rp-planes">' + planes.map(pl => pl.outerHTML).join('') + '</div>' : (parts.length === 1 ? '<p>Open the layer stack first.</p>' : '');
  }
  body += dataSourcesHTML();
  body += '<p class="small rp-foot">Elevation comes from a roughly 90 m grid, flood values from a 5 km river model and climate from reanalysis data. Confirm anything that drives a design or cost decision with a survey, official hazard maps and the responsible engineer.</p>';
  return `<!doctype html><html data-theme="light"><head><meta charset="utf-8"><title>SITE.Z site brief ${xe(currentSite ? currentSite.lat + ', ' + currentSite.lng : '')}</title><link href="https://fonts.googleapis.com/css2?family=Archivo:wght@500;700&family=Public+Sans:wght@400;600&display=swap" rel="stylesheet"><style>${css}</style><style>${PRINT_CSS}</style></head><body>${body}</body></html>`;
}

function printReport(parts) {
  if (!currentSite) { setStatus('Pick a site first.'); return; }
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;left:-9999px;top:0;width:210mm;height:297mm;border:0';
  f.srcdoc = reportHTML(parts);
  f.onload = () => setTimeout(() => {
    try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { setStatus('Could not open the print dialog: ' + e.message); }
    setTimeout(() => f.remove(), 120000);
  }, 700);
  document.body.appendChild(f);
  setStatus('Opening the print dialog. Choose "Save as PDF" as the destination.');
}

function downloadText(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: type || 'image/svg+xml' }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function niceLen(m) { const p = Math.pow(10, Math.floor(Math.log10(m))), f = m / p; return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p; }

function exportStackSVG() {
  const X = stackExport;
  if (!X) { setStatus('Open the layer stack first, then export.'); return; }
  const W = X.W, pad = 30, head = 112, vbW = W + pad * 2, vbH = W + pad + head;
  const order = ['terrain', 'geology', 'fire', 'value', 'green', 'water', 'built', 'roads', 'paths', 'transit', 'ped'];
  const hidden = ['geology', 'fire', 'value', 'ped'];
  const names = Object.fromEntries(X.shown.map(([id, n]) => [id, n]));
  const layers = order.filter(id => names[id]).map(id =>
    `<g id="layer-${id}" inkscape:label="${names[id]}" inkscape:groupmode="layer"${hidden.includes(id) ? ' style="display:none"' : ''}>${svgFix(X.body[id]())}</g>`).join('\n');
  const metres = X.R * 2, bar = niceLen(metres * 0.25), barPx = bar / metres * W;
  const mm = (79.4 / 400);
  const c = currentSite;
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${(vbW * mm).toFixed(1)}mm" height="${(vbH * mm).toFixed(1)}mm" viewBox="0 0 ${vbW} ${vbH}" font-family="Arial, Helvetica, sans-serif">
<rect width="${vbW}" height="${vbH}" fill="#FFFFFF"/>
<defs><clipPath id="plan-clip"><rect x="0" y="0" width="${W}" height="${W}"/></clipPath></defs>
<g id="plan" transform="translate(${pad},${pad})"><g clip-path="url(#plan-clip)">
${layers}
<g id="site-boundary" inkscape:label="Site boundary" inkscape:groupmode="layer">${svgFix(X.outline)}</g>
</g><rect width="${W}" height="${W}" fill="none" stroke="#16324F" stroke-width="1"/></g>
<g id="north-arrow" transform="translate(${vbW - pad - 22},${pad + 36})"><path d="M0,-24 L9,10 L0,3 L-9,10Z" fill="#16324F"/><text y="26" text-anchor="middle" font-size="11" fill="#16324F">N</text></g>
<g id="scale-bar" transform="translate(${pad},${pad + W + 18})"><rect width="${(barPx / 2).toFixed(1)}" height="5" fill="#16324F"/><rect x="${(barPx / 2).toFixed(1)}" width="${(barPx / 2).toFixed(1)}" height="5" fill="#FFFFFF" stroke="#16324F" stroke-width=".8"/>
<text y="17" font-size="8" fill="#16324F">0</text><text x="${barPx.toFixed(1)}" y="17" font-size="8" text-anchor="end" fill="#16324F">${bar} m</text></g>
<g id="title-block" fill="#16324F" font-size="8"><text x="${pad}" y="${pad + W + 46}" font-weight="700" font-size="11">SITE.Z site plan</text>
<text x="${pad}" y="${pad + W + 58}">${c ? c.lat.toFixed(5) + ', ' + c.lng.toFixed(5) : ''}  |  1 : ${X.ratio} at true size  |  ${new Date().toISOString().slice(0, 10)}</text>
<text x="${pad}" y="${pad + W + 69}" font-size="6.5">Map data &#169; OpenStreetMap contributors (ODbL). Screening-level only, not for construction.</text>
<text x="${pad}" y="${pad + W + 78}" font-size="6.5">Illustrative layers (geology, fire, land value, pedestrians) are made up and hidden by default.</text>
<text x="${pad}" y="${pad + W + 88}" font-size="6.5">Data quality - ${qualitySummary(X.shown).slice(0, 105)}</text>
<text x="${pad}" y="${pad + W + 97}" font-size="6.5">${qualitySummary(X.shown).slice(105, 215)}</text></g>
</svg>`;
  downloadText(`sitez-plan-1to${X.ratio}.svg`, svg);
  setStatus('Plan exported as SVG. Each layer is a named group you can toggle in Inkscape, Illustrator or a CAD viewer.');
}

function exportSectionSVG() {
  const sv = document.querySelector('#sectionWrap svg.section-svg') || document.querySelector('#sectionWrap svg');
  if (!sv) { setStatus('Draw a section first.'); return; }
  let t = new XMLSerializer().serializeToString(sv);
  if (!/xmlns=/.test(t)) t = t.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  t = svgFix(t).replace(/<svg /, '<svg font-family="Arial, Helvetica, sans-serif" ');
  const tab = (document.querySelector('#sectionWrap .sec-tab.on, #sectionWrap .sec-tab.active, #sectionWrap .sec-tab[aria-selected="true"]') || {}).dataset;
  downloadText(`sitez-section-${(tab && tab.tab) || 'cross'}.svg`, '<?xml version="1.0" encoding="UTF-8"?>\n' + t);
  setStatus('Section exported as SVG.');
}

/* ---- Project save and open ---- */
function projectData() {
  const c = currentSite;
  if (!c) return null;
  const ctr = map.getCenter();
  const sec = lineLayer && map.hasLayer(lineLayer) ? lineLayer.getLatLngs().map(p => ({ lat: p.lat, lng: p.lng })) : null;
  return {
    app: 'SITE.Z', version: 1, savedAt: new Date().toISOString(),
    site: { lat: c.lat, lng: c.lng },
    boundary: c.boundary ? c.boundary.points.map(p => ({ lat: p.lat, lng: p.lng })) : null,
    section: sec && sec.length === 2 ? sec : null,
    heightCorrections: bhLoad(),
    settings: { stackRatio, stackOn: [...stackOn], contourInterval, shadeRamp },
    view: { lat: ctr.lat, lng: ctr.lng, zoom: map.getZoom() },
    note: 'SITE.Z project file. Layers marked illustrative are made up.'
  };
}
function saveProject() {
  const d = projectData();
  if (!d) { setStatus('Analyse a site first, then save the project.'); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }));
  a.download = 'sitez-project-' + d.site.lat.toFixed(4) + '_' + d.site.lng.toFixed(4) + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  setStatus('Project saved. Open it later with the folder icon.');
}
function validateProject(d) {
  const num = v => typeof v === 'number' && isFinite(v);
  const pt = p => p && num(p.lat) && num(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;
  if (!d || d.app !== 'SITE.Z') return 'this is not a SITE.Z project file';
  if (d.version !== 1) return 'this project file is from a different version';
  if (!d.site || !pt(d.site)) return 'the site location is missing or invalid';
  if (d.boundary !== null && d.boundary !== undefined && !(Array.isArray(d.boundary) && d.boundary.length >= 3 && d.boundary.every(pt))) return 'the site boundary is invalid';
  if (d.section !== null && d.section !== undefined && !(Array.isArray(d.section) && d.section.length === 2 && d.section.every(pt))) return 'the section line is invalid';
  const h = d.heightCorrections || {};
  if (typeof h !== 'object' || Object.values(h).some(v => !(num(v) && v > 0 && v <= 500))) return 'a building height correction is invalid';
  return null;
}
function applyProject(d) {
  const st = d.settings || {};
  if (num2(st.stackRatio) && st.stackRatio >= 500 && st.stackRatio <= 15000) stackRatio = st.stackRatio;
  if (Array.isArray(st.stackOn)) { stackOn.clear(); st.stackOn.filter(id => STACK_PLANES.some(p => p[0] === id)).forEach(id => stackOn.add(id)); }
  if ([1, 2, 5, 10].includes(st.contourInterval)) { contourInterval = st.contourInterval; const s = document.getElementById('contourStep'); if (s) s.value = String(st.contourInterval); }
  if (st.shadeRamp && RAMPS[st.shadeRamp]) { shadeRamp = st.shadeRamp; const r = document.getElementById('rampSel'); if (r) r.value = st.shadeRamp; }
  bhSave(d.heightCorrections || {});
  if (lineLayer) { map.removeLayer(lineLayer); lineLayer = null; }
  if (boundaryPoly) { map.removeLayer(boundaryPoly); boundaryPoly = null; }
  if (d.view && num2(d.view.lat) && num2(d.view.lng) && num2(d.view.zoom)) map.setView([d.view.lat, d.view.lng], d.view.zoom);
  if (d.boundary) { boundaryPts = d.boundary.map(p => L.latLng(p.lat, p.lng)); finishBoundary(); }
  else analyse(d.site.lat, d.site.lng);
  if (d.section) {
    const A = d.section[0], B = d.section[1];
    lineLayer = L.polyline([A, B], { color: '#E8590C', weight: 3, dashArray: '6 4' }).addTo(map);
    recordLine(); runSection(A, B);
  }
  setStatus('Project opened: ' + d.site.lat.toFixed(5) + ', ' + d.site.lng.toFixed(5) + '. Saved ' + String(d.savedAt || '').slice(0, 10) + '.');
}
function num2(v) { return typeof v === 'number' && isFinite(v); }
function openProjectText(text) {
  let d;
  try { d = JSON.parse(text); } catch (e) { setStatus('Could not open that file: it is not valid JSON.'); return; }
  const err = validateProject(d);
  if (err) { setStatus('Could not open that file: ' + err + '.'); return; }
  applyProject(d);
}
