import { CONFIG } from './config.js';
import { loadLive } from './load.js';
import { createRenderer } from './render.js';

const status = document.getElementById('status');
const yearLabel = document.getElementById('year');
if (CONFIG.basemap) document.getElementById('credit').innerHTML = CONFIG.basemap.attribution;
document.getElementById('key').textContent =
  `each dot = ${CONFIG.dots.vehiclesPerDot.toLocaleString()} vehicles a day · dots move both ways`;

// URL switches: ?lines=1 / ?stations=1 to show, =0 to hide.
const params = new URLSearchParams(location.search);
for (const [param, key] of [['lines', 'roadLines'], ['stations', 'stations']]) {
  if (params.has(param)) CONFIG[key] = params.get(param) !== '0';
}

async function loadCurrent() {
  try {
    const data = await loadLive(CONFIG, AbortSignal.timeout(CONFIG.liveTimeoutMs));
    return { data, from: 'live from MassDOT' };
  } catch (err) {
    console.warn('Live load failed, using saved copy:', err);
    const res = await fetch(CONFIG.fallbackUrl);
    if (!res.ok) throw new Error(`Live load failed (${err.message}) and no saved copy found`);
    const data = await res.json();
    return { data, from: `saved copy from ${data.meta.generated.slice(0, 10)}` };
  }
}

async function loadOptional(url) {
  try {
    const res = await fetch(url);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

// One tall invisible section per year; whichever crosses the middle of the screen is shown.
function buildScroller(years, onChange) {
  const steps = document.getElementById('steps');
  const rail = document.getElementById('rail');
  const buttons = new Map();

  for (const y of years) {
    const step = document.createElement('section');
    step.className = 'step';
    step.dataset.year = y;
    steps.append(step);

    const button = document.createElement('button');
    button.textContent = y;
    button.addEventListener('click', () => step.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    rail.append(button);
    buttons.set(y, button);
  }

  let active = null;
  const select = (y) => {
    if (y === active) return;
    active = y;
    for (const [year, b] of buttons) b.setAttribute('aria-current', String(year === y));
    buttons.get(y).scrollIntoView({ block: 'nearest' });
    onChange(y);
  };

  const observer = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) select(Number(e.target.dataset.year));
  }, { rootMargin: '-50% 0px -50% 0px' });
  for (const s of steps.children) observer.observe(s);

  // ?year=2015 opens on that year.
  const wanted = Number(new URLSearchParams(location.search).get('year'));
  if (years.includes(wanted)) {
    steps.querySelector(`[data-year="${wanted}"]`).scrollIntoView({ block: 'center' });
    select(wanted);
  } else {
    select(years[0]);
  }
}

try {
  const [{ data, from }, history, preBigDig] = await Promise.all([
    loadCurrent(),
    loadOptional(CONFIG.historyUrl),
    loadOptional(CONFIG.preBigDigUrl),
  ]);
  // Later sources win for any year two of them have: hand-made < history < live.
  data.years = { ...preBigDig?.years, ...history?.years, ...data.years };
  // Hand-made roads (like the elevated Central Artery) are added next to today's roads.
  if (preBigDig) data.roads = { ...preBigDig.roads, ...data.roads };
  window.trafficData = data; // handy for poking at in the console

  const renderer = createRenderer({
    roadsCanvas: document.getElementById('roads'),
    dotsCanvas: document.getElementById('dots'),
    tip: document.getElementById('tip'),
    data,
    config: CONFIG,
  });
  const { years, stats } = renderer;

  const roadCount = Object.keys(data.roads).length;
  const range = years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : years[0];
  const extras = [history && 'saved history', preBigDig && 'pre-2004 figures'].filter(Boolean);
  const summary = `${range} · ${roadCount} roads · ${from}${extras.length ? ` + ${extras.join(' + ')}` : ''}`;
  status.textContent = years.length > 1 ? `${summary} · scroll to change year` : summary;

  const note = document.getElementById('note');
  const show = (y) => {
    renderer.setYear(y);
    yearLabel.textContent = y;
    const { note: text, source } = data.years[y];
    note.hidden = !text;
    if (text) {
      note.replaceChildren(text + ' ');
      if (source?.startsWith('http')) {
        const a = document.createElement('a');
        a.href = source;
        a.textContent = 'source';
        a.target = '_blank';
        a.rel = 'noopener';
        note.append(a);
      }
    }
  };
  if (years.length > 1) buildScroller(years, show);
  else show(years[0]);

  // Add ?debug to the URL to see dot count and drawing speed.
  if (new URLSearchParams(location.search).has('debug')) {
    setInterval(() => {
      status.textContent = `${summary} · ${stats.dots.toLocaleString()} dots · ${stats.drawMs.toFixed(1)} ms/frame · ${stats.fps} fps`;
    }, 1000);
  }
} catch (err) {
  status.textContent = `Couldn't load traffic data: ${err.message}`;
  console.error(err);
}
