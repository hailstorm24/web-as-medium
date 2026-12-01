// Lookups over the data format. No drawing, no MassDOT field names.

// Traffic (vehicles/day) at a mile marker along a road in a given year, or null.
export function volumeAt(data, roadId, mile, year) {
  const ranges = data.years[year]?.volumes[roadId];
  if (!ranges) return null;
  const hit = ranges.find((r) => mile >= r.from && mile <= r.to);
  return hit ? hit.aadt : null;
}

export function yearsOf(data) {
  return Object.keys(data.years).map(Number).sort((a, b) => a - b);
}

// Joins a road's segments into continuous "runs" that dots can travel along.
// A run breaks wherever the road has a gap (e.g. it leaves the map and comes back).
// Runs only depend on road shapes, so they're the same for every year.
// Each run: { roadId, points: [[lng, lat], ...], edgeMiles: [mile marker per edge] }
export function buildRuns(data, { maxGapMiles = 0.01, maxGapMeters = 30 } = {}) {
  const runs = [];
  for (const [roadId, road] of Object.entries(data.roads)) {
    let run = null;
    let lastTo = null;
    for (const seg of road.segments) {
      if (seg.path.length < 2) { run = null; continue; }
      const start = seg.path[0];
      const joins = run
        && Math.abs(seg.from - lastTo) <= maxGapMiles
        && metersBetween(run.points[run.points.length - 1], start) <= maxGapMeters;

      if (!joins) {
        run = { roadId, points: [start], edgeMiles: [] };
        runs.push(run);
      }
      // Mile marker at the middle of each edge, so long segments can carry several numbers.
      const lens = [];
      let total = 0;
      for (let i = 1; i < seg.path.length; i++) {
        const len = metersBetween(seg.path[i - 1], seg.path[i]);
        lens.push(len);
        total += len;
      }
      let walked = 0;
      for (let i = 1; i < seg.path.length; i++) {
        const frac = total ? (walked + lens[i - 1] / 2) / total : 0.5;
        walked += lens[i - 1];
        run.points.push(seg.path[i]);
        run.edgeMiles.push(seg.from + frac * (seg.to - seg.from));
      }
      lastTo = seg.to;
    }
  }
  return runs;
}

// Traffic for every edge of a run in one year (0 where there's no number).
export function runVolumes(data, run, year) {
  const out = new Float32Array(run.edgeMiles.length);
  let lastMile = NaN;
  let lastValue = 0;
  for (let i = 0; i < out.length; i++) {
    const mile = run.edgeMiles[i];
    if (mile !== lastMile) {
      lastMile = mile;
      lastValue = volumeAt(data, run.roadId, mile, year) ?? 0;
    }
    out[i] = lastValue;
  }
  return out;
}

// [lng, lat] at a mile marker along a road, or null if the road doesn't reach it.
export function pointAtMile(data, roadId, mile) {
  const road = data.roads[roadId];
  if (!road) return null;
  const seg = road.segments.find((s) => mile >= s.from && mile <= s.to && s.path.length > 1);
  if (!seg) return null;
  const lens = [];
  let total = 0;
  for (let i = 1; i < seg.path.length; i++) {
    lens.push(metersBetween(seg.path[i - 1], seg.path[i]));
    total += lens[i - 1];
  }
  let want = seg.to > seg.from ? ((mile - seg.from) / (seg.to - seg.from)) * total : 0;
  for (let i = 1; i < seg.path.length; i++) {
    if (want <= lens[i - 1] || i === seg.path.length - 1) {
      const t = lens[i - 1] ? Math.min(1, want / lens[i - 1]) : 0;
      const [a, b] = [seg.path[i - 1], seg.path[i]];
      return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
    }
    want -= lens[i - 1];
  }
  return seg.path[seg.path.length - 1];
}

function metersBetween([lng1, lat1], [lng2, lat2]) {
  const kx = 111320 * Math.cos((lat1 * Math.PI) / 180);
  return Math.hypot((lng2 - lng1) * kx, (lat2 - lat1) * 110540);
}
