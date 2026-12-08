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
//
// Time of day (js/hourly.js) works the same way: each direction's traffic is multiplied by
// how busy that hour is for its road class, so runs are seeded for their busiest hour and
// dots thin out at night. Which curve a dot follows depends on where it's heading: toward
// downtown Boston it follows the morning-commute direction's curve, away from it the other
// one, and across (e.g. Route 128) a blend of the two.
//
// Tolls (config.tolls): each toll point is snapped onto its road's line. When a drawn dot
// passes one, a ring flashes there and fades at once, and onToll(gantry) is called (the
// debt meter in js/debt.js listens).
import { buildRuns, pointAtMile, runVolumes, volumeAt, yearsOf } from './model.js';
import { text, escapeHtml } from './text.js';

const TRANSITION_MS = 900;
const WIDTH_BUCKETS = 12;
export const RING_MS = 600; // how long a toll ring takes to fade
const RING_GAP_MS = 90;    // at most one new ring per toll point this often (busy roads)

export function createRenderer({ waterCanvas, roadsCanvas, dotsCanvas, tip, data, basemap, config, hourly, clock, onToll }) {
  const years = yearsOf(data);
  const runs = buildRuns(data);
  for (const run of runs) {
    run.byYear = new Map(years.map((y) => [y, runVolumes(data, run, y)]));
    run.max = 0;
    for (const v of run.byYear.values()) for (const x of v) if (x > run.max) run.max = x;
    run.meters = runMeters(run.points);
    run.cls = String(data.roads[run.roadId].class);
    // Seed enough dots for the busiest edge in the busiest hour.
    run.capacity = run.max * (hourly ? hourly.peak(run.cls) : 1);
  }
  let maxVolume = 1;
  for (const run of runs) for (const v of run.byYear.values()) for (const x of v) if (x > maxVolume) maxVolume = x;

  let year = years[years.length - 1];
  for (const run of runs) run.cur = Float32Array.from(run.byYear.get(year));
  let transition = null; // { start, from: [Float32Array per run] }

  let scene = null;
  let lastView = null;
  let pxPerKm = 0; // map scale, for the key's samples (js/key.js)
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
    lastView = view;
    // Mercator: the whole world's width is view.scale px; at the map's middle latitude that's
    // 40,075 km x cos(latitude).
    const midLat = (config.bbox[1] + config.bbox[3]) / 2;
    pxPerKm = view.scale / (40075.017 * Math.cos((midLat * Math.PI) / 180));
    const center = view.project(config.traffic.center);
    for (const run of runs) prepareRun(run, view.project, config.dots, center);
    placeGantries(view.project);
    scene = {
      width,
      height,
      stations: Object.entries(data.stations).map(([id, s]) => ({ id, ...s, xy: view.project(s.lngLat) })),
    };
    drawStatic();
  }

  // Snaps each toll point onto the nearest edge of its road and records how far along the
  // run it sits (run.tolls[].s, in px like run.cum), so drawDots can tell when a dot passes.
  let gantries = [];
  let rings = [];
  function placeGantries(project) {
    gantries = [];
    rings = [];
    for (const run of runs) run.tolls = null;
    const tolls = config.tolls;
    if (!tolls?.enabled) return;
    for (const g of tolls.gantries) {
      const lngLat = g.lngLat ?? pointAtMile(data, g.road, g.mile);
      if (!lngLat) { console.warn(`Toll point ${g.name}: no such place on ${g.road}`); continue; }
      const [px, py] = project(lngLat);
      let best = null;
      for (const run of runs) {
        if (run.roadId !== g.road) continue;
        for (let i = 0; i < run.xy.length - 1; i++) {
          const [ax, ay] = run.xy[i];
          const dx = run.xy[i + 1][0] - ax;
          const dy = run.xy[i + 1][1] - ay;
          const len2 = dx * dx + dy * dy;
          const k = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
          const x = ax + k * dx;
          const y = ay + k * dy;
          const d = Math.hypot(px - x, py - y);
          if (!best || d < best.d) best = { d, run, x, y, s: run.cum[i] + k * (run.cum[i + 1] - run.cum[i]) };
        }
      }
      if (!best || best.d > tolls.snapPx) { console.warn(`Toll point ${g.name} isn't on ${g.road}`); continue; }
      const gantry = { ...g, x: best.x, y: best.y, s: best.s, lastRing: -Infinity };
      (best.run.tolls ??= []).push(gantry);
      gantries.push(gantry);
    }
  }

  // How many drawn dots pass toll points per second at these traffic levels (js/hourly.js
  // output, or null for daily averages). Same rule as drawDots: each way of a run carries
  // run.dots.length / 2 dots over run.length px, a dot is drawn where u * capacity < traffic
  // * factor, and dots move at speedPxPerSec on average. The debt meter uses this to split a
  // day's payment across the day's tolls.
  function tollRate(levels) {
    let rate = 0;
    const speed = config.dots.speedPxPerSec;
    for (const run of runs) {
      if (!run.tolls || run.capacity <= 0 || run.length <= 0) continue;
      const level = levels?.[run.cls];
      const peak = level ? level.peak : 1;
      const counter = level ? level.counter : 1;
      const perPx = run.dots.length / 2 / run.length;
      for (const g of run.tolls) {
        const i = edgeAt(run.cum, g.s);
        for (const toward of [run.toward[i], 1 - run.toward[i]]) {
          const factor = counter + (peak - counter) * toward;
          rate += perPx * speed * Math.min(1, (run.cur[i] * factor) / run.capacity);
        }
      }
    }
    return rate;
  }

  function paid(gantry) {
    const now = performance.now();
    if (now - gantry.lastRing >= RING_GAP_MS) {
      gantry.lastRing = now;
      rings.push({ x: gantry.x, y: gantry.y, born: now });
    }
    onToll?.(gantry);
  }

  // Each toll point is a faint mark; a ring flashes out of it when a dot pays and fades at once.
  function drawTolls(ctx, color) {
    const now = performance.now();
    rings = rings.filter((r) => now - r.born < RING_MS);
    for (const g of gantries) drawTollMark(ctx, g.x, g.y, color);
    for (const r of rings) drawTollRing(ctx, r.x, r.y, (now - r.born) / RING_MS, color);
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

  function drawDots(timeMs, levels) {
    const ctx = dotsCanvas.getContext('2d');
    const { speedPxPerSec, sizePx } = config.dots;
    const travelled = (timeMs / 1000) * speedPxPerSec;
    const style = css();
    // --dot-scale: dark dots on light land look smaller than light on dark, so day mode
    // draws them a little bigger (style.css).
    const size = sizePx * (parseFloat(style.getPropertyValue('--dot-scale')) || 1);
    const half = size / 2;
    ctx.clearRect(0, 0, scene.width, scene.height);
    const dotColor = style.getPropertyValue('--dot').trim();
    ctx.fillStyle = dotColor;

    for (const run of runs) {
      if (run.length <= 0 || run.max <= 0) continue;
      const level = levels?.[run.cls];
      const peak = level ? level.peak : 1;
      const counter = level ? level.counter : 1;
      for (const dot of run.dots) {
        let s = (dot.start + travelled * dot.speed) % run.length;
        if (dot.side < 0) s = run.length - s; // opposite direction travels backwards along the line
        // Did it pass a toll point since the last frame? (Not across the run's wrap-around.)
        let toll = null;
        if (run.tolls) {
          const prev = dot.prevS;
          dot.prevS = s;
          if (prev !== undefined && Math.abs(s - prev) < run.length / 2) {
            for (const g of run.tolls) if ((prev < g.s) !== (s < g.s)) toll = g;
          }
        }
        const i = edgeAt(run.cum, s);
        // How much of this dot's heading is toward downtown (0-1), and so which curve it follows.
        const toward = dot.side > 0 ? run.toward[i] : 1 - run.toward[i];
        const factor = counter + (peak - counter) * toward;
        if (dot.u * run.capacity >= run.cur[i] * factor) continue;
        if (toll) paid(toll); // only dots that are drawn pay
        const [ax, ay] = run.xy[i];
        const t = (s - run.cum[i]) / (run.cum[i + 1] - run.cum[i] || 1);
        const [nx, ny] = run.normals[i];
        const off = dot.lane * dot.side;
        const x = ax + t * (run.xy[i + 1][0] - ax) + nx * off;
        const y = ay + t * (run.xy[i + 1][1] - ay) + ny * off;
        ctx.fillRect(x - half, y - half, size, size);
      }
    }
    if (gantries.length) drawTolls(ctx, style.getPropertyValue('--toll').trim());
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
      ? `${escapeHtml(text('tip.volume', { volume: Math.round(onRoad).toLocaleString() }))} <span>(${year})</span>`
      : `<span>${escapeHtml(text('tip.noVolume', { year }))}</span>`;
    const name = escapeHtml(s.name || text('tip.unnamed'));
    const station = escapeHtml(text('tip.station', { id: s.id }));
    tip.innerHTML = `<strong>${name}</strong><br>${escapeHtml(s.town ?? '')} · ${station}<br>${volume}`;
    // Below-right of the cursor, flipped to the other side where it would run off screen.
    tip.hidden = false;
    const { width, height } = tip.getBoundingClientRect();
    const x = event.clientX + 12 + width > window.innerWidth ? mx - 12 - width : mx + 12;
    const y = event.clientY + 12 + height > window.innerHeight ? my - 12 - height : my + 12;
    tip.style.left = `${Math.max(0, x)}px`;
    tip.style.top = `${Math.max(0, y)}px`;
  }

  // A year that arrives after the page has started (main.js checks MassDOT in the background).
  // The new year may be busier than any the dots were seeded for, so they're reseeded.
  function addYear(next, yearData) {
    if (data.years[next]) return;
    data.years[next] = yearData;
    years.push(next);
    years.sort((a, b) => a - b);
    for (const run of runs) {
      const volumes = runVolumes(data, run, next);
      run.byYear.set(next, volumes);
      for (const x of volumes) {
        if (x > run.max) run.max = x;
        if (x > maxVolume) maxVolume = x;
      }
      run.capacity = run.max * (hourly ? hourly.peak(run.cls) : 1);
    }
    layout();
  }

  function setYear(next) {
    if (next === year || !data.years[next]) return;
    transition = { start: performance.now(), from: runs.map((r) => Float32Array.from(r.cur)) };
    year = next;
  }

  // Redraws the parts that don't redraw every frame, after the CSS colors change (js/sky.js).
  function recolor() {
    if (!scene) return;
    if (basemap && lastView && config.basemap?.type !== 'tiles') {
      drawWater(waterCanvas, lastView.project, basemap, scene.width, scene.height);
    }
    drawStatic();
  }

  layout();
  window.addEventListener('resize', layout);
  roadsCanvas.parentElement.addEventListener('mousemove', showTip);
  roadsCanvas.parentElement.addEventListener('mouseleave', () => { tip.hidden = true; });

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const stats = { dots: 0, drawMs: 0, fps: 0, levels: null };
  let frames = 0;
  let windowStart = performance.now();
  // While frozen (the chronology view) the last frame stays on screen: no movement, no tolls.
  // Dots pick up where they stopped.
  let frozen = false;
  let frozenFor = 0;
  let frozeAt = 0;
  function setFrozen(next) {
    if (next === frozen) return;
    frozen = next;
    if (frozen) frozeAt = performance.now();
    else frozenFor += performance.now() - frozeAt;
  }

  function frame(t) {
    if (frozen) { requestAnimationFrame(frame); return; }
    t -= frozenFor;
    const t0 = performance.now();
    if (transition && reduceMotion.matches) transition.start = -Infinity; // jump straight to the new year
    step(t0);
    stats.levels = hourly && clock ? hourly.at(clock.now()) : null;
    drawDots(reduceMotion.matches ? 0 : t, stats.levels);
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

  return {
    years, setYear, addYear, recolor, setFrozen, stats, tollRate,
    get year() { return year; },
    get pxPerKm() { return pxPerKm; },
  };
}

// A toll point's resting mark, and a ring flashing out of it (age 0 -> 1 over RING_MS).
// Exported so the key (js/key.js) draws exactly what the map draws.
export function drawTollMark(ctx, x, y, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  ctx.arc(x, y, 4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

export function drawTollRing(ctx, x, y, age, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = (1 - age) ** 2;
  ctx.beginPath();
  ctx.arc(x, y, 5 + 20 * age, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

// Converts a run from lng/lat to screen pixels and scatters its dots (in place).
// center: downtown on screen; run.toward[i] is how directly edge i, traveled forward,
// points at it: 1 straight toward, 0 straight away, 0.5 across.
function prepareRun(run, project, { vehiclesPerDot, speedJitter = 0, bandHalfWidthPx = 3, centerGapPx = 0, sizePx = 1 }, center) {
  // Closest a dot's center may sit to the centerline so its edge stays centerGapPx/2 away.
  const innerPx = centerGapPx / 2 + sizePx / 2;
  const laneSpanPx = Math.max(0, bandHalfWidthPx - innerPx);
  run.xy = run.points.map(project);
  run.cum = [0];
  run.normals = [];
  run.toward = new Float32Array(run.xy.length - 1);
  for (let i = 1; i < run.xy.length; i++) {
    const dx = run.xy[i][0] - run.xy[i - 1][0];
    const dy = run.xy[i][1] - run.xy[i - 1][1];
    const len = Math.hypot(dx, dy);
    run.cum.push(run.cum[i - 1] + len);
    run.normals.push(len ? [-dy / len, dx / len] : [0, 0]);
    const cx = center[0] - (run.xy[i][0] + run.xy[i - 1][0]) / 2;
    const cy = center[1] - (run.xy[i][1] + run.xy[i - 1][1]) / 2;
    const dist = Math.hypot(cx, cy);
    run.toward[i - 1] = len && dist ? (1 + (dx * cx + dy * cy) / (len * dist)) / 2 : 0.5;
  }
  run.length = run.cum[run.cum.length - 1];
  run.dots = [];
  // Dots needed in each direction at this run's busiest moment.
  const count = poisson(((run.capacity / 2) / vehiclesPerDot) * (run.meters / 1000));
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
