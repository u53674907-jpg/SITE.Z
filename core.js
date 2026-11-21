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
