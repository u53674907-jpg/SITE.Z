/* section.js - The cross-section, topographic and geological sections, and the section tool.
   Functions only. Nothing here runs until boot.js calls it, so file order does not matter. */

function metersXY(lat, lng, refLat, refLng) {
  const mPerDegLat = 111320, mPerDegLng = 111320 * Math.cos(refLat * Math.PI / 180);
  return { x: (lng - refLng) * mPerDegLng, y: (lat - refLat) * mPerDegLat };
}


function handleLineClick(latlng) {
  linePts.push(latlng);
  if (linePts.length === 1) {
    setStatus('Click a second point to finish the line.');
    return;
  }
  const [A, B] = linePts;
  if (lineLayer) map.removeLayer(lineLayer);
  lineLayer = L.polyline([A, B], { color: '#E8590C', weight: 3, dashArray: '6 4' }).addTo(map);
  lineMode = false;
  linePts = [];
  $('#drawLine').textContent = 'Draw section line';
  buildSection(A, B);
}


async function sampleElevationAlong(A, B, n) {
  const lats = [], lngs = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    lats.push((A.lat + (B.lat - A.lat) * t).toFixed(5));
    lngs.push((A.lng + (B.lng - A.lng) * t).toFixed(5));
  }
  const d = await getJSON(`https://api.open-meteo.com/v1/elevation?latitude=${lats.join(',')}&longitude=${lngs.join(',')}`);
  return d.elevation;
}


