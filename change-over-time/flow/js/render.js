// Draws roads + stations, animates traffic dots, and eases between years.
//
// How the dots work: each dot stands for a fixed number of vehicles a day
// (config.dots.vehiclesPerDot). A road gets (vehicles each way / vehiclesPerDot)
// dots per km in each direction, scattered at random positions with slightly
// different speeds.
//
// Traffic changes along a road and between years, so each run is seeded with enough
// random dots for its busiest moment, and each dot has a random number u in [0, 1).
// A dot is drawn only where u < (traffic here / run's busiest traffic). On average
// that leaves exactly the right number of dots per km, still randomly placed, and a
// dot "exits" where the road gets quieter.
//
// Changing year eases each edge's traffic from the old number to the new one, so
// dots fade in and out gradually.
import { buildRuns, runVolumes, volumeAt, yearsOf } from './model.js';

const TRANSITION_MS = 900;
const WIDTH_BUCKETS = 12;

export function createRenderer({ waterCanvas, roadsCanvas, dotsCanvas, tip, data, basemap, config }) {
  const years = yearsOf(data);
  const runs = buildRuns(data);
  for (const run of runs) {
    run.byYear = new Map(years.map((y) => [y, runVolumes(data, run, y)]));
    run.max = 0;
    for (const v of run.byYear.values()) for (const x of v) if (x > run.max) run.max = x;
    run.meters = runMeters(run.points);
  }
  let maxVolume = 1;
  for (const run of runs) for (const v of run.byYear.values()) for (const x of v) if (x > maxVolume) maxVolume = x;

  let year = years[years.length - 1];
  for (const run of runs) run.cur = Float32Array.from(run.byYear.get(year));
  let transition = null; // { start, from: [Float32Array per run] }

  let scene = null;
  const css = () => getComputedStyle(document.documentElement);

  function layout() {
    const width = roadsCanvas.clientWidth;
    const height = roadsCanvas.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    for (const c of [waterCanvas, roadsCanvas, dotsCanvas]) {
      c.width = Math.round(width * dpr);
      c.height = Math.round(height * dpr);
      c.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    const view = fitMercator(config.bbox, width, height, 24);
    if (config.basemap?.type === 'tiles') {
      drawTiles(document.getElementById('basemap'), view, width, height, config.basemap.base, config.basemap.maxZoom);
      if (config.basemap.labels) {
        drawTiles(document.getElementById('labels'), view, width, height, config.basemap.labels, config.basemap.maxZoom);
      }
    } else if (basemap) {
      drawWater(waterCanvas, view.project, basemap, width, height);
    }
    for (const run of runs) prepareRun(run, view.project, config.dots);
    scene = {
      width,
      height,
      stations: Object.entries(data.stations).map(([id, s]) => ({ id, ...s, xy: view.project(s.lngLat) })),
    };
    drawStatic();
  }

  function drawStatic() {
    const ctx = roadsCanvas.getContext('2d');
    const style = css();
    ctx.clearRect(0, 0, scene.width, scene.height);
    ctx.lineCap = 'round';
    ctx.strokeStyle = style.getPropertyValue('--road').trim();

    // One path per width bucket keeps this fast enough to redraw every frame of a transition.
    if (config.roadLines) drawRoadLines(ctx);
    if (!config.stations) return;

    for (const s of scene.stations) {
      const hasNumber = s.road && volumeAt(data, s.road, s.at, year) != null;
      ctx.beginPath();
      ctx.arc(s.xy[0], s.xy[1], hasNumber ? 2.6 : 2, 0, Math.PI * 2);
      ctx.fillStyle = style.getPropertyValue(hasNumber ? '--station' : '--station-dim').trim();
      ctx.fill();
    }
  }

  function drawRoadLines(ctx) {
    const buckets = Array.from({ length: WIDTH_BUCKETS + 1 }, () => new Path2D());
    for (const run of runs) {
      for (let i = 0; i < run.cur.length; i++) {
        const b = Math.round(Math.sqrt(run.cur[i] / maxVolume) * WIDTH_BUCKETS);
        buckets[b].moveTo(...run.xy[i]);
        buckets[b].lineTo(...run.xy[i + 1]);
      }
    }
    buckets.forEach((path, b) => {
      ctx.lineWidth = 1 + (6 * b) / WIDTH_BUCKETS;
      ctx.stroke(path);
    });
  }

  function step(now) {
    if (!transition) return;
    const k = Math.min(1, (now - transition.start) / TRANSITION_MS);
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; // ease in-out
    runs.forEach((run, r) => {
      const from = transition.from[r];
      const to = run.byYear.get(year);
      for (let i = 0; i < run.cur.length; i++) run.cur[i] = from[i] + (to[i] - from[i]) * e;
    });
    drawStatic();
    if (k >= 1) transition = null;
  }

  function drawDots(timeMs) {
    const ctx = dotsCanvas.getContext('2d');
    const { speedPxPerSec, sizePx } = config.dots;
    const travelled = (timeMs / 1000) * speedPxPerSec;
    const half = sizePx / 2;
    ctx.clearRect(0, 0, scene.width, scene.height);
    ctx.fillStyle = css().getPropertyValue('--dot').trim();

    for (const run of runs) {
      if (run.length <= 0 || run.max <= 0) continue;
      for (const dot of run.dots) {
        let s = (dot.start + travelled * dot.speed) % run.length;
        if (dot.side < 0) s = run.length - s; // opposite direction travels backwards along the line
        const i = edgeAt(run.cum, s);
        if (dot.u >= run.cur[i] / run.max) continue;
        const [ax, ay] = run.xy[i];
        const t = (s - run.cum[i]) / (run.cum[i + 1] - run.cum[i] || 1);
        const [nx, ny] = run.normals[i];
        const off = dot.lane * dot.side;
        const x = ax + t * (run.xy[i + 1][0] - ax) + nx * off;
        const y = ay + t * (run.xy[i + 1][1] - ay) + ny * off;
        ctx.fillRect(x - half, y - half, sizePx, sizePx);
      }
    }
  }

  function showTip(event) {
    if (!config.stations) return;
    const rect = roadsCanvas.getBoundingClientRect();
    const mx = event.clientX - rect.left;
    const my = event.clientY - rect.top;
    let best = null;
    for (const s of scene.stations) {
      const d = Math.hypot(s.xy[0] - mx, s.xy[1] - my);
      if (d < 10 && (!best || d < best.d)) best = { d, s };
    }
    if (!best) { tip.hidden = true; return; }
    const { s } = best;
    const onRoad = s.road ? volumeAt(data, s.road, s.at, year) : null;
    const volume = onRoad != null
      ? `${Math.round(onRoad).toLocaleString()} vehicles/day <span>(${year})</span>`
      : `<span>no number for ${year}</span>`;
    tip.innerHTML = `<strong>${s.name || 'Station'}</strong><br>${s.town ?? ''} · station ${s.id}<br>${volume}`;
    tip.style.left = `${mx + 12}px`;
    tip.style.top = `${my + 12}px`;
    tip.hidden = false;
  }

  function setYear(next) {
    if (next === year || !data.years[next]) return;
    transition = { start: performance.now(), from: runs.map((r) => Float32Array.from(r.cur)) };
    year = next;
  }

  layout();
  window.addEventListener('resize', layout);
  roadsCanvas.parentElement.addEventListener('mousemove', showTip);
  roadsCanvas.parentElement.addEventListener('mouseleave', () => { tip.hidden = true; });

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const stats = { dots: 0, drawMs: 0, fps: 0 };
  let frames = 0;
  let windowStart = performance.now();
  function frame(t) {
    const t0 = performance.now();
    if (transition && reduceMotion.matches) transition.start = -Infinity; // jump straight to the new year
    step(t0);
    drawDots(reduceMotion.matches ? 0 : t);
    stats.drawMs = 0.9 * stats.drawMs + 0.1 * (performance.now() - t0);
    frames++;
    if (t0 - windowStart >= 1000) {
      stats.fps = Math.round((frames * 1000) / (t0 - windowStart));
      stats.dots = runs.reduce((n, r) => n + r.dots.length, 0);
      frames = 0;
      windowStart = t0;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return { years, setYear, stats, get year() { return year; } };
}

// Converts a run from lng/lat to screen pixels and scatters its dots (in place).
function prepareRun(run, project, { vehiclesPerDot, speedJitter = 0, bandHalfWidthPx = 3, centerGapPx = 0, sizePx = 1 }) {
  // Closest a dot's center may sit to the centerline so its edge stays centerGapPx/2 away.
  const innerPx = centerGapPx / 2 + sizePx / 2;
  const laneSpanPx = Math.max(0, bandHalfWidthPx - innerPx);
  run.xy = run.points.map(project);
  run.cum = [0];
  run.normals = [];
  for (let i = 1; i < run.xy.length; i++) {
    const dx = run.xy[i][0] - run.xy[i - 1][0];
    const dy = run.xy[i][1] - run.xy[i - 1][1];
    const len = Math.hypot(dx, dy);
    run.cum.push(run.cum[i - 1] + len);
    run.normals.push(len ? [-dy / len, dx / len] : [0, 0]);
  }
  run.length = run.cum[run.cum.length - 1];
  run.dots = [];
  // Dots needed in each direction at this run's busiest moment.
  const count = poisson(((run.max / 2) / vehiclesPerDot) * (run.meters / 1000));
  for (const side of [1, -1]) {
    for (let k = 0; k < count; k++) {
      run.dots.push({
        start: Math.random() * run.length,
        u: Math.random(),
        side,
        speed: 1 + speedJitter * (2 * Math.random() - 1),
        lane: innerPx + Math.random() * laneSpanPx, // distance from the centerline, on this direction's side
      });
    }
  }
}

// Real-world length of a run in meters.
function runMeters(points) {
  let m = 0;
  for (let i = 1; i < points.length; i++) {
    const [lng1, lat1] = points[i - 1];
    const [lng2, lat2] = points[i];
    const kx = 111320 * Math.cos((lat1 * Math.PI) / 180);
    m += Math.hypot((lng2 - lng1) * kx, (lat2 - lat1) * 110540);
  }
  return m;
}

// Random whole number with the given average, so short quiet roads still sometimes get a dot.
function poisson(mean) {
  if (mean > 30) return Math.round(mean + Math.sqrt(mean) * gaussian());
  const limit = Math.exp(-mean);
  let k = 0;
  let p = Math.random();
  while (p > limit) { k++; p *= Math.random(); }
  return k;
}

function gaussian() {
  return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
}

// Index of the edge containing distance s along the run (binary search).
function edgeAt(cum, s) {
  let lo = 0;
  let hi = cum.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid] <= s) lo = mid; else hi = mid - 1;
  }
  return lo;
}

