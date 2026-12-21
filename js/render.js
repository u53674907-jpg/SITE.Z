/* render.js - Turns loaded data into the right-hand panel sections.
   Functions only. Nothing here runs until boot.js calls it, so file order does not matter. */

function renderTerrain(T) {
  lastTerrainObj = T;
  drawGrid(T);
  const s = T.slope;
  const cls = s < 2 ? 'flat' : s < 5 ? 'gentle' : s < 10 ? 'moderate' : s < 15 ? 'steep' : 'very steep';
  const usedBoundary = !!T.boundary;
  return section('Terrain and elevation',
    (usedBoundary ? row('Drawn site area', fmt(T.boundary.area, 0) + ' m²') : '') +
    row(usedBoundary ? 'Elevation at site centre' : 'Elevation at the point', fmt(T.centre, 0) + ' m') +
    row(`Range across the ${T.gridMeters} m grid`, `${fmt(T.min, 0)} to ${fmt(T.max, 0)} m`, `Relief of ${fmt(T.max - T.min, 0)} m (shaded on the map).${usedBoundary ? ' Grid sized to your drawn boundary.' : ''}`) +
    row('Slope', fmt(s, 1) + '%', `Classed as ${cls}.`, s >= 10 ? 'flag' : '') +
    row('Slope faces', bearingName(T.aspect) + ` (${fmt(T.aspect, 0)}°)`, 'Direction the ground faces. Relevant to solar gain and drainage.'));
}

function renderClimate(C) {
  return section('Wind',
    `<div class="row"><dt>Wind rose</dt><dd></dd><div class="note">Petals show how often wind blows from each direction over the last 90 days.</div></div>` + roseSVG(C.bins) +
    row('Prevailing wind from', `${COMPASS[C.windTop]}`) +
    row('Mean wind speed at 10 m', fmt(C.windMean, 1) + ' m/s', 'Open-terrain value. Buildings and trees change it locally.') +
    row('Mean air pressure', fmt(C.pressure, 0) + ' hPa')) +
  section('Climate and thermal',
    row('Mean temperature', fmt(C.tMean) + ' °C', `Extremes ${fmt(C.tMin, 0)} to ${fmt(C.tMax, 0)} °C.`) +
    row('Solar radiation', fmt(C.solar, 1) + ' kWh/m²/day', 'Average on a horizontal surface.') +
    row('Heating degree days', fmt(C.hdd, 0), 'Base 18 °C, last 90 days.') +
    row('Cooling degree days', fmt(C.cdd, 0), 'Base 18 °C, last 90 days.') +
    row('Days above 30 °C', String(C.hot)) +
    row('Freeze–thaw days', String(C.freezeThaw), 'Days crossing 0 °C. A rough guide to frost weathering of masonry and concrete.')) +
  section('Rainfall, erosion and fire indicators',
    row('Rainfall (last 90 days)', fmt(C.rainTotal, 0) + ' mm') +
    `<div class="row"><dt>By week</dt><dd></dd></div>` + rainBars(C.weeklyRain) +
    row('Heaviest day', fmt(C.rainMaxDay, 0) + ' mm') +
    row('Days over 20 mm', String(C.heavyDays), 'Heavy-rain days drive surface runoff and erosion, especially on slopes.') +
    row('Longest dry spell', C.longestDry + ' days', 'Consecutive days under 1 mm. Combined with hot days, a rough fire-weather indicator, not a fire-risk rating.')) + climateCharts(C);
}

function renderFlood(F) {
  return renderFloodBase(F) + (F.series ? floodChart(F.series) : '');
}

function renderFloodBase(F) {
  return section('Water and flood',
    F.none ? row('River flow model', 'No river nearby', 'The 5 km model cell has no modelled river. This does not rule out surface-water or coastal flooding.')
      : row('River discharge nearby', `${fmt(F.mean, 1)} avg / ${fmt(F.peak, 1)} peak m³/s`, 'Six-month window around today from a global model. Not a flood map. Check official flood-zone maps for the site.'));
}

