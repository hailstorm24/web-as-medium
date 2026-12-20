// Fetches MassDOT data and converts it into the page's data format.
// This is the only file that knows MassDOT's field names.
// Works in the browser and in Node 18+ (scripts/snapshot.mjs uses it too).
import { CONFIG } from './config.js';

const ROAD_FIELDS = [
  'route_id', 'from_measure', 'to_measure', 'Route_Number', 'Route_Direction', 'St_Name',
  'F_F_Class', 'Num_Lanes', 'AADT', 'AADT_Year', 'Local_ID', 'QC_Code',
];
const STATION_FIELDS = ['STATION_NUMBER', 'ROUTE_STREET', 'TOWN', 'STA_TYPE'];

export async function loadLive(config = CONFIG, signal) {
  const { year, layerUrl } = await findLatestYear(config.services.traffic, signal);
  const area = bboxParams(config.extent ?? config.bbox);

  const [roadFeatures, stationFeatures] = await Promise.all([
    queryAll(layerUrl, {
      ...area,
      where: `F_F_Class IN (${config.roadClasses.join(',')}) AND AADT > 0`,
      outFields: ROAD_FIELDS.join(','),
    }, signal),
    queryAll(config.services.stations, {
      ...area,
      where: '1=1',
      outFields: STATION_FIELDS.join(','),
    }, signal),
  ]);

  return toCanonical({ year, roadFeatures, stationFeatures, config, source: layerUrl });
}

// ---------- fetching ----------