// Web Mercator, scaled to fit the bbox inside width x height.
// Mercator x and y run from -0.5 to 0.5 across the world (north is negative y).
function fitMercator([w, s, e, n], width, height, pad) {
  const merc = ([lng, lat]) => {
    const r = (lat * Math.PI) / 180;
    return [lng / 360, -Math.log(Math.tan(Math.PI / 4 + r / 2)) / (2 * Math.PI)];
  };
  const [x0, y0] = merc([w, n]);
  const [x1, y1] = merc([e, s]);
  const scale = Math.min((width - 2 * pad) / (x1 - x0), (height - 2 * pad) / (y1 - y0));
  const ox = (width - scale * (x1 - x0)) / 2;
  const oy = (height - scale * (y1 - y0)) / 2;
  const project = (lngLat) => {
    const [x, y] = merc(lngLat);
    return [ox + (x - x0) * scale, oy + (y - y0) * scale];
  };
  return { project, x0, y0, scale, ox, oy };
}

// Fills water shapes (from data/basemap.json) in --water; the page background is the land.
// Islands are extra rings inside a water shape, so even-odd filling leaves them as land.
function drawWater(canvas, project, basemap, width, height) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--water').trim();
  // One fill per water body, so two overlapping bodies don't cancel each other out.
  for (const rings of basemap.water) {
    const path = new Path2D();
    for (const ring of rings) {
      ring.forEach((pt, i) => {
        const [x, y] = project(pt);
        if (i === 0) path.moveTo(x, y); else path.lineTo(x, y);
      });
      path.closePath();
    }
    ctx.fill(path, 'evenodd');
  }
}

