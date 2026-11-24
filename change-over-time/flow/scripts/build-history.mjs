// Builds data/history.json: traffic for every past year MassDOT publishes (2004 onward),
// lined up onto today's road segments.
//
// Older years can't be joined by route + mile marker (before 2015 every segment's mile
// marker starts at 0, and many city streets have no route key). So we match by location:
// for each of today's segments, take the nearest old segment within MATCH_METERS,
// preferring one with the same route number.
//
// Run: node scripts/build-history.mjs   (takes a minute or two)
import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../js/config.js';
import { loadLive } from '../js/load.js';

const MATCH_METERS = 30;

// Local flat coordinates in meters (fine at city scale).
const LAT0 = (CONFIG.bbox[1] + CONFIG.bbox[3]) / 2;
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const KY = 110540;
const toXY = ([lng, lat]) => [lng * KX, lat * KY];
const CELL = 50; // meters, spatial grid size
const SERVICES = [
  // Listed from most to least preferred when two services cover the same year.
  'https://gis.massdot.state.ma.us/arcgis/rest/services/Roads/TrafficInventoryYearEnd/MapServer',
  'https://gis.massdot.state.ma.us/arcgis/rest/services/Roads/RoadInventoryYearEndFiles/MapServer',
  'https://gis.massdot.state.ma.us/arcgis/rest/services/Roads/RoadInventoryHistory/MapServer',
];
// MassDOT renamed fields over the years; these are the spellings to try (case-insensitive).
const FIELD_NAMES = {
  aadt: ['aadt', 'adt'],
  countedIn: ['aadt_year', 'adtyear'],
  fclass: ['f_f_class', 'functionalclassification'],
  routeNumber: ['route_number', 'routenumber'],
};

const log = (...a) => console.log(...a);

// ---------- 1. today's roads ----------
log('Loading current roads…');
const current = await loadLive(CONFIG);
const currentYear = Number(Object.keys(current.years)[0]);

// ---------- 2. find every yearly layer with traffic numbers ----------
log('Finding yearly layers…');
const layers = new Map(); // year -> { url, fields }
for (const service of SERVICES) {
  const info = await getJSON(service, { f: 'json' });
  for (const l of info.layers) {
    const year = Number(l.name.match(/(\d{4})/)?.[1]);
    if (!year || layers.has(year)) continue;
    const url = `${service}/${l.id}`;
    const detail = await getJSON(url, { f: 'json' });
    const byLower = Object.fromEntries(detail.fields.map((f) => [f.name.toLowerCase(), f.name]));
    const fields = Object.fromEntries(
      Object.entries(FIELD_NAMES).map(([k, names]) => [k, names.map((n) => byLower[n]).find(Boolean) ?? null]),
    );
    if (fields.aadt && fields.fclass) layers.set(year, { url, fields });
  }
}
const years = [...layers.keys()].sort();
log(`Years with traffic numbers: ${years.join(', ')}`);

// ---------- 3. match each year onto today's segments ----------
const segments = flattenCurrentSegments(current);
const out = {};
await runPool(years, 4, async (year) => {
  if (year === currentYear) {
    out[year] = { source: 'live layer', volumes: current.years[year].volumes, stations: current.years[year].stations };
    log(`${year}: same as live layer`);
    return;
  }
  const { url, fields } = layers.get(year);
  const features = await queryAll(url, {
    where: `${fields.fclass} IN (${CONFIG.roadClasses.join(',')}) AND ${fields.aadt} > 0`,
    outFields: Object.values(fields).filter(Boolean).join(','),
  });
  const old = indexOldFeatures(features, fields);
  let matched = 0;
  const volumes = {};
  for (const seg of segments) {
    const hit = nearestOld(old, seg);
    if (!hit) continue;
    matched++;
    (volumes[seg.roadId] ??= []).push({ from: seg.from, to: seg.to, aadt: hit.aadt, countedIn: hit.countedIn });
  }
  for (const id of Object.keys(volumes)) volumes[id] = mergeRanges(volumes[id]);
  out[year] = { source: url, volumes, stations: {} };
  log(`${year}: ${features.length} old segments, matched ${matched}/${segments.length} current segments`);
});

// ---------- 4. write ----------
const history = {
  meta: {
    version: 1,
    bbox: CONFIG.bbox,
    roadClasses: CONFIG.roadClasses,
    matchedTo: `${currentYear} road segments`,
    matchMeters: MATCH_METERS,
    generated: new Date().toISOString(),
  },
  years: Object.fromEntries(Object.keys(out).sort().map((y) => [y, out[y]])),
};
const dir = new URL('../data/', import.meta.url);
await mkdir(fileURLToPath(dir), { recursive: true });
const file = fileURLToPath(new URL('history.json', dir));
await writeFile(file, JSON.stringify(history));
log(`Saved ${Object.keys(out).length} years -> ${file}`);

