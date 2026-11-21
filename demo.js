/* demo.js - Illustrative (made up) demo data.
   Functions only. Nothing here runs until boot.js calls it, so file order does not matter. */

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function barSVG(vals, color) {
  const m = Math.max(...vals), w = 260, h = 50, bw = w / vals.length;
  return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;max-width:300px;height:auto;display:block;margin:6px 0"><g style="fill:${color}">${vals.map((v, i) => `<rect x="${(i * bw + 1).toFixed(1)}" y="${(h - (v / m) * h).toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${((v / m) * h).toFixed(1)}"/>`).join('')}</g></svg>`;
}

function demoDetail(rnd, geology, fire, landValue, buildCost) {
  const pick = a => a[Math.floor(rnd() * a.length)];
  const num = (a, b, d = 0) => (a + rnd() * (b - a)).toFixed(d);
  const trend = Array.from({ length: 6 }, (_, i) => Math.round(landValue * (0.78 + i * 0.044 + rnd() * 0.03)));
  const sh = [12, 28, 25, 22, 13].map(v => v + Math.round((rnd() - .5) * 4));
  const hours = Array.from({ length: 24 }, (_, h) => Math.round((h > 6 && h < 20 ? 40 : 6) * (0.6 + rnd()) * (h === 8 || h === 17 ? 2.2 : 1)));
  const cap = Math.round(trend[5] / trend[0] * 100 - 100);
  return section('Geology (illustrative)',
      row('Rock type', geology) +
      row('Soil profile', pick(['Sandy loam over weathered rock', 'Clayey silt, medium plasticity', 'Dune sand over calcrete', 'Residual shale, shallow'])) +
      row('Depth to bedrock', num(1.5, 14, 1) + ' m') +
      row('Allowable bearing capacity', num(120, 450) + ' kPa') +
      row('Groundwater depth', num(1, 9, 1) + ' m') +
      row('Dolomite class', pick(['Not applicable', 'Low inherent risk', 'Medium inherent risk'])))
    + section('Fire (illustrative)',
      row('Rating', fire) +
      row('Fuel load', pick(['Light grass', 'Mixed shrub', 'Dense fynbos', 'Plantation timber'])) +
      row('Nearest fire station', num(0.8, 12, 1) + ' km') +
      row('Fires within 5 km, last 10 years', num(0, 18)) +
      row('Peak fire season', pick(['Dec to Mar', 'Jun to Sep', 'Jan to Apr'])))
    + section('Land value (illustrative)',
      row('Estimate', 'R ' + landValue.toLocaleString() + ' / m&sup2;') +
      row('Last 6 years', (cap >= 0 ? '+' : '') + cap + '%') + barSVG(trend, 'var(--accent)') +
      row('Against suburb median', (rnd() > .5 ? '+' : '-') + num(2, 22) + '%'))
    + section('Construction cost (illustrative)',
      row('Estimate', 'R ' + buildCost.toLocaleString() + ' / m&sup2;') +
      row('Low-rise residential', 'R ' + Math.round(buildCost * 0.9).toLocaleString() + ' / m&sup2;') +
      row('Commercial', 'R ' + Math.round(buildCost * 1.25).toLocaleString() + ' / m&sup2;') +
      row('Split: substructure, structure, finishes, services, prelims', sh.join(' / ') + '%') + barSVG(sh, 'var(--ink)'))
    + section('Pedestrians and footpaths (illustrative)',
      row('Peak-hour count', num(80, 900) + ' people') +
      row('Footpath coverage', num(35, 95) + '%') +
      row('Busiest hour', pick(['08:00', '13:00', '17:00'])) + barSVG(hours, 'var(--contour, #4B6B4F)'));
}