async function loadSectionFeatures(A, B, bufferM) {
  const bufDeg = bufferM / 111320;
  const south = Math.min(A.lat, B.lat) - bufDeg, north = Math.max(A.lat, B.lat) + bufDeg;
  const west = Math.min(A.lng, B.lng) - bufDeg, east = Math.max(A.lng, B.lng) + bufDeg;
  const bbox = `${south},${west},${north},${east}`;
  const q = `[out:json][timeout:25];(` +
    `way["building"](${bbox});` +
    `node["natural"="tree"](${bbox});` +
    `way["highway"](${bbox});` +
    `);out tags center;`;
  const d = await getJSON('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(q));
  return d.elements;
}


function projectFeatures(elements, A, B, bufferM) {
  const refLat = (A.lat + B.lat) / 2, refLng = (A.lng + B.lng) / 2;
  const a = metersXY(A.lat, A.lng, refLat, refLng), b = metersXY(B.lat, B.lng, refLat, refLng);
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const ux = dx / len, uy = dy / len;
  const buildings = [], trees = [], roads = [];
  elements.forEach(el => {
    const t = el.tags || {};
    const pos = el.type === 'node' ? { lat: el.lat, lng: el.lon } : (el.center ? { lat: el.center.lat, lng: el.center.lon } : null);
    if (!pos) return;
    const p = metersXY(pos.lat, pos.lng, refLat, refLng);
    const px = p.x - a.x, py = p.y - a.y;
    const s = px * ux + py * uy;            // distance along the line, meters
    const perp = px * uy - py * ux;         // perpendicular offset, meters
    if (s < 0 || s > len || Math.abs(perp) > bufferM) return;
    if (t.natural === 'tree') {
      const h = parseFloat(t.height) || 6;
      trees.push({ s, h });
    } else if (t.building) {
      let h = parseFloat(t.height);
      if (!h && t['building:levels']) h = parseFloat(t['building:levels']) * 3;
      if (!h) h = 6;
      buildings.push({ s, h, name: t.name || t.building });
    } else if (t.highway) {
      roads.push({ s, name: t.highway });
    }
  });
  return { len, buildings, trees, roads };
}


function sectionSVG(elevs, n, len, feats, scale, water) {
  const padL = 48, padB = 40, padT = 24, padR = 16, H = 360, mmPx = 0.000264583;
  const rawW = len / (scale * mmPx), plotW = Math.max(320, Math.min(9000, rawW)), W = padL + plotW + padR;
  const plotH = H - padT - padB, base = padT + plotH;
  const gMin = Math.min(...elevs), gMax = Math.max(...elevs);
  const maxH = Math.max(0, ...feats.buildings.map(f => f.h), ...feats.trees.map(f => f.h));
  const top = gMax + Math.max(8, maxH) + 3, range = Math.max(1, top - gMin);
  const xAt = s => padL + (s / len) * plotW, yAt = e => padT + plotH - ((e - gMin) / range) * plotH;
  const exag = (plotH / range) / (plotW / len);
  const groundAt = s => { const t = (s / len) * n, i = Math.max(0, Math.min(n - 1, Math.floor(t))), f = t - i; return elevs[i] + (elevs[i + 1] - elevs[i]) * f; };
  const f1 = v => v.toFixed(1);
  const pts = elevs.map((e, i) => [xAt(i / n * len), yAt(e) + Math.sin(i * 12.9898) * 1.1]);
  let gd = `M${f1(pts[0][0])},${f1(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    gd += ` C${f1(p1[0] + (p2[0] - p0[0]) / 6)},${f1(p1[1] + (p2[1] - p0[1]) / 6)} ${f1(p2[0] - (p3[0] - p1[0]) / 6)},${f1(p2[1] - (p3[1] - p1[1]) / 6)} ${f1(p2[0])},${f1(p2[1])}`;
  }
  const fillD = `${gd} L${f1(xAt(len))},${base} L${padL},${base} Z`;
  let ticks = '';
  for (let i = 0; i <= 4; i++) {
    const e = gMin + range * i / 4, y = yAt(e);
    ticks += `<line x1="${padL}" y1="${f1(y)}" x2="${W - padR}" y2="${f1(y)}" style="stroke:var(--line)" stroke-dasharray="2 4"/><text x="${padL - 6}" y="${f1(y + 3)}" text-anchor="end" font-size="10" style="fill:var(--muted)">${e.toFixed(0)} m</text>`;
  }
  const bl = feats.buildings.map(f => {
    const g = groundAt(f.s), x = xAt(f.s), yT = yAt(g + f.h), yB = yAt(g);
    return `<rect x="${f1(x - 9)}" y="${f1(yT)}" width="18" height="${f1(yB - yT)}" style="fill:var(--accent);fill-opacity:.5;stroke:var(--accent)" stroke-width="1.2"/><path d="M${f1(x - 10)},${f1(yT)} L${f1(x + 10)},${f1(yT)}" style="stroke:var(--ink)" stroke-width="1.8"/>`;
  }).join('');
  const tr = feats.trees.map((f, k) => {
    const g = groundAt(f.s), x = xAt(f.s), yb = yAt(g), yt = yAt(g + f.h), r = Math.max(5, (yb - yt) * 0.38), j = Math.sin(k * 7.3);
    return `<path d="M${f1(x)},${f1(yb)} Q${f1(x + j * 4)},${f1((yb + yt) / 2)} ${f1(x)},${f1(yt + r * .8)}" stroke="#7a5230" stroke-width="2" fill="none" stroke-linecap="round"/>` +
      `<g style="fill:#2F855A;fill-opacity:.72;stroke:#1F5C3B" stroke-width=".8"><circle cx="${f1(x - r * .55)}" cy="${f1(yt + r * .45)}" r="${f1(r * .7)}"/><circle cx="${f1(x + r * .55)}" cy="${f1(yt + r * .45)}" r="${f1(r * .7)}"/><circle cx="${f1(x)}" cy="${f1(yt - r * .1)}" r="${f1(r * .85)}"/></g>`;
  }).join('');
  const rd = feats.roads.map(f => { const y = yAt(groundAt(f.s)), x = xAt(f.s); return `<path d="M${f1(x - 6)},${f1(y)} L${f1(x + 6)},${f1(y)}" stroke="#E8590C" stroke-width="3" stroke-linecap="round"/>`; }).join('');
  const pxPerM = plotW / len;
  const barM = [1, 2, 5, 10, 20, 50, 100, 200, 500].filter(b => b * pxPerM <= 170).pop() || 1, barW = barM * pxPerM;
  const sb = `<g transform="translate(${padL},${H - 22})"><rect x="0" y="0" width="${f1(barW / 2)}" height="5" style="fill:var(--ink)"/><rect x="${f1(barW / 2)}" y="0" width="${f1(barW / 2)}" height="5" style="fill:var(--panel);stroke:var(--ink)"/><text x="0" y="16" font-size="10" style="fill:var(--ink)">0</text><text x="${f1(barW)}" y="16" text-anchor="end" font-size="10" style="fill:var(--ink)">${barM} m</text></g>`;
  const wt = (water || []).map(w => {
    if (w.kind === 'area') {
      const x0 = xAt(w.s0), x1 = xAt(w.s1), yg = yAt(groundAt((w.s0 + w.s1) / 2)), dep = 1.5 * plotH / range;
      return `<path d="M${f1(x0)},${f1(yg)} L${f1(x1)},${f1(yg)} L${f1(x1)},${f1(yg + dep)} L${f1(x0)},${f1(yg + dep)} Z" style="fill:#2B6CB0;fill-opacity:.45;stroke:#2B6CB0"/><path d="M${f1(x0)},${f1(yg)} q${f1((x1 - x0) / 4)},-3 ${f1((x1 - x0) / 2)},0 t${f1((x1 - x0) / 2)},0" fill="none" stroke="#2B6CB0" stroke-width="1.6"/><text x="${f1((x0 + x1) / 2)}" y="${f1(yg - 6)}" text-anchor="middle" font-size="10" style="fill:#2B6CB0">${esc(w.name)}</text>`;
    }
    const x = xAt(w.s), yg = yAt(groundAt(w.s)), hw = Math.max(5, w.width / 2 * plotW / len), dep = Math.max(1.2, w.width / 3) * plotH / range;
    return `<path d="M${f1(x - hw)},${f1(yg)} L${f1(x)},${f1(yg + dep)} L${f1(x + hw)},${f1(yg)} Z" style="fill:#2B6CB0;fill-opacity:.5;stroke:#2B6CB0"/><text x="${f1(x)}" y="${f1(yg - 6)}" text-anchor="middle" font-size="10" style="fill:#2B6CB0">${esc(w.name)}</text>`;
  }).join('');
  const clamped = rawW !== plotW ? ' (fitted)' : '';
  return `<svg class="section-svg" viewBox="0 0 ${f1(W)} ${H}" style="width:${f1(W)}px;max-width:none;height:auto" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Site cross-section">
    <defs><pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" stroke="#7a5230" stroke-width="1" opacity=".5"/></pattern></defs>
    ${ticks}
    <path d="${fillD}" fill="#E4D5B7" fill-opacity=".7"/><path d="${fillD}" fill="url(#hatch)"/>
    <path d="${gd}" fill="none" stroke="#7a5230" stroke-opacity=".45" stroke-width="1.4" transform="translate(0,2.2)"/>
    <path d="${gd}" fill="none" stroke="#5b3b1c" stroke-width="2.2" stroke-linecap="round"/>
    ${wt}${bl}${tr}${rd}${sb}
    <text x="${f1(padL + plotW)}" y="${H - 8}" text-anchor="end" font-size="10" style="fill:var(--muted)">horizontal 1 : ${scale}${clamped}, vertical exaggeration x${exag.toFixed(1)}, line ${len.toFixed(0)} m</text>
  </svg>`;
}


function secDims(len, scale) {
  const padL = 48, padR = 16, padT = 24, padB = 40, H = 360, mmPx = 0.000264583, rawW = len / (scale * mmPx), plotW = Math.max(320, Math.min(9000, rawW));
  return { padL, padR, padT, padB, H, plotW, W: padL + plotW + padR, rawW };
}

function geoDefaults(A) {
  const r = mulberry32(Math.floor((A.lat + 90) * 1e5) ^ Math.floor((A.lng + 180) * 1e5));
  return { topsoil: +(0.3 + r() * .6).toFixed(1), bedrock: +(3 + r() * 9).toFixed(1), water: +(1 + r() * 5).toFixed(1) };
}

async function loadSectionWater(A, B, bufferM) {
  const bd = bufferM / 111320;
  const bbox = `${Math.min(A.lat, B.lat) - bd},${Math.min(A.lng, B.lng) - bd},${Math.max(A.lat, B.lat) + bd},${Math.max(A.lng, B.lng) + bd}`;
  const q = `[out:json][timeout:25];(way["waterway"](${bbox});way["natural"="water"](${bbox});relation["natural"="water"](${bbox});relation["waterway"="riverbank"](${bbox}););out tags geom;`;
  return (await getJSON('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(q))).elements;
}

function waterCrossings(els, A, B) {
  const refLat = (A.lat + B.lat) / 2, refLng = (A.lng + B.lng) / 2;
  const a = metersXY(A.lat, A.lng, refLat, refLng), b = metersXY(B.lat, B.lng, refLat, refLng);
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  const XY = g => g.map(p => metersXY(p.lat, p.lon, refLat, refLng));
  const hit = (p, q) => {
    const sx = q.x - p.x, sy = q.y - p.y, den = dx * sy - dy * sx;
    if (Math.abs(den) < 1e-9) return null;
    const t = ((p.x - a.x) * sy - (p.y - a.y) * sx) / den, u = ((p.x - a.x) * dy - (p.y - a.y) * dx) / den;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t * len : null;
  };
  const out = [];
  els.forEach(w => {
    const t = w.tags || {}, name = t.name || t.waterway || 'water';
    const lines = w.type === 'relation' ? (w.members || []).filter(m => m.geometry && m.geometry.length > 1).map(m => XY(m.geometry)) : (w.geometry && w.geometry.length > 1 ? [XY(w.geometry)] : []);
    if (!lines.length) return;
    const segs = []; lines.forEach(l => { for (let i = 0; i < l.length - 1; i++) segs.push([l[i], l[i + 1]]); });
    const isArea = w.type === 'relation' || t.natural === 'water' || t.waterway === 'riverbank';
    if (isArea) {
      const cr = []; segs.forEach(([p, q]) => { const s = hit(p, q); if (s !== null) cr.push(s); }); cr.sort((x, y) => x - y);
      let inside = false; segs.forEach(([p, q]) => { if ((p.y > a.y) !== (q.y > a.y) && a.x < (q.x - p.x) * (a.y - p.y) / (q.y - p.y) + p.x) inside = !inside; });
      let prev = inside ? 0 : null;
      cr.forEach(s => { if (inside) { out.push({ kind: 'area', s0: prev, s1: s, name }); inside = false; } else { prev = s; inside = true; } });
      if (inside && prev !== null) out.push({ kind: 'area', s0: prev, s1: len, name });
    } else if (t.waterway) {
      const wd = parseFloat(t.width) || ({ river: 12, canal: 8, stream: 2.5, ditch: 1.5, drain: 1.5 }[t.waterway] || 3);
      segs.forEach(([p, q]) => { const s = hit(p, q); if (s !== null) out.push({ kind: 'line', s, width: wd, name }); });
    }
  });
  return out;
}

function topoSVG(elevs, n, len, scale) {
  const { padL, padR, padT, padB, H, plotW, W } = secDims(len, scale), plotH = H - padT - padB, f1 = v => v.toFixed(1);
  const gMin = Math.min(...elevs), gMax = Math.max(...elevs), span = Math.max(0.5, gMax - gMin);
  const lo = gMin - span * .2, hi = gMax + span * .3, range = hi - lo;
  const step = [0.5, 1, 2, 5, 10, 20, 50].find(v => range / v <= 8) || 100;
  const xAt = s => padL + s / len * plotW, yAt = e => padT + plotH - (e - lo) / range * plotH;
  let grid = '', cross = '';
  for (let lv = Math.ceil(lo / step) * step, k = 0; lv <= hi; lv += step, k++) {
    const y = yAt(lv);
    grid += `<line x1="${padL}" x2="${W - padR}" y1="${f1(y)}" y2="${f1(y)}" style="stroke:var(--line)" stroke-dasharray="3 4"/><text x="${padL - 6}" y="${f1(y + 3)}" text-anchor="end" font-size="10" style="fill:var(--muted)">${lv.toFixed(step < 1 ? 1 : 0)} m</text>`;
    for (let i = 0; i < n; i++) { const a = elevs[i], b = elevs[i + 1]; if ((a - lv) * (b - lv) < 0) { const x = xAt((i + (lv - a) / (b - a)) / n * len); cross += `<path d="M${f1(x)},${f1(y - 5)} v10" stroke="#E8590C" stroke-width="1.6"/>`; } }
  }
  const COL = ['#4FA8D8', '#4CAF7A', '#E0B83A', '#E0752B', '#B02A2A'], cls = g => g < 2 ? 0 : g < 5 ? 1 : g < 10 ? 2 : g < 15 ? 3 : 4;
  let segs = '', bar = '', fill = `M${f1(padL)},${f1(padT + plotH)}`;
  for (let i = 0; i <= n; i++) fill += ` L${f1(xAt(i / n * len))},${f1(yAt(elevs[i]))}`;
  fill += ` L${f1(xAt(len))},${f1(padT + plotH)} Z`;
  const every = Math.max(1, Math.round(n / 8));
  for (let i = 0; i < n; i++) {
    const x0 = xAt(i / n * len), x1 = xAt((i + 1) / n * len), g = Math.abs(elevs[i + 1] - elevs[i]) / (len / n) * 100, c = COL[cls(g)];
    segs += `<line x1="${f1(x0)}" y1="${f1(yAt(elevs[i]))}" x2="${f1(x1)}" y2="${f1(yAt(elevs[i + 1]))}" stroke="${c}" stroke-width="3.4" stroke-linecap="round"/>`;
    bar += `<rect x="${f1(x0)}" y="${H - padB + 8}" width="${f1(x1 - x0 + .5)}" height="9" fill="${c}"/>`;
    if (i % every === 0) segs += `<text x="${f1((x0 + x1) / 2)}" y="${f1(Math.min(yAt(elevs[i]), yAt(elevs[i + 1])) - 9)}" text-anchor="middle" font-size="9" style="fill:var(--ink)">${g.toFixed(1)}%</text>`;
  }
  const mk = (i, txt) => `<circle cx="${f1(xAt(i / n * len))}" cy="${f1(yAt(elevs[i]))}" r="4" style="fill:var(--ink)"/><text x="${f1(xAt(i / n * len))}" y="${f1(yAt(elevs[i]) + (txt[0] === 'h' ? -14 : 16))}" text-anchor="middle" font-size="10" font-weight="700" style="fill:var(--ink)">${txt === 'h' ? '' : ''}${elevs[i].toFixed(1)} m</text>`;
  return `<svg class="section-svg" viewBox="0 0 ${f1(W)} ${H}" style="width:${f1(W)}px;max-width:none;height:auto" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Topographic section">
    ${grid}<path d="${fill}" fill="#E4D5B7" fill-opacity=".45"/>${segs}${cross}${mk(elevs.indexOf(gMax), 'h')}${mk(elevs.indexOf(gMin), 'l')}${bar}
    <text x="${f1(padL + plotW)}" y="${H - 8}" text-anchor="end" font-size="10" style="fill:var(--muted)">horizontal 1 : ${scale}, contour interval ${step} m, line ${len.toFixed(0)} m</text>
  </svg>`;
}

function geoSVG(elevs, n, len, scale, g) {
  const { padL, padR, padT, padB, H, plotW, W } = secDims(len, scale), plotH = H - padT - padB, f1 = v => v.toFixed(1);
  const gMin = Math.min(...elevs), gMax = Math.max(...elevs), lo = gMin - g.bedrock - 3, hi = gMax + 2, range = hi - lo;
  const xAt = s => padL + s / len * plotW, yAt = e => padT + plotH - (e - lo) / range * plotH;
  const exag = (plotH / range) / (plotW / len);
  const line = fn => elevs.map((e, i) => [xAt(i / n * len), yAt(e - fn(i))]);
  const wob = (i, k) => Math.sin(i * 0.9 + k) * 0.12 * Math.min(1, g.bedrock / 4);
  const d1 = i => g.topsoil + wob(i, 1) * .5, d2 = i => g.bedrock * .5 + wob(i, 2), d3 = i => g.bedrock + wob(i, 3) * 2;
  const P = pts => pts.map(p => f1(p[0]) + ',' + f1(p[1])).join(' ');
  const top = line(() => 0), b1 = line(d1), b2 = line(d2), b3 = line(d3), bot = y => `${f1(xAt(len))},${f1(y)} ${f1(padL)},${f1(y)}`;
  const poly = (a, b, col) => `<polygon points="${P(a)} ${P(b.slice().reverse())}" fill="${col}" stroke="#4a3a28" stroke-width=".6"/>`;
  const gw = line(i => g.water + Math.sin(i * .5) * .15);
  return `<svg class="section-svg" viewBox="0 0 ${f1(W)} ${H}" style="width:${f1(W)}px;max-width:none;height:auto" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Geological section, illustrative">
    <polygon points="${P(b3)} ${bot(padT + plotH)}" fill="#6F7B85" stroke="#4a3a28" stroke-width=".6"/>
    ${poly(top, b3, '#A8A090')}${poly(top, b2, '#B88F5A')}${poly(top, b1, '#7A5A2E')}
    <polyline points="${P(gw)}" fill="none" stroke="#2B6CB0" stroke-width="2" stroke-dasharray="7 4"/>
    <polyline points="${P(top)}" fill="none" stroke="#2f2418" stroke-width="2.4" stroke-linejoin="round"/>
    <text x="${f1(padL + plotW / 2)}" y="${f1(padT + plotH / 2)}" text-anchor="middle" font-size="26" font-weight="800" style="fill:#fff;fill-opacity:.35" transform="rotate(-8 ${f1(padL + plotW / 2)} ${f1(padT + plotH / 2)})">ILLUSTRATIVE, NOT REAL GEOLOGY</text>
    <text x="${f1(padL + plotW)}" y="${H - 8}" text-anchor="end" font-size="10" style="fill:var(--muted)">horizontal 1 : ${scale}, vertical exaggeration x${exag.toFixed(1)}, line ${len.toFixed(0)} m</text>
  </svg>`;
}

async function buildSection(A, B) {
  const wrap = $('#sectionWrap');
  wrap.innerHTML = '<div class="section-card"><h2>Section</h2><div class="status">Building section…</div></div>';
  const refLat = (A.lat + B.lat) / 2, refLng = (A.lng + B.lng) / 2;
  const a = metersXY(A.lat, A.lng, refLat, refLng), b = metersXY(B.lat, B.lng, refLat, refLng);
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 10) { wrap.innerHTML = '<div class="section-card"><h2>Section</h2><div class="err">That line is too short. Draw a longer one.</div></div>'; return; }
  const n = Math.min(60, Math.max(20, Math.round(len / 15))), bufferM = 15;
  let elevs;
  try { elevs = await sampleElevationAlong(A, B, n); }
  catch (e) { wrap.innerHTML = '<div class="section-card"><h2>Section</h2>' + failedRetry('the ground profile', 'crosssection', e) + '</div>'; return; }
  secGeo = geoDefaults(A);
  const S = { feats: { len, buildings: [], trees: [], roads: [] }, water: [], note: 'Loading buildings, trees, roads and water…' };
  secData = { elevs, n, len, S };
  const sw = (c, t) => `<span><i class="swatch" style="background:${c}"></i>${t}</span>`;
  const draw = () => {
    const tabs = [['cross', 'Cross-section'], ['topo', 'Topographic'], ['geo', 'Geological']].map(([id, nm]) => `<button type="button" class="sec-tab${secTab === id ? ' on' : ''}" data-tab="${id}">${nm}</button>`).join('');
    let body, legend, fine;
    if (secTab === 'topo') {
      body = topoSVG(elevs, n, len, secScale);
      legend = [['#4FA8D8', 'under 2% flat'], ['#4CAF7A', '2-5% gentle'], ['#E0B83A', '5-10% moderate'], ['#E0752B', '10-15% steep'], ['#B02A2A', 'over 15% very steep']].map(x => sw(x[0], x[1])).join('') + sw('#E8590C', 'orange tick = contour crossing');
      fine = 'Ground profile from the ~90 m elevation grid, coloured by slope between samples. Contour lines are horizontal guides at the interval shown. Not a survey.';
    } else if (secTab === 'geo') {
      body = geoSVG(elevs, n, len, secScale, secGeo);
      legend = sw('#7A5A2E', 'Topsoil') + sw('#B88F5A', 'Residual soil') + sw('#A8A090', 'Weathered rock') + sw('#6F7B85', 'Bedrock') + sw('#2B6CB0', 'Groundwater (dashed)');
      fine = '<b>Illustrative only.</b> No real geology or borehole data is loaded yet, so these layers are made up from the site position. Change the depths above to explore. Real foundation decisions need a geotechnical investigation.';
    } else {
      body = sectionSVG(elevs, n, len, S.feats, secScale, S.water);
      legend = sw('var(--accent)', `Buildings (${S.feats.buildings.length})`) + sw('#2F855A', `Trees (${S.feats.trees.length})`) + sw('var(--flag)', `Roads crossing the line (${S.feats.roads.length})`) + sw('#2B6CB0', `Water crossings (${S.water.length})`);
      fine = 'Schematic, not survey-accurate. Ground comes from the ~90 m elevation grid. The vertical scale is exaggerated (see the label on the drawing), so do not scale heights against distances by eye. Heights are estimated from OpenStreetMap tags, and only features already mapped there appear. Water depth is schematic.';
    }
    const geoRow = secTab === 'geo' ? `<div class="geo-row"><label>Topsoil m <input class="geo-in" data-k="topsoil" value="${secGeo.topsoil}"></label><label>Depth to bedrock m <input class="geo-in" data-k="bedrock" value="${secGeo.bedrock}"></label><label>Groundwater depth m <input class="geo-in" data-k="water" value="${secGeo.water}"></label></div>` : '';
    wrap.innerHTML = `<div class="section-card"><div class="sec-tabs">${tabs}<span style="margin-left:auto;display:flex;gap:4px"><button type="button" class="sec-exp" data-fmt="svg" title="Download as SVG">SVG</button><button type="button" class="sec-exp" data-fmt="pdf" title="Save as PDF">PDF</button></span></div>
      <label class="sec-scale">Scale 1 : <input id="secScaleIn" type="text" size="5" value="${secScale}"> <span style="color:var(--muted)">press Enter. Scroll sideways if the drawing is wide.</span></label>${geoRow}
      <div style="overflow-x:auto">${body}</div>
      ${S.note && secTab === 'cross' ? `<p class="small"><b>${S.note}</b></p>` : ''}
      <div class="section-legend">${legend}</div><p class="small">${fine}</p></div>`;
    wrap.querySelectorAll('.sec-tab').forEach(bt => { bt.onclick = () => { secTab = bt.dataset.tab; draw(); }; });
    wrap.querySelectorAll('.geo-in').forEach(inp2 => { inp2.onchange = () => { const v = parseFloat(inp2.value); if (v > 0) { secGeo[inp2.dataset.k] = v; draw(); } }; });
    const inp = document.getElementById('secScaleIn');
    if (inp) inp.onkeydown = e => { if (e.key === 'Enter') { const v = parseFloat(inp.value.replace(/[^0-9.]/g, '')); if (v >= 50) { secScale = Math.min(v, 20000); draw(); } } };
  };
  draw();
  setStatus('Section drawn at 1 : ' + secScale + '. It is on the sheet at the top of the map.');
  const lim = p => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 25000))]);
  const [fr, wr] = await Promise.allSettled([lim(loadSectionFeatures(A, B, bufferM)), lim(loadSectionWater(A, B, bufferM))]);
  if (fr.status === 'fulfilled') S.feats = projectFeatures(fr.value, A, B, bufferM);
  if (wr.status === 'fulfilled') S.water = waterCrossings(wr.value, A, B);
  S.note = fr.status === 'fulfilled' && wr.status === 'fulfilled' ? '' : 'Some map features (buildings, trees, roads or water) could not be loaded just now. Redraw the line to try again.';
  draw();
}

function startSection() { cancelModes(); secMode = true; secPts = []; setStatus('Click the first point of the section line.'); }

function sectionClick(ll) {
  secPts.push(ll);
  if (secPts.length === 1) {
    if (secPreview) map.removeLayer(secPreview);
    secPreview = L.circleMarker(ll, { radius: 5, color: '#E8590C' }).addTo(map);
    setStatus('Click the second point.'); return;
  }
  const [A, B] = secPts; secPts = []; secMode = false;
  if (secPreview) { map.removeLayer(secPreview); secPreview = null; }
  if (lineLayer) map.removeLayer(lineLayer);
  lineLayer = L.polyline([A, B], { color: '#E8590C', weight: 3, dashArray: '6 4' }).addTo(map);
  recordLine(); runSection(A, B); setActive();
}

async function runSection(A, B) {
  try { await buildSection(A, B); }
  catch (e) { $('#sectionWrap').innerHTML = `<div class="section-card"><h2>Cross-section</h2><div class="err">Could not draw the section: ${esc(reasonFor(e))}.</div></div>`; }
}