async function getJSON(url, params, signal) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const res = await fetch(u, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${u.host}`);
  const json = await res.json();
  if (json.error) throw new Error(`MassDOT: ${json.error.message || 'query failed'}`);
  return json;
}

// The service returns results in pages; keep asking until it says there's no more.
async function queryAll(layerUrl, params, signal) {
  const features = [];
  for (;;) {
    const page = await getJSON(`${layerUrl}/query`, {
      ...params, f: 'geojson', orderByFields: 'OBJECTID', resultOffset: features.length,
    }, signal);
    features.push(...page.features);
    const more = page.exceededTransferLimit || page.properties?.exceededTransferLimit;
    if (!more || page.features.length === 0) return features;
  }
}

async function findLatestYear(serviceUrl, signal) {
  const info = await getJSON(serviceUrl, { f: 'json' }, signal);
  const layers = info.layers
    .map((l) => ({ id: l.id, year: Number(l.name.match(/(\d{4})/)?.[1]) }))
    .filter((l) => l.year)
    .sort((a, b) => b.year - a.year);
  if (!layers.length) throw new Error('No yearly traffic layers found');
  return { year: layers[0].year, layerUrl: `${serviceUrl}/${layers[0].id}` };
}

function bboxParams(bbox) {
  return {
    geometry: bbox.join(','),
    geometryType: 'esriGeometryEnvelope',
    inSR: 4326,
    spatialRel: 'esriSpatialRelIntersects',
    outSR: 4326,
    geometryPrecision: 5,
  };
}

// ---------- converting ----------

export function toCanonical({ year, roadFeatures, stationFeatures, config, source }) {
  const stations = {};
  for (const f of stationFeatures) {
    const p = f.properties;
    if (!f.geometry || p.STATION_NUMBER == null) continue;
    stations[String(p.STATION_NUMBER)] = {
      name: titleCase(p.ROUTE_STREET),
      road: null,
      at: null,
      lngLat: f.geometry.coordinates,
      town: titleCase(p.TOWN),
      type: p.STA_TYPE ?? null,
    };
  }

  const roads = {};
  const volumes = {};
  for (const f of roadFeatures) {
    const p = f.properties;
    if (!f.geometry) continue;
    const id = p.route_id;
    const from = round(p.from_measure);
    const to = round(p.to_measure);
    const paths = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;

    roads[id] ??= {
      name: titleCase(p.St_Name),
      route: p.Route_Number,
      direction: p.Route_Direction,
      class: p.F_F_Class,
      segments: [],
    };
    for (const path of paths) roads[id].segments.push({ from, to, path, lanes: p.Num_Lanes });

    (volumes[id] ??= []).push({
      from,
      to,
      aadt: p.AADT,
      countedIn: p.AADT_Year,
      method: methodOf(p.QC_Code),
      station: stations[p.Local_ID] ? p.Local_ID : null,
    });
  }
  for (const r of Object.values(roads)) r.segments.sort((a, b) => a.from - b.from);
  for (const v of Object.values(volumes)) v.sort((a, b) => a.from - b.from);

  // Place each station on the nearest road, as a mile marker along it.
  for (const s of Object.values(stations)) {
    const hit = nearestRoadPoint(roads, s.lngLat, config.stationSnapMeters);
    if (hit) Object.assign(s, hit);
  }

  // A station's number is the traffic on the segment MassDOT assigned to it.
  const stationVolumes = {};
  for (const ranges of Object.values(volumes)) {
    for (const v of ranges) {
      if (v.station && !stationVolumes[v.station]) {
        stationVolumes[v.station] = { aadt: v.aadt, countedIn: v.countedIn };
      }
    }
  }

  return {
    meta: {
      version: 1,
      bbox: config.extent ?? config.bbox,
      units: { volume: 'vehicles/day, both directions (AADT)', measure: 'miles along route' },
      generated: new Date().toISOString(),
    },
    roads,
    stations,
    years: {
      [year]: { source, volumes, stations: stationVolumes },
    },
  };
}

function methodOf(qc = '') {
  if (/assigned station/i.test(qc)) return 'count';
  if (/grown/i.test(qc)) return 'grown';
  if (/interpolation/i.test(qc)) return 'interpolated';
  if (/default/i.test(qc)) return 'default';
  return 'unknown';
}

// Each segment's bounding box in lng/lat, worked out once, so a station only measures the
// segments that come near it. (Measuring every point of every road for every station froze
// the page for about half a second.)
const segmentBoxes = new WeakMap();
function boxOf(seg) {
  let box = segmentBoxes.get(seg);
  if (!box) {
    box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of seg.path) {
      if (x < box[0]) box[0] = x;
      if (y < box[1]) box[1] = y;
      if (x > box[2]) box[2] = x;
      if (y > box[3]) box[3] = y;
    }
    segmentBoxes.set(seg, box);
  }
  return box;
}

function nearestRoadPoint(roads, [lng, lat], maxMeters) {
  const kx = 111320 * Math.cos((lat * Math.PI) / 180);
  const ky = 110540;
  const dLng = maxMeters / kx;
  const dLat = maxMeters / ky;
  let best = null;
  for (const [roadId, road] of Object.entries(roads)) {
    for (const seg of road.segments) {
      const [w, s, e, n] = boxOf(seg);
      if (lng < w - dLng || lng > e + dLng || lat < s - dLat || lat > n + dLat) continue;
      const pts = seg.path.map(([x, y]) => [(x - lng) * kx, (y - lat) * ky]); // meters, station at origin
      let walked = 0;
      let total = 0;
      for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1];
        const [bx, by] = pts[i];
        const len = Math.hypot(bx - ax, by - ay);
        const t = len ? Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / (len * len))) : 0;
        const d = Math.hypot(ax + t * (bx - ax), ay + t * (by - ay));
        if (d <= maxMeters && (!best || d < best.d)) {
          const frac = total ? (walked + t * len) / total : 0;
          best = { d, road: roadId, at: round(seg.from + frac * (seg.to - seg.from)) };
        }
        walked += len;
      }
    }
  }
  return best && { road: best.road, at: best.at };
}

function titleCase(s) {
  if (!s) return null;
  return String(s).toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).trim();
}

function round(n, places = 4) {
  const k = 10 ** places;
  return Math.round(n * k) / k;
}
