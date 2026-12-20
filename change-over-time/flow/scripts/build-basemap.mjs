// Builds data/basemap.json: the water shapes the page draws as its background, from MassGIS.
// Source: MassGIS 1:25,000 USGS-MassDEP Hydrography, water bodies layer.
//   POLY_CODE 1 = reservoirs, 6 = lakes, ponds and rivers, 8 = salt water (harbor, estuaries, ocean).
//   Wetland codes (2, 5, 7) are left out.
// The background doesn't change, so it's built once instead of fetched on every page load.
//
// Run: node scripts/build-basemap.mjs
import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../js/config.js';

const LAYER = 'https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/1_25_000_USGS_MassDEP_Hydrography/FeatureServer/1';
const WATER_CODES = [1, 6, 8];
const MIN_AREA_M2 = 5000;          // skip ponds smaller than half a hectare (salt water is always kept)
const SIMPLIFY_DEG = 0.00005;      // about 5 m: invisible at this zoom, much smaller file

// Clip a little outside the map rectangle so edges never show on wide screens.
const [w, s, e, n] = CONFIG.extent ?? CONFIG.bbox;
const padX = (e - w) * 0.05;
const padY = (n - s) * 0.05;
const clip = [w - padX, s - padY, e + padX, n + padY];

const features = [];
for (;;) {
  const u = new URL(`${LAYER}/query`);
  Object.entries({
    where: `POLY_CODE IN (${WATER_CODES.join(',')})`,
    geometry: clip.join(','),
    geometryType: 'esriGeometryEnvelope',
    inSR: 4326,
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'POLY_CODE,Shape__Area',
    outSR: 4326,
    maxAllowableOffset: SIMPLIFY_DEG,
    geometryPrecision: 5,
    orderByFields: 'OBJECTID',
    resultOffset: features.length,
    f: 'geojson',
  }).forEach(([k, v]) => u.searchParams.set(k, v));
  const res = await fetch(u);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const page = await res.json();
  if (page.error) throw new Error(page.error.message);
  features.push(...page.features);
  if (!(page.exceededTransferLimit || page.properties?.exceededTransferLimit) || !page.features.length) break;
}

// Each water body becomes a list of rings ([[lng, lat], ...]); holes (islands) are just more
// rings, and the page fills with the even-odd rule so they come out as land.
const water = [];
let kept = 0;
for (const f of features) {
  const { POLY_CODE: code, Shape__Area: area } = f.properties;
  if (code !== 8 && area < MIN_AREA_M2) continue;
  if (!f.geometry) continue;
  const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const rings of polygons) {
    const clipped = rings.map((r) => clipRing(r, clip)).filter((r) => r.length >= 4);
    if (clipped.length) { water.push(clipped); kept++; }
  }
}

const out = {
  meta: {
    source: 'MassGIS 1:25,000 USGS-MassDEP Hydrography (water bodies)',
    sourceUrl: LAYER,
    waterCodes: WATER_CODES,
    bbox: clip,
    generated: new Date().toISOString(),
  },
  water,
};
const file = fileURLToPath(new URL('../data/basemap.json', import.meta.url));
await mkdir(fileURLToPath(new URL('../data/', import.meta.url)), { recursive: true });
await writeFile(file, JSON.stringify(out));
const points = water.flat(2).length;
console.log(`${features.length} water bodies fetched, ${kept} shapes kept, ${points.toLocaleString()} points -> ${file}`);

// Sutherland–Hodgman: clip one ring to a lng/lat rectangle.
function clipRing(ring, [x0, y0, x1, y1]) {
  const edges = [
    (p) => p[0] >= x0, (p) => p[0] <= x1, (p) => p[1] >= y0, (p) => p[1] <= y1,
  ];
  const cross = [
    (a, b) => at(a, b, (x0 - a[0]) / (b[0] - a[0])),
    (a, b) => at(a, b, (x1 - a[0]) / (b[0] - a[0])),
    (a, b) => at(a, b, (y0 - a[1]) / (b[1] - a[1])),
    (a, b) => at(a, b, (y1 - a[1]) / (b[1] - a[1])),
  ];
  let pts = ring;
  for (let k = 0; k < 4; k++) {
    const inside = edges[k];
    const next = [];
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i];
      const prev = pts[(i + pts.length - 1) % pts.length];
      if (inside(cur)) {
        if (!inside(prev)) next.push(cross[k](prev, cur));
        next.push(cur);
      } else if (inside(prev)) {
        next.push(cross[k](prev, cur));
      }
    }
    pts = next;
    if (!pts.length) return [];
  }
  return pts.map(([x, y]) => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5]);
}

function at(a, b, t) {
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}
