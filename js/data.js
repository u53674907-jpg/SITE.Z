/* data.js - Loaders that fetch terrain, climate, flood, surroundings and future climate.
   Functions only. Nothing here runs until boot.js calls it, so file order does not matter. */

async function loadTerrain(lat, lng, boundary) {
  const n = 5;
  let centerLat = lat, centerLng = lng, dLat, dLng;
  if (boundary) {
    const padLat = Math.max((boundary.bounds.north - boundary.bounds.south) * 0.35, 0.00025);
    const padLng = Math.max((boundary.bounds.east - boundary.bounds.west) * 0.35, 0.00025);
    centerLat = (boundary.bounds.north + boundary.bounds.south) / 2;
    centerLng = (boundary.bounds.east + boundary.bounds.west) / 2;
    dLat = ((boundary.bounds.north - boundary.bounds.south) / 2 + padLat) / 2;
    dLng = ((boundary.bounds.east - boundary.bounds.west) / 2 + padLng) / 2;
  } else {
    const step = 150;
    dLat = step / 111320; dLng = step / (111320 * Math.cos(lat * Math.PI / 180));
  }
  const lats = [], lngs = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    lats.push((centerLat + (2 - i) * dLat).toFixed(6));
    lngs.push((centerLng + (j - 2) * dLng).toFixed(6));
  }
  const d = await getJSON(`https://api.open-meteo.com/v1/elevation?latitude=${lats.join(',')}&longitude=${lngs.join(',')}`);
  const z = d.elevation;
  const g = (i, j) => z[i * n + j];
  const stepX = dLng * 111320 * Math.cos(centerLat * Math.PI / 180), stepY = dLat * 111320;
  // Horn's method on the central 3x3 block
  const a = g(1,1), b = g(1,2), c = g(1,3), dd = g(2,1), f = g(2,3), gg = g(3,1), h = g(3,2), ii = g(3,3);
  const dzdx = ((c + 2*f + ii) - (a + 2*dd + gg)) / (8 * stepX);
  const dzdy = ((gg + 2*h + ii) - (a + 2*b + c)) / (8 * stepY);
  const slope = Math.sqrt(dzdx*dzdx + dzdy*dzdy) * 100;
  const aspect = (Math.atan2(-dzdx, dzdy) * 180 / Math.PI + 360) % 360; // direction the slope faces
  return { centre: g(2,2), min: Math.min(...z), max: Math.max(...z), slope, aspect, z, n, dLat, dLng, centerLat, centerLng, gridMeters: Math.round(4 * Math.max(stepX, stepY)), boundary: boundary || null };
}


async function loadClimate(lat, lng) {
  const end = new Date(Date.now() - 10 * 864e5);
  const start = new Date(end.getTime() - 89 * 864e5);
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lng}` +
    `&start_date=${iso(start)}&end_date=${iso(end)}` +
    `&daily=temperature_2m_mean,temperature_2m_max,temperature_2m_min,precipitation_sum,shortwave_radiation_sum` +
    `&hourly=wind_speed_10m,wind_direction_10m,surface_pressure&wind_speed_unit=ms&timezone=auto`;
  const d = await getJSON(url);
  const D = d.daily, H = d.hourly;
  const clean = a => a.filter(v => v !== null && v !== undefined);

  const bins = new Array(16).fill(0);
  const speeds = [];
  H.wind_speed_10m.forEach((s, k) => {
    const dir = H.wind_direction_10m[k];
    if (s === null || dir === null) return;
    speeds.push(s);
    bins[Math.round(dir / 22.5) % 16]++;
  });
  const top = bins.indexOf(Math.max(...bins));

  const tmean = clean(D.temperature_2m_mean), tmax = clean(D.temperature_2m_max), tmin = clean(D.temperature_2m_min);
  const rain = D.precipitation_sum.map(v => v ?? 0);
  const weeks = 13;
  const binnedRain = new Array(weeks).fill(0);
  const perBin = Math.ceil(rain.length / weeks);
  rain.forEach((v, k) => { binnedRain[Math.min(weeks - 1, Math.floor(k / perBin))] += v; });

  let hdd = 0, cdd = 0;
  tmean.forEach(t => { hdd += Math.max(0, 18 - t); cdd += Math.max(0, t - 18); });
  let freezeThaw = 0, hot = 0;
  D.time.forEach((t, k) => {
    if (D.temperature_2m_min[k] < 0 && D.temperature_2m_max[k] > 0) freezeThaw++;
    if (D.temperature_2m_max[k] > 30) hot++;
  });
  let run = 0, longestDry = 0;
  rain.forEach(r => { if (r < 1) { run++; longestDry = Math.max(longestDry, run); } else run = 0; });

  return {
    from: iso(start), to: iso(end),
    windMean: mean(speeds), windTop: top, bins,
    pressure: mean(clean(H.surface_pressure)),
    tMean: mean(tmean), tMax: Math.max(...tmax), tMin: Math.min(...tmin),
    rainTotal: rain.reduce((x, y) => x + y, 0), rainMaxDay: Math.max(...rain),
    heavyDays: rain.filter(r => r >= 20).length, weeklyRain: binnedRain,
    solar: mean(clean(D.shortwave_radiation_sum)) / 3.6, // MJ/m2/day -> kWh/m2/day
    hdd, cdd, freezeThaw, hot, longestDry,
    tMaxS: D.temperature_2m_max, tMinS: D.temperature_2m_min, solarS: D.shortwave_radiation_sum, speeds
  };
}


async function loadFlood(lat, lng) {
  const d = await getJSON(`https://flood-api.open-meteo.com/v1/flood?latitude=${lat}&longitude=${lng}&daily=river_discharge&past_days=92&forecast_days=92`);
  const v = (d.daily.river_discharge || []).filter(x => x !== null);
  if (!v.length) return { none: true };
  return { mean: mean(v), peak: Math.max(...v), series: v };
}


