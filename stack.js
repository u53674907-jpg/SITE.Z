/* stack.js - The exploded layer stack.
   Functions only. Nothing here runs until boot.js calls it, so file order does not matter. */

function field(rnd, n) {
  const g = Array.from({ length: n + 1 }, () => Array.from({ length: n + 1 }, () => rnd()));
  return (x, y) => { const fx = x * n, fy = y * n, i = Math.min(n - 1, Math.floor(fx)), j = Math.min(n - 1, Math.floor(fy)), tx = fx - i, ty = fy - j;
    return g[j][i] * (1 - tx) * (1 - ty) + g[j][i + 1] * tx * (1 - ty) + g[j + 1][i] * (1 - tx) * ty + g[j + 1][i + 1] * tx * ty; };
}

async function openStack() {
  if (!currentSite) { setStatus('Pick a site first, then press the layer stack button.'); return; }
  const ov = el('stackView');
  ov.classList.add('on');
  ov.innerHTML = '<div class="stk-bar"><button class="stk-close" id="stkClose" type="button">Close</button><button class="stk-close" type="button" data-exp="svg" title="Download the layer maps as SVG">SVG</button><button class="stk-close" type="button" data-exp="pdf" title="Save the layer maps as PDF">PDF</button><label>Scale 1 : <input id="stkRatio" type="text" size="6" value="' + stackRatio + '"></label><span id="stkChips"></span></div><div id="stkBody"><div class="stk-msg">Loading map data…</div></div>';
  el('stkClose').onclick = () => ov.classList.remove('on');
  const BGS = { auto: null, white: ['#FFFFFF', '#F1F1F1', '#16324F', '#5b6770', '#D5D5D5'], grey: ['#CFCFCF', '#FFFFFF', '#16324F', '#44525c', '#9a9a9a'], dark: ['#10202c', '#1b3142', '#E4EEEC', '#b9c7cc', '#35505f'], black: ['#000000', '#141414', '#F2F2F2', '#c8c8c8', '#3a3a3a'] };
  function applyStackBg() {
    ['--stk-plane', '--ink', '--muted', '--line', '--panel'].forEach(k => ov.style.removeProperty(k));
    ov.style.background = '';
    const v = BGS[stackBg];
    if (v) { ov.style.background = v[0]; ov.style.setProperty('--stk-plane', v[1]); ov.style.setProperty('--ink', v[2]); ov.style.setProperty('--muted', v[3]); ov.style.setProperty('--line', v[4]); ov.style.setProperty('--panel', v[1]); }
    else if (stackBg.charAt(0) === '#') ov.style.background = stackBg;
  }
  el('stkChips').insertAdjacentHTML('beforebegin', '<label>Background <select id="stkBg"><option value="auto">Theme</option><option value="white">White</option><option value="grey">Grey</option><option value="dark">Dark</option><option value="black">Black</option></select> <input type="color" id="stkBgPick" value="#dddddd" title="Custom background"></label><label><input type="checkbox" id="stkCtx"' + (stackCtx ? ' checked' : '') + '> buildings and water on every plane</label>');
  el('stkBg').value = stackBg in BGS ? stackBg : 'auto';
  el('stkBg').onchange = e => { stackBg = e.target.value; applyStackBg(); };
  el('stkBgPick').oninput = e => { stackBg = e.target.value; applyStackBg(); };
  el('stkCtx').onchange = e => { stackCtx = e.target.checked; renderStack(); };
  applyStackBg();
  el('stkRatio').onkeydown = e => { if (e.key === 'Enter') { const n = parseFloat(e.target.value.replace(/[^0-9.]/g, '')); if (n >= 500) { stackRatio = Math.min(n, 15000); stackEls = null; openStack(); } } };
  el('stkChips').innerHTML = STACK_PLANES.map(([id, name]) => `<label><input type="checkbox" data-pl="${id}" ${stackOn.has(id) ? 'checked' : ''}> ${name}</label>`).join('');
  el('stkChips').onchange = e => { const id = e.target.dataset.pl; if (!id) return; e.target.checked ? stackOn.add(id) : stackOn.delete(id); renderStack(); };
  const c = currentSite, R = 0.0397 * stackRatio, dl = R / 111320, dg = R / (111320 * Math.cos(c.lat * Math.PI / 180));
  const key = [c.lat, c.lng, stackRatio].join();
  if (!stackEls || stackSite !== key) {
    stackEls = []; stackLoading = true; renderStack();
    try {
      const bbox = `${c.lat - dl},${c.lng - dg},${c.lat + dl},${c.lng + dg}`;
      const q = `[out:json][timeout:30];(way["highway"](${bbox});way["building"](${bbox});way["natural"~"water|wood|scrub|grassland|wetland"](${bbox});way["landuse"~"forest|grass|meadow"](${bbox});way["leisure"~"park|garden|pitch"](${bbox});way["waterway"](${bbox});relation["natural"="water"](${bbox});relation["waterway"="riverbank"](${bbox});node["highway"="bus_stop"](${bbox});node["railway"~"station|tram_stop|halt"](${bbox}););out tags geom 3000;`;
      stackEls = (await getJSON('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(q))).elements;
      stackSite = key;
    } catch (e) { stackEls = []; stackSite = ''; }
    stackLoading = false;
  }
  renderStack();
}

function renderStack() {
  const c = currentSite, R = 0.0397 * stackRatio, dl = R / 111320, dg = R / (111320 * Math.cos(c.lat * Math.PI / 180)), W = 400;
  const px = p => ((p.lon - (c.lng - dg)) / (2 * dg)) * W, py = p => (1 - (p.lat - (c.lat - dl)) / (2 * dl)) * W;
  const path = g => g.map((p, i) => (i ? 'L' : 'M') + px(p).toFixed(1) + ' ' + py(p).toFixed(1)).join('');
  const roads = [], paths = [], blds = [], green = [], waterA = [], waterL = [], stops = [];
  const FOOT = ['footway', 'path', 'pedestrian', 'steps', 'cycleway', 'track', 'living_street'];
  (stackEls || []).forEach(w => {
    const t = w.tags || {};
    if (w.type === 'node') { stops.push(`<circle cx="${px(w).toFixed(1)}" cy="${py(w).toFixed(1)}" r="4" fill="#7B3FA0"/>`); return; }
    if (w.type === 'relation') {
      (w.members || []).forEach(m => {
        if (!m.geometry || m.geometry.length < 2) return;
        const g = m.geometry, dd = path(g), closed = g.length > 3 && g[0].lat === g[g.length - 1].lat && g[0].lon === g[g.length - 1].lon;
        if (closed) waterA.push(dd + 'Z'); else waterL.push(dd);
      });
      return;
    }
    if (!w.geometry) return;
    const d = path(w.geometry);
    if (t.building) blds.push(d + 'Z');
    else if (t.highway) (FOOT.includes(t.highway) ? paths : roads).push(d);
    else if (t.waterway && t.waterway !== 'riverbank') waterL.push(d);
    else if (t.natural === 'water' || t.natural === 'wetland' || t.waterway === 'riverbank') waterA.push(d + 'Z');
    else green.push(d + 'Z');
  });
  const seed = Math.floor((c.lat + 90) * 1e5) ^ Math.floor((c.lng + 180) * 1e5);
  const rnd = mulberry32(seed);
  const lvBase = 800 + mulberry32(seed)() * 4200, lvLo = Math.round(lvBase * 0.6 / 10) * 10, lvHi = Math.round(lvBase * 1.6 / 10) * 10;
  const q5 = v => Math.min(4, Math.max(0, Math.floor(v * 5)));
  const FIRE = ['#FFF2CC', '#FDD071', '#F6A04D', '#E0592B', '#9E1B1B'], VAL = ['#FBEBD8', '#F3CBA0', '#E6A06A', '#CE7440', '#9A4A1F'];
  const GEO = [['#D8C9A3', 'Alluvium'], ['#C9A26B', 'Sandstone'], ['#A9B8A0', 'Shale'], ['#B98F7A', 'Granite']];
  const PED = [['#C9B3E0', 1, '0-200'], ['#A67BC9', 2, '200-500'], ['#7B3FA0', 3.5, '500-900'], ['#4B1B6B', 5, '900+']];
  const cells = (fn, col) => { let o = ''; const n = 24, k = W / n; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) o += `<rect x="${j * k}" y="${i * k}" width="${k + .5}" height="${k + .5}" fill="${col(fn((j + .5) / n, (i + .5) / n))}"/>`; return o; };
  const T = lastTerrainObj;
  const tCls = i => T ? `${(T.min + (T.max - T.min) * i / 5).toFixed(0)} to ${(T.min + (T.max - T.min) * (i + 1) / 5).toFixed(0)} m` : '';
  const body = {
    terrain: () => { if (!T) return ''; let o = ''; const range = T.max - T.min || 1;
      for (let i = 0; i < T.n; i++) for (let j = 0; j < T.n; j++) { const la = T.centerLat + (2 - i) * T.dLat, ln = T.centerLng + (j - 2) * T.dLng, t = (T.z[i * T.n + j] - T.min) / range;
        o += `<rect x="${(((ln - T.dLng / 2) - (c.lng - dg)) / (2 * dg) * W).toFixed(1)}" y="${((1 - ((la + T.dLat / 2) - (c.lat - dl)) / (2 * dl)) * W).toFixed(1)}" width="${(T.dLng / (2 * dg) * W).toFixed(1)}" height="${(T.dLat / (2 * dl) * W).toFixed(1)}" fill="${shadeColor((q5(t) + .5) / 5)}"/>`; }
      return o; },
    roads: () => `<path d="${roads.join('')}" fill="none" stroke="#E8590C" stroke-width="1.6"/>`,
    paths: () => `<path d="${paths.join('')}" fill="none" stroke="#B8860B" stroke-width="1" stroke-dasharray="3 2"/>`,
    transit: () => stops.join(''),
    water: () => `<path d="${waterA.join('')}" fill="#2B6CB0" fill-opacity=".5" stroke="#2B6CB0"/><path d="${waterL.join('')}" fill="none" stroke="#2B6CB0" stroke-width="2.4"/>`,
    green: () => `<path d="${green.join('')}" fill="#2F855A" fill-opacity=".5"/>`,
    built: () => `<path d="${blds.join('')}" style="fill:var(--ink);fill-opacity:.55;stroke:var(--ink)" stroke-width=".6"/>`,
    geology: () => cells(field(mulberry32(7), 4), v => GEO[Math.min(3, Math.floor(v * 4))][0]),
    fire: () => cells(field(rnd, 5), v => FIRE[q5(v)]),
    value: () => cells(field(rnd, 6), v => VAL[q5(v)]),
    ped: () => [...roads, ...paths].map(d => { const k = PED[Math.min(3, Math.floor(rnd() * 4))]; return `<path d="${d}" fill="none" stroke="${k[0]}" stroke-width="${k[1]}" stroke-linecap="round"/>`; }).join('')
  };
  const row = (col, txt) => `<div><i style="background:${col}"></i>${txt}</div>`;
  const legend = {
    terrain: () => T ? '<b>Elevation: darker = higher</b>' + [0, 1, 2, 3, 4].map(i => row(shadeColor((i + .5) / 5), tCls(i))).join('') : '',
    roads: () => '<b>Roads</b>' + row('#E8590C', 'Road centre line'),
    paths: () => '<b>Paths</b>' + row('#B8860B', 'Footpath or cycle route'),
    transit: () => '<b>Transit</b>' + row('#7B3FA0', 'Bus or rail stop'),
    water: () => '<b>Water</b>' + row('#2B6CB0', 'Water body or waterway'),
    green: () => '<b>Vegetation</b>' + row('#2F855A', 'Park, wood, grass or scrub'),
    built: () => '<b>Buildings</b>' + row('#16324F', 'Building footprint'),
    geology: () => '<b>Geology (made up)</b>' + GEO.map(g => row(g[0], g[1])).join(''),
    fire: () => '<b>Fire hazard index (made up): darker = higher</b>' + ['0-20 low', '20-40 moderate', '40-60 high', '60-80 very high', '80-100 extreme'].map((t, i) => row(FIRE[i], t)).join(''),
    value: () => '<b>Land value, R/m² (made up): darker = higher</b>' + [0, 1, 2, 3, 4].map(i => row(VAL[i], `${Math.round(lvLo + (lvHi - lvLo) * i / 5)} to ${Math.round(lvLo + (lvHi - lvLo) * (i + 1) / 5)}`)).join(''),
    ped: () => '<b>People per hour (made up): thicker = busier</b>' + PED.map(k => row(k[0], k[2])).join('')
  };
  const bdy = currentSite && currentSite.boundary;
  const outline = bdy && bdy.points ? `<path d="${path(bdy.points.map(p => ({ lat: p.lat, lon: p.lng })))}Z" style="fill:#E8590C;fill-opacity:.14;stroke:#E8590C" stroke-width="2.6"/>` : `<g style="stroke:#E8590C" stroke-width="2.6" fill="none"><circle cx="200" cy="200" r="9"/><path d="M200,182V218M182,200H218"/></g>`;
  const ctx = id => (stackCtx ? ((id !== 'water' ? `<path d="${waterA.join('')}" fill="#2B6CB0" fill-opacity=".3" stroke="#2B6CB0" stroke-width=".8"/><path d="${waterL.join('')}" fill="none" stroke="#2B6CB0" stroke-width="2"/>` : '') + (id !== 'built' ? `<path d="${blds.join('')}" style="fill:var(--ink);fill-opacity:.18;stroke:var(--ink);stroke-opacity:.5" stroke-width=".5"/>` : '')) : '') + outline;
  const shown = STACK_PLANES.filter(([id]) => stackOn.has(id));
  stackExport = { shown, body, outline, R, W, ratio: stackRatio };
  el('stkBody').innerHTML = shown.map(([id, name]) => `<div class="stk-plane"><div class="stk-label">${name}</div><div class="stk-legend">${withBadge(id, legend[id]())}</div><svg class="stk-svg" viewBox="0 0 400 400"><rect width="400" height="400" style="fill:var(--stk-plane, var(--panel));stroke:var(--muted)" stroke-dasharray="3 3"/>${body[id]()}${ctx(id)}</svg></div>`).join('') +
    (stackLoading ? '<div class="stk-msg">Loading roads, buildings and green areas…</div>' : (stackEls && stackEls.length ? '' : '<div class="stk-msg">Roads, buildings and green areas could not be loaded just now. Close and reopen the stack to try again.</div>')) +
    `<div class="stk-msg">Each plane covers about ${Math.round(R * 2)} m across at 1 : ${stackRatio}. The orange outline is your site. Colours are grouped into five numbered classes where the data is numeric.</div>`;
}


function withBadge(id, html) {
  const k = STACK_KEY[id];
  return html && k ? html.replace('</b>', '</b> ' + qualityBadge(k)) : html;
}
