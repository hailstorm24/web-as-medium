// The key, top left: a real sample of each mark on the map beside the author's words for it.
//
// - Which entries show, and in what order: CONFIG.key.entries (js/config.js). Entries for
//   things that are turned off (e.g. stations without ?stations=1) never show.
// - The words: copy.js, under key.
// - The samples use the map's own colors (CSS variables) and drawing code, at the map's real
//   size and scale, so they always match it, by day and by night. They hold still, except the
//   toll ring, which flashes once when the page loads and when its row is hovered (not with
//   reduced motion), since a ring is an event rather than a thing.
// - It's always open.
//
// Returns { redraw() }: call it after the colors change.

import { text } from './text.js';
import { drawTollMark, drawTollRing, RING_MS } from './render.js';

// Each sample canvas is this big; rows are shorter (ROW_H) and samples spill over them, so a
// ring can grow to its full size on the map without being clipped.
const W = 56;
const H = 56;
const ROW_H = 20;

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

// Same random positions on every redraw (so samples don't jitter when colors change).
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// What each entry needs switched on to make sense.
const AVAILABLE = {
  station: (c) => c.stations,
  road: (c) => c.roadLines,
  toll: (c) => c.tolls?.enabled,
  debt: (c) => c.debt?.enabled && c.tolls?.enabled,
};

// How wide each drawing is, in px (ring flashes and the like excepted), so the samples can
// share one center line and the labels can start after the widest.
const WIDTH = {
  dot: (config) => config.dots.sizePx,
  density: () => W,
  road: () => W - 4,
  station: () => 5.2,
  toll: () => 9.5, // radius 4, plus the 1.5px stroke
  debt: () => 6,
  water: () => 24,
};

// The drawings. (ctx, colors, entry, renderer, state) with the origin at the canvas center.
const SAMPLES = {
  // One dot, at its size on the map.
  dot(ctx, colors, entry, { config }) {
    const s = config.dots.sizePx * colors.dotScale;
    ctx.fillStyle = colors.dot;
    ctx.fillRect(-s / 2, -s / 2, s, s);
  },

  // A stretch of road at entry.volume vehicles a day: as many dots as the map would put on
  // this length of it (the daily average; the map thins or thickens it by the hour).
  density(ctx, colors, entry, { config, renderer }) {
    const { vehiclesPerDot, bandHalfWidthPx = 3, centerGapPx = 0 } = config.dots;
    const sizePx = config.dots.sizePx * colors.dotScale;
    const km = W / renderer.pxPerKm;
    const eachWay = Math.round(((entry.volume / 2) / vehiclesPerDot) * km);
    const inner = centerGapPx / 2 + sizePx / 2;
    const span = Math.max(0, bandHalfWidthPx - inner);
    const rand = seeded(entry.volume);
    ctx.fillStyle = colors.dot;
    for (const side of [1, -1]) {
      for (let k = 0; k < eachWay; k++) {
        const x = (rand() - 0.5) * W;
        const y = side * (inner + rand() * span);
        ctx.fillRect(x - sizePx / 2, y - sizePx / 2, sizePx, sizePx);
      }
    }
  },

  // A road line, at the width of a busy road on the map.
  road(ctx, colors) {
    ctx.strokeStyle = colors.road;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-W / 2 + 4, 0);
    ctx.lineTo(W / 2 - 4, 0);
    ctx.stroke();
  },

  // A count station with a number.
  station(ctx, colors) {
    ctx.fillStyle = colors.station;
    ctx.beginPath();
    ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
    ctx.fill();
  },

  // A toll point, and its ring while one is flashing.
  toll(ctx, colors, entry, renderer, state) {
    drawTollMark(ctx, 0, 0, colors.toll);
    if (state.ringAge != null) drawTollRing(ctx, 0, 0, state.ringAge, colors.toll);
  },

  // The debt meter's column, in miniature.
  debt(ctx, colors) {
    const w = 6;
    const h = 16;
    ctx.strokeStyle = colors.muted;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, 3);
    ctx.stroke();
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = colors.toll;
    ctx.beginPath();
    ctx.roundRect(-w / 2 + 1, 0, w - 2, h / 2 - 1, 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  },

  // Water: a patch of it on land.
  water(ctx, colors) {
    ctx.fillStyle = colors.water;
    ctx.beginPath();
    ctx.roundRect(-12, -6, 24, 12, 4);
    ctx.fill();
  },
};

