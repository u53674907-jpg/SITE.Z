/* charts.js - Chart drawing and design indicators.
   Functions only. Nothing here runs until boot.js calls it, so file order does not matter. */

function lineSVG(series, o = {}) {
  const W = 300, H = 110, pl = 30, pr = 6, pt = 8, pb = 16;
  const all = series.flatMap(s => s.vals.filter(Number.isFinite));
  if (!all.length) return '';
  let lo = Math.min(...all), hi = Math.max(...all);
  if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
  const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  const n = Math.max(...series.map(s => s.vals.length));
  const X = i => pl + (n > 1 ? i / (n - 1) : 0) * (W - pl - pr), Y = v => pt + (1 - (v - lo) / (hi - lo)) * (H - pt - pb);
  const lines = series.map(s => { let d = ''; s.vals.forEach((v, i) => { if (Number.isFinite(v)) d += (d ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(v).toFixed(1); }); return `<path d="${d}" fill="none" style="stroke:${s.color}" stroke-width="1.6"/>`; }).join('');
  const grid = [0, .5, 1].map(f => { const v = lo + (hi - lo) * f; return `<line x1="${pl}" x2="${W - pr}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" style="stroke:var(--line)" stroke-dasharray="2 3"/><text x="${pl - 4}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end" font-size="8" style="fill:var(--muted)">${v.toFixed(o.dp || 0)}</text>`; }).join('');
  const shade = o.shade ? `<rect x="${X(o.shade[0]).toFixed(1)}" y="${pt}" width="${(X(o.shade[1]) - X(o.shade[0])).toFixed(1)}" height="${H - pt - pb}" style="fill:var(--accent);fill-opacity:.1"/>` : '';
  const xl = (o.xLabels || []).map(([i, t]) => `<text x="${X(i).toFixed(1)}" y="${H - 3}" text-anchor="middle" font-size="8" style="fill:var(--muted)">${t}</text>`).join('');
  const leg = series.map(s => `<span style="display:inline-flex;align-items:center;gap:4px;margin-right:10px"><i style="width:14px;height:3px;background:${s.color};display:inline-block"></i>${s.name}</span>`).join('');
  return `<div class="chart"><div class="chart-t">${o.title || ''}${o.unit ? ' (' + o.unit + ')' : ''}</div><svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:340px;height:auto;display:block">${shade}${grid}${lines}${xl}</svg><div class="chart-l">${leg}</div></div>`;
}

function histSVG(vals, edges, title, unit) {
  const cnt = new Array(edges.length - 1).fill(0);
  vals.forEach(v => { for (let i = 0; i < cnt.length; i++) if (v >= edges[i] && v < edges[i + 1]) { cnt[i]++; break; } });
  const tot = vals.length || 1, W = 300, H = 100, bw = (W - 10) / cnt.length, m = Math.max(...cnt, 1);
  const bars = cnt.map((c, i) => { const h = c / m * 60, x = 5 + i * bw;
    return `<rect x="${(x + 2).toFixed(1)}" y="${(76 - h).toFixed(1)}" width="${(bw - 4).toFixed(1)}" height="${h.toFixed(1)}" style="fill:var(--accent)"/><text x="${(x + bw / 2).toFixed(1)}" y="${(72 - h).toFixed(1)}" text-anchor="middle" font-size="7.5" style="fill:var(--ink)">${Math.round(c / tot * 100)}%</text><text x="${(x + bw / 2).toFixed(1)}" y="88" text-anchor="middle" font-size="7.5" style="fill:var(--muted)">${edges[i + 1] > 90 ? edges[i] + '+' : edges[i] + '-' + edges[i + 1]}</text>`; }).join('');
  return `<div class="chart"><div class="chart-t">${title} (${unit})</div><svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:340px;height:auto;display:block">${bars}</svg></div>`;
}

function climateCharts(C) {
  const sp = C.speeds || [], sorted = sp.slice().sort((a, b) => a - b);
  const p95 = sorted.length ? sorted[Math.floor(0.95 * (sorted.length - 1))] : NaN;
  const days = (C.tMaxS || []).length, xl = [[0, '90 days ago'], [Math.max(0, days - 1), 'now']];
  return section('Design indicators (screening only)',
      row('Mean wind speed at 10 m', fmt(C.windMean, 1) + ' m/s') +
      row('95th percentile wind speed', fmt(p95, 1) + ' m/s', 'From hourly values over the last 90 days.') +
      row('Dynamic pressure at that speed', fmt(0.613 * p95 * p95, 0) + ' Pa', 'q = 0.613 v². Open terrain at 10 m from a short record. This is not a design value. The wind loading standard and terrain category for the site govern.')) +
    lineSVG([{ name: 'Daily max', vals: C.tMaxS || [], color: '#E8590C' }, { name: 'Daily min', vals: C.tMinS || [], color: '#2B6CB0' }], { title: 'Temperature range', unit: '°C', xLabels: xl }) +
    lineSVG([{ name: 'Solar radiation', vals: (C.solarS || []).map(v => v / 3.6), color: '#F2B705' }], { title: 'Solar radiation on a horizontal surface', unit: 'kWh/m²/day', dp: 1, xLabels: xl }) +
    histSVG(sp, [0, 2, 4, 6, 8, 10, 12, 100], 'Wind speed distribution, share of hours', 'm/s');
}


function floodChart(v) {
  const past = Math.min(92, v.length - 1), last = v.length - 1;
  return lineSVG([{ name: 'River discharge', vals: v, color: '#2B6CB0' }], { title: 'River discharge nearby, 92 days either side of today', unit: 'm³/s', dp: 1, xLabels: [[0, '92 days ago'], [past, 'today'], [last, '+92 days']], shade: past < last ? [past, last] : null }) +
    '<p class="small">The shaded part is the model forecast. It is a global river model, not a flood-zone map.</p>';
}