async function loadFuture(lat, lng) {
  const d = await getJSON(`https://climate-api.open-meteo.com/v1/climate?latitude=${lat}&longitude=${lng}` +
    `&start_date=1991-01-01&end_date=2050-12-31&models=MRI_AGCM3_2_S&daily=temperature_2m_mean,precipitation_sum`);
  const t = d.daily.time, T = d.daily.temperature_2m_mean, P = d.daily.precipitation_sum;
  const pick = (y0, y1) => {
    const temps = [], rain = [];
    t.forEach((s, k) => {
      const y = parseInt(s.slice(0, 4), 10);
      if (y >= y0 && y <= y1) { if (T[k] !== null) temps.push(T[k]); rain.push(P[k] ?? 0); }
    });
    return { temp: mean(temps), rain: rain.reduce((x, y) => x + y, 0) / (y1 - y0 + 1) };
  };
  const base = pick(1991, 2020), fut = pick(2031, 2050);
  const yr = {};
  t.forEach((s2, k) => { const y = +s2.slice(0, 4); const o = yr[y] || (yr[y] = { n: 0, t: 0, r: 0 }); if (T[k] !== null) { o.t += T[k]; o.n++; } o.r += (P[k] ?? 0); });
  const years = Object.keys(yr).map(Number).sort((a, b) => a - b).map(y => ({ y, temp: yr[y].t / Math.max(1, yr[y].n), rain: yr[y].r }));
  return { dT: fut.temp - base.temp, rainBase: base.rain, rainFut: fut.rain, years };
}


async function loadAround(lat, lng) {
  const A = `(around:500,${lat},${lng})`;
  const q = `[out:json][timeout:25];(` +
    `way["highway"]${A};way["waterway"]${A};` +
    `way["natural"~"water|wood|scrub|wetland|grassland|bare_rock|scree|cliff"]${A};` +
    `way["landuse"~"forest|meadow|grass|farmland|orchard"]${A};` +
    `node["highway"="bus_stop"]${A};node["railway"~"station|tram_stop|halt"]${A};node["natural"="tree"]${A};` +
    `);out tags center 700;`;
  const d = await getJSON('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(q));
  const out = { walk: 0, road: 0, roadTypes: {}, transit: 0, trees: 0, water: [], veg: {}, rock: 0, dots: [] };
  const WALK = ['footway','path','pedestrian','steps','cycleway','living_street','track'];
  d.elements.forEach(el => {
    const t = el.tags || {};
    const pos = el.type === 'node' ? [el.lat, el.lon] : (el.center ? [el.center.lat, el.center.lon] : null);
    if (el.type === 'node') {
      if (t.natural === 'tree') out.trees++;
      else { out.transit++; if (pos) out.dots.push([pos, '#E8590C']); }
      return;
    }
    if (t.highway) {
      if (WALK.includes(t.highway)) out.walk++;
      else { out.road++; out.roadTypes[t.highway] = (out.roadTypes[t.highway] || 0) + 1; }
      return;
    }
    if (t.waterway || t.natural === 'water' || t.natural === 'wetland') {
      out.water.push(t.name || t.waterway || t.natural);
      if (pos) out.dots.push([pos, '#2B6CB0']);
      return;
    }
    if (['bare_rock','scree','cliff'].includes(t.natural)) { out.rock++; return; }
    const v = t.natural || t.landuse;
    if (v) { out.veg[v] = (out.veg[v] || 0) + 1; if (pos) out.dots.push([pos, '#2F855A']); }
  });
  return out;
}