// The words for each entry, with the live numbers they can use.
function words(entry, config) {
  const values = {
    dot: { vehicles: config.dots.vehiclesPerDot.toLocaleString() },
    density: { volume: entry.volume?.toLocaleString() },
  }[entry.id] ?? {};
  return text(['key', 'entries', entry.id], values);
}

export function createKey(root, config, renderer) {
  for (const e of config.key.entries) {
    if (!SAMPLES[e.id]) console.warn(`key.entries: no sample called '${e.id}' (js/key.js has ${Object.keys(SAMPLES).join(', ')})`);
  }
  const entries = config.key.entries.filter(
    (e) => e.show && SAMPLES[e.id] && (AVAILABLE[e.id]?.(config) ?? true),
  );
  if (!config.key.enabled || !entries.length) {
    root.hidden = true;
    return { redraw() {} };
  }

  root.setAttribute('aria-label', text('key.label'));
  root.replaceChildren();

  const title = text('key.title');
  const panel = document.createElement('div');
  panel.className = 'panel';
  panel.id = 'key-panel';
  if (title) {
    const h = document.createElement('h2');
    h.textContent = title;
    panel.append(h);
  }
  const list = document.createElement('ul');
  panel.append(list);

  // The samples share one vertical center line, in a column as wide as the widest; the labels
  // line up after it.
  const marksW = Math.ceil(Math.max(...entries.map((e) => WIDTH[e.id](config))));
  root.style.setProperty('--marks-w', `${marksW}px`);

  const rows = entries.map((entry) => {
    const li = document.createElement('li');
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    // The drawing is at the canvas's center; that goes on the column's center line.
    canvas.style.left = `${marksW / 2 - W / 2}px`;
    const label = document.createElement('span');
    label.textContent = words(entry, config);
    li.append(canvas, label);
    list.append(li);
    return { entry, li, canvas, state: {} };
  });

  root.append(panel);

  function colorsNow() {
    const style = getComputedStyle(document.documentElement);
    const get = (name) => style.getPropertyValue(`--${name}`).trim();
    return {
      dot: get('dot'), road: get('road'), station: get('station'), toll: get('toll'), muted: get('muted'), water: get('water'),
      dotScale: parseFloat(get('dot-scale')) || 1,
    };
  }

  function drawRow(row, colors = colorsNow()) {
    const dpr = window.devicePixelRatio || 1;
    const { canvas } = row;
    if (canvas.width !== W * dpr) {
      canvas.width = W * dpr;
      canvas.height = H * dpr;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.translate(W / 2, H / 2);
    SAMPLES[row.entry.id](ctx, colors, row.entry, { config, renderer }, row.state);
  }

  function draw() {
    const colors = colorsNow();
    for (const row of rows) drawRow(row, colors);
  }

  // One ring, once.
  function flash(row) {
    if (reduceMotion.matches || row.state.ringAge != null) return;
    const born = performance.now();
    const tick = (now) => {
      const age = Math.max(0, (now - born) / RING_MS); // a frame can start before born
      row.state.ringAge = age < 1 ? age : null;
      drawRow(row);
      if (row.state.ringAge != null) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  for (const row of rows) {
    if (row.entry.id === 'toll') row.li.addEventListener('mouseenter', () => flash(row));
  }

  // The map's scale changes with its size. The renderer re-lays out first: its observer on the
  // same canvas was made first, so it's called first.
  new ResizeObserver(draw).observe(document.getElementById('roads'));

  root.hidden = false;
  root.style.setProperty('--row-h', `${ROW_H}px`);
  root.style.setProperty('--sample-w', `${W}px`);
  root.style.setProperty('--sample-h', `${H}px`);
  draw();
  for (const row of rows) if (row.entry.id === 'toll') flash(row);
  return { redraw: draw };
}
