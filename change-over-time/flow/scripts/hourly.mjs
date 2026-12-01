// Builds data/hourly.json: how a road's daily traffic spreads over the 24 hours of the day,
// from FHWA's Travel Monitoring Analysis System (TMAS): every hour of every day at
// Massachusetts' permanent count stations, by direction.
// Run from anywhere: node change-over-time/flow/scripts/hourly.mjs [year]
//
// For each road class (1 interstate, 2 freeway, 3 principal arterial; urban stations only)
// and day type (weekday, weekend), the file gives two 24-hour curves:
//   peak:    the direction of the morning commute
//   counter: the other direction
// Each number is the share of the road's two-way daily traffic that passes in that hour in
// that direction, so the 48 numbers of a curve pair add up to 1.
//
// Which way is the morning commute? TMAS stations have no coordinates in the public data,
// so it's worked out from the counts: of a station's two directions, the one carrying a
// larger share of its traffic 6-9 am than 3-6 pm. The page then treats "toward downtown
// Boston" as that direction.
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Yearly TMAS volume files on data.transportation.gov (Socrata). Same columns every year.
const DATASETS = {
  2023: 'kv7k-jsg5',
  2022: 'ytjj-yht4',
  2021: '9fns-puia',
  2019: '2hya-qc6x',
};
const STATE = '25'; // Massachusetts (FIPS)
const CLASSES = ['1', '2', '3'];
const AM = [6, 7, 8];    // 6:00-9:00
const PM = [15, 16, 17]; // 15:00-18:00

const year = Number(process.argv[2] ?? 2023);
const id = DATASETS[year];
if (!id) throw new Error(`No dataset id for ${year}. Known: ${Object.keys(DATASETS).join(', ')}`);
const endpoint = `https://data.transportation.gov/resource/${id}.json`;

// Hourly totals per station, direction and day type, summed over lanes and days (server-side).
const rows = [];
for (;;) {
  const q = new URLSearchParams({
    $select: 'station_id,fsystem_cd,direction,week_day,hours,sum(veh_count) as v',
    $where: `state_cd='${STATE}' AND rural_urban='U' AND fsystem_cd in(${CLASSES.map((c) => `'${c}'`).join(',')})`,
    $group: 'station_id,fsystem_cd,direction,week_day,hours',
    $order: 'station_id,direction,week_day,hours',
    $limit: '50000',
    $offset: String(rows.length),
  });
  const res = await fetch(`${endpoint}?${q}`, { signal: AbortSignal.timeout(600000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} from data.transportation.gov: ${await res.text()}`);
  const page = await res.json();
  rows.push(...page);
  if (page.length < 50000) break;
}

// station -> { cls, dirs: { direction: { Weekday: [24], Weekend: [24] } } }
const stations = new Map();
for (const r of rows) {
  const s = stations.get(r.station_id) ?? { cls: r.fsystem_cd, dirs: {} };
  stations.set(r.station_id, s);
  const dir = (s.dirs[r.direction] ??= { Weekday: new Array(24).fill(0), Weekend: new Array(24).fill(0) });
  dir[r.week_day][Number(r.hours.slice(0, 2))] += Number(r.v);
}

const sum = (a, hours = a.map((_, h) => h)) => hours.reduce((n, h) => n + a[h], 0);
const opposite = (d) => String(((Number(d) + 3) % 8) + 1); // 1 N <-> 5 S, 3 E <-> 7 W, ...

const totals = {};
for (const c of CLASSES) {
  totals[c] = {};
  for (const day of ['Weekday', 'Weekend']) {
    totals[c][day] = { peak: new Array(24).fill(0), counter: new Array(24).fill(0), stations: 0 };
  }
}
let used = 0;
let skipped = 0;
for (const s of stations.values()) {
  // Need exactly one pair of opposite directions (codes 1-8), both with weekday traffic.
  const dirs = Object.keys(s.dirs).filter((d) => d >= '1' && d <= '8' && sum(s.dirs[d].Weekday) > 0);
  if (dirs.length !== 2 || opposite(dirs[0]) !== dirs[1]) { skipped++; continue; }
  const [a, b] = dirs.map((d) => s.dirs[d]);
  const amShare = (x) => sum(x.Weekday, AM) / sum(x.Weekday, PM);
  const [peak, counter] = amShare(a) >= amShare(b) ? [a, b] : [b, a];
  for (const day of ['Weekday', 'Weekend']) {
    const t = totals[s.cls][day];
    for (let h = 0; h < 24; h++) {
      t.peak[h] += peak[day][h];
      t.counter[h] += counter[day][h];
    }
    t.stations++;
  }
  used++;
}

const round = (x) => Math.round(x * 1e5) / 1e5;
const classes = {};
for (const c of CLASSES) {
  classes[c] = {};
  for (const [day, key] of [['Weekday', 'weekday'], ['Weekend', 'weekend']]) {
    const t = totals[c][day];
    const all = sum(t.peak) + sum(t.counter);
    classes[c][key] = {
      stations: t.stations,
      peak: t.peak.map((v) => round(v / all)),
      counter: t.counter.map((v) => round(v / all)),
    };
  }
}

const out = {
  meta: {
    source: `FHWA Travel Monitoring Analysis System (TMAS), traffic volume ${year}`,
    url: endpoint,
    state: 'Massachusetts, urban continuous count stations',
    stationsUsed: used,
    stationsSkipped: skipped,
    hours: 'index 0 = 00:00-01:00, local time',
    values: 'share of the road\'s two-way daily traffic, per hour and direction; peak + counter sum to 1',
    peakDirection: 'the direction carrying a larger share of its traffic 6-9 am than 3-6 pm',
    generated: new Date().toISOString(),
  },
  classes,
};
const file = fileURLToPath(new URL('../data/hourly.json', import.meta.url));
await writeFile(file, JSON.stringify(out, null, 1));
console.log(`Saved ${year}: ${used} stations (${skipped} skipped) -> ${file}`);
for (const c of CLASSES) {
  const w = classes[c].weekday;
  const pct = (a) => a.map((v) => (v * 100).toFixed(1).padStart(4)).join(' ');
  console.log(`class ${c} weekday (${w.stations} stations)\n  peak    ${pct(w.peak)}\n  counter ${pct(w.counter)}`);
}