function renderAround(A) {
  A.dots.forEach(([p, col]) => L.circleMarker(p, { radius: 4, color: col, fillColor: col, fillOpacity: .8, weight: 1 }).addTo(overlay));
  const topRoads = Object.entries(A.roadTypes).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${esc(k)} ${v}`).join(', ');
  const veg = Object.entries(A.veg).map(([k, v]) => `${esc(k)} ${v}`).join(', ');
  const water = [...new Set(A.water)].slice(0, 4).map(esc).join(', ');
  return section('Around the site (500 m)',
    row('Streets and roads', String(A.road), topRoads ? 'Mapped segments: ' + topRoads + '.' : '') +
    row('Footpaths, cycleways, tracks', String(A.walk)) +
    row('Bus stops and rail stops', String(A.transit), 'Orange dots on the map.') +
    row('Mapped water features', String(A.water.length), water ? 'Includes: ' + water + '. Blue dots on the map.' : '') +
    row('Mapped vegetation areas', String(Object.values(A.veg).reduce((x, y) => x + y, 0)), (veg ? veg + '. ' : '') + 'Green dots on the map.') +
    row('Individually mapped trees', String(A.trees), 'Only trees someone has added to OpenStreetMap.') +
    row('Mapped rock, scree or cliff', String(A.rock)));
}

function renderFuture(U) {
  const ys = U.years || [], last = Math.max(0, ys.length - 1), first2031 = ys.findIndex(y => y.y >= 2031);
  const xl = [[0, ys.length ? ys[0].y : ''], [last, ys.length ? ys[last].y : '']], shade = first2031 >= 0 ? [first2031, last] : null;
  return section('Future climate',
    row('Warming by 2031–2050', (U.dT >= 0 ? '+' : '') + fmt(U.dT, 1) + ' °C', 'Compared with 1991–2020, one climate model.') +
    row('Annual rainfall by 2031–2050', `${fmt(U.rainFut, 0)} mm`, `Versus ${fmt(U.rainBase, 0)} mm for 1991–2020.`)) +
    lineSVG([{ name: 'Annual mean temperature', vals: ys.map(y => y.temp), color: '#E8590C' }], { title: 'Mean temperature by year', unit: '°C', dp: 1, xLabels: xl, shade }) +
    lineSVG([{ name: 'Annual rainfall', vals: ys.map(y => y.rain), color: '#2B6CB0' }], { title: 'Rainfall by year', unit: 'mm', xLabels: xl, shade }) +
    '<p class="small">The shaded years are 2031–2050. One climate model, so the trend is indicative and single years are noise.</p>';
}


async function retrySection(key) {
  const { what, loader, render } = SECTIONS[key];
  const { lat, lng } = currentSite;
  const box = $('#sec-' + key);
  box.innerHTML = `<div class="status">Retrying ${esc(what)}…</div>`;
  try {
    const v = await loader(lat, lng);
    box.innerHTML = render(v, lat, lng);
    if (lastResult) lastResult[key === 'around' ? 'around' : key] = key === 'around' ? { ...v, dots: undefined } : (key === 'terrain' ? { ...v, z: undefined } : v);
  } catch (e) {
    box.innerHTML = failedRetry(what, key, e);
  }
}

async function analyse(lat, lng) {
  lat = +lat.toFixed(5); lng = +lng.toFixed(5);
  overlay.clearLayers();
  if (marker) map.removeLayer(marker);
  marker = L.circleMarker([lat, lng], { radius: 8, color: '#fff', weight: 2, fillColor: '#E8590C', fillOpacity: 1 }).addTo(map);
  setStatus(`Reading data for ${lat}, ${lng}…`);
  currentSite = { lat, lng, boundary: siteBoundary };
  siteBoundary = null;
  $('#actions').hidden = true;

  const keys = Object.keys(SECTIONS);
  $('#out').innerHTML = keys.map(k => `<div id="sec-${k}"><div class="status">Loading ${esc(SECTIONS[k].what)}…</div></div>`).join('');

  const results = await Promise.allSettled(keys.map(k => SECTIONS[k].loader(lat, lng)));
  lastResult = { lat, lng, when: new Date().toISOString() };
  keys.forEach((k, i) => {
    const r = results[i], box = $('#sec-' + k);
    if (r.status === 'fulfilled') {
      try { box.innerHTML = SECTIONS[k].render(r.value, lat, lng); }
      catch (e) { box.innerHTML = failedRetry(SECTIONS[k].what, k, e); }
      lastResult[k] = k === 'around' ? { ...r.value, dots: undefined } : (k === 'terrain' ? { ...r.value, z: undefined } : r.value);
    } else {
      box.innerHTML = failedRetry(SECTIONS[k].what, k, r.reason);
      lastResult[k] = null;
    }
  });

  $('#actions').hidden = false;
  setStatus(`Site at ${lat}, ${lng}.`);
  reverseAddress(lat, lng).then(a => {
    if (a && currentSite && currentSite.lat === lat && currentSite.lng === lng) currentSite.address = a;
    if (a && currentSite && currentSite.lat === lat && currentSite.lng === lng) setStatus(`Site at ${lat}, ${lng} — ${a}`);
  });
}