// ======================================================================

async function getJSON(url, params) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(u);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json.error) throw new Error(json.error.message || 'query failed');
      return json;
    } catch (err) {
      if (attempt >= 3) throw new Error(`${err.message} (${u.pathname})`);
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
}

async function queryAll(layerUrl, params) {
  const features = [];
  for (;;) {
    const page = await getJSON(`${layerUrl}/query`, {
      ...params,
      geometry: CONFIG.bbox.join(','),
      geometryType: 'esriGeometryEnvelope',
      inSR: 4326,
      spatialRel: 'esriSpatialRelIntersects',
      outSR: 4326,
      geometryPrecision: 5,
      orderByFields: 'OBJECTID',
      resultOffset: features.length,
      f: 'geojson',
    });
    features.push(...page.features);
    const more = page.exceededTransferLimit || page.properties?.exceededTransferLimit;
    if (!more || page.features.length === 0) return features;
  }
}

async function runPool(items, size, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => {
    while (queue.length) await fn(queue.shift());
  }));
}

function flattenCurrentSegments(data) {
  const list = [];
  for (const [roadId, road] of Object.entries(data.roads)) {
    for (const seg of road.segments) {
      list.push({
        roadId, from: seg.from, to: seg.to, route: normRoute(road.route), fclass: road.class,
        mid: toXY(pointHalfway(seg.path)),
      });
    }
  }
  return list;
}

function pointHalfway(path) {
  const xy = path.map(toXY);
  let total = 0;
  for (let i = 1; i < xy.length; i++) total += Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]);
  let walked = 0;
  for (let i = 1; i < xy.length; i++) {
    const len = Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]);
    if (walked + len >= total / 2 && len > 0) {
      const t = (total / 2 - walked) / len;
      return [path[i - 1][0] + t * (path[i][0] - path[i - 1][0]), path[i - 1][1] + t * (path[i][1] - path[i - 1][1])];
    }
    walked += len;
  }
  return path[0];
}

// Spatial grid of old edges so each lookup only checks nearby ones.
function indexOldFeatures(features, fields) {
  const grid = new Map();
  for (const f of features) {
    if (!f.geometry) continue;
    const p = f.properties;
    const info = {
      aadt: p[fields.aadt],
      countedIn: fields.countedIn && p[fields.countedIn] > 1900 ? p[fields.countedIn] : null,
      route: normRoute(fields.routeNumber ? p[fields.routeNumber] : null),
      fclass: p[fields.fclass],
    };
    const paths = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const path of paths) {
      const xy = path.map(toXY);
      for (let i = 1; i < xy.length; i++) {
        const a = xy[i - 1];
        const b = xy[i];
        const edge = { a, b, info };
        const cx0 = Math.floor(Math.min(a[0], b[0]) / CELL);
        const cx1 = Math.floor(Math.max(a[0], b[0]) / CELL);
        const cy0 = Math.floor(Math.min(a[1], b[1]) / CELL);
        const cy1 = Math.floor(Math.max(a[1], b[1]) / CELL);
        for (let cx = cx0; cx <= cx1; cx++) {
          for (let cy = cy0; cy <= cy1; cy++) {
            const key = `${cx},${cy}`;
            if (!grid.has(key)) grid.set(key, []);
            grid.get(key).push(edge);
          }
        }
      }
    }
  }
  return grid;
}

function nearestOld(grid, seg) {
  const [px, py] = seg.mid;
  const cx = Math.floor(px / CELL);
  const cy = Math.floor(py / CELL);
  let bestSame = null;
  let bestAny = null;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (const e of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
        const d = distToEdge(px, py, e.a, e.b);
        if (d > MATCH_METERS) continue;
        if (seg.route && e.info.route === seg.route) {
          if (!bestSame || d < bestSame.d) bestSame = { d, info: e.info };
        } else if (Math.abs((e.info.fclass ?? 9) - (seg.fclass ?? 9)) <= 1) {
          if (!bestAny || d < bestAny.d) bestAny = { d, info: e.info };
        }
      }
    }
  }
  return (bestSame ?? bestAny)?.info ?? null;
}

function distToEdge(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// "93", "093", " 93 " -> "93"; empty / zero -> null
function normRoute(r) {
  if (r == null) return null;
  const s = String(r).trim().toUpperCase().replace(/^0+/, '');
  return s && s !== 'N/A' ? s : null;
}

// Joins neighboring ranges with the same numbers to keep the file small.
function mergeRanges(ranges) {
  ranges.sort((a, b) => a.from - b.from);
  const merged = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && last.aadt === r.aadt && last.countedIn === r.countedIn && Math.abs(last.to - r.from) < 1e-3) {
      last.to = r.to;
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}