// Fills a container with map tiles lined up with the same projection.
// Tiles are plain <img> elements, so the browser caches them.
function drawTiles(container, { x0, y0, scale, ox, oy }, width, height, template, maxZoom = 16) {
  // Tiles are 256px images; on high-density screens use one zoom level more so they stay sharp.
  const dpr = window.devicePixelRatio || 1;
  const z = Math.max(0, Math.min(maxZoom, Math.ceil(Math.log2((scale * dpr) / 256))));
  const n = 2 ** z;
  const size = scale / n; // on-screen size of one tile
  const toTile = (sx, sy) => [
    (x0 + (sx - ox) / scale + 0.5) * n,
    (y0 + (sy - oy) / scale + 0.5) * n,
  ];
  const [tx0, ty0] = toTile(0, 0).map(Math.floor);
  const [tx1, ty1] = toTile(width, height).map(Math.floor);

  const imgs = [];
  for (let ty = Math.max(0, ty0); ty <= Math.min(n - 1, ty1); ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const img = new Image();
      img.alt = '';
      img.src = template
        .replace('{z}', z)
        .replace('{x}', ((tx % n) + n) % n)
        .replace('{y}', ty);
      // +0.5px overlap hides hairline seams between tiles
      Object.assign(img.style, {
        left: `${ox + (tx / n - 0.5 - x0) * scale}px`,
        top: `${oy + (ty / n - 0.5 - y0) * scale}px`,
        width: `${size + 0.5}px`,
        height: `${size + 0.5}px`,
      });
      imgs.push(img);
    }
  }
  container.replaceChildren(...imgs);
}
