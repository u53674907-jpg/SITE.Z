/* core.js - Shared helpers and the map-data request queue.
   Functions only. Nothing here runs until boot.js calls it, so file order does not matter. */

function overpassQuery(q) {
  if (OVQ.has(q)) return OVQ.get(q);
  const p = ovChain.then(async () => {
    let last;
    for (let round = 0; round < 1; round++) for (const u of OV_URLS) {
      try {
        const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 20000);
        const r = await fetch(u, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ctl.signal });
        clearTimeout(t);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json();
        if (j.remark && /error|timeout|out of memory/i.test(j.remark) && !(j.elements || []).length) throw new Error('HTTP 504');
        return j;
      } catch (e) { last = e; await sleep(400); }
    }
    throw last || new Error('Failed to fetch');
  });
  ovChain = p.catch(() => {}).then(() => sleep(600));
  p.catch(() => OVQ.delete(q));
  OVQ.set(q, p);
  return p;
}

async function getJSON(url) {
  const OV = 'https://overpass-api.de/api/interpreter?data=';
  if (url.startsWith(OV)) return overpassQuery(decodeURIComponent(url.slice(OV.length)));
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) { last = e; if (/HTTP 4(?!29)/.test(String(e.message))) break; await sleep(700 * (i + 1)); }
  }
  throw last;
}

function reasonFor(err) {
  const msg = String(err && err.message || err || '');
  if (/HTTP 429/.test(msg)) return 'the data source is rate-limiting requests right now';
  if (/HTTP 5\d\d/.test(msg)) return 'the data source is temporarily unavailable';
  if (/HTTP 4\d\d/.test(msg)) return 'the request was rejected (HTTP ' + msg.match(/\d{3}/)[0] + ')';
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'the request could not reach the server';
  return msg ? ('an unexpected error (' + msg + ')') : 'an unknown error';
}

/* ---- Data quality registry: where each layer comes from and how far to trust it ---- */
const QUALITY = {
  measured: 'Mapped or recorded by people or instruments. Completeness and accuracy vary.',
  modelled: 'Calculated by a model or formula from other data. Not measured at the site.',
  estimated: 'Estimated by SITE.Z from rules or defaults. Check before relying on it.',
  illustrative: 'Made up to show how the tool will look. Not real data.'
};
const LAYER_INFO = {
  terrain: { name: 'Elevation, slope and contours', q: 'modelled', src: 'Open-Meteo elevation, about 90 m grid' },
  weather: { name: 'Wind, rain, temperature and sun data', q: 'modelled', src: 'Open-Meteo history (reanalysis), last 90 days' },
  flood: { name: 'River flow', q: 'modelled', src: 'Open-Meteo flood model, about 5 km' },
  future: { name: 'Future climate', q: 'modelled', src: 'Open-Meteo climate service, one climate model' },
  design: { name: 'Design indicators', q: 'modelled', src: 'Calculated from weather data. Not design values' },
  osm: { name: 'Roads, paths, transit, water, vegetation', q: 'measured', src: 'OpenStreetMap volunteers' },
  buildings: { name: 'Buildings', q: 'estimated', src: 'OpenStreetMap footprints. Heights recorded where tagged, otherwise estimated' },
  trees: { name: 'Trees', q: 'estimated', src: 'OpenStreetMap trees plus generated trees in wooded areas' },
  sun: { name: 'Sun path', q: 'modelled', src: 'Solar position calculated in your browser' },
  wind3d: { name: 'Wind animation', q: 'illustrative', src: 'Indicative animation, not a wind simulation' },
  geology: { name: 'Geology', q: 'illustrative', src: 'No real data loaded yet' },
  fire: { name: 'Fire hazard', q: 'illustrative', src: 'No real data loaded yet' },
  value: { name: 'Land value', q: 'illustrative', src: 'No real data loaded yet' },
  cost: { name: 'Construction cost', q: 'illustrative', src: 'No real data loaded yet' },
  ped: { name: 'Pedestrian movement and footpath use', q: 'illustrative', src: 'No real data loaded yet' }
};
const SECTION_LAYER = {
  'Terrain and elevation': 'terrain', 'Wind': 'weather', 'Climate and thermal': 'weather', 'Rainfall, erosion and fire indicators': 'weather',
  'Water and flood': 'flood', 'Around the site (500 m)': 'osm', 'Future climate': 'future', 'Design indicators (screening only)': 'design',
  'Geology (illustrative)': 'geology', 'Fire (illustrative)': 'fire', 'Land value (illustrative)': 'value',
  'Construction cost (illustrative)': 'cost', 'Pedestrians and footpaths (illustrative)': 'ped'
};
const STACK_KEY = { terrain: 'terrain', roads: 'osm', paths: 'osm', transit: 'osm', water: 'osm', green: 'osm', built: 'buildings', geology: 'geology', fire: 'fire', value: 'value', ped: 'ped' };
function qualityBadge(key, withSrc) {
  const i = LAYER_INFO[key];
  if (!i) return '';
  return `<span class="qb q-${i.q}" title="${QUALITY[i.q]} Source: ${i.src}.">${i.q}</span>` + (withSrc ? `<span class="qsrc">${i.src}</span>` : '');
}
function qualitySummary(shown) {
  const g = {};
  shown.forEach(([id, name]) => { const i = LAYER_INFO[STACK_KEY[id]]; if (i) (g[i.q] = g[i.q] || []).push(name.replace(/ \(illustrative\)/, '')); });
  return ['measured', 'modelled', 'estimated', 'illustrative'].filter(q => g[q]).map(q => q + ': ' + g[q].join(', ')).join('. ') + '.';
}
function sectionDataNote(title) {
  const t = String(title || '').toLowerCase();
  if (t.includes('geolog')) return 'Data: layers illustrative (made up). Ground line modelled from Open-Meteo elevation, about 90 m grid.';
  if (t.includes('topograph')) return 'Data: ground profile modelled from Open-Meteo elevation, about 90 m grid.';
  return 'Data: ground modelled (Open-Meteo, about 90 m). Buildings and trees from OpenStreetMap, heights estimated unless recorded.';
}
function dataSourcesHTML() {
  return '<h2>Data sources and quality</h2><table class="rp-q"><tr><th>Layer</th><th>Quality</th><th>Source</th></tr>' +
    Object.values(LAYER_INFO).map(i => `<tr><td>${i.name}</td><td><span class="qb q-${i.q}">${i.q}</span></td><td>${i.src}</td></tr>`).join('') +
    '</table><p class="small">Measured: ' + QUALITY.measured + ' Modelled: ' + QUALITY.modelled + ' Estimated: ' + QUALITY.estimated + ' Illustrative: ' + QUALITY.illustrative + '</p>';
}
