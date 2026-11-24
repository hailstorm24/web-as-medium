import { CONFIG } from './config.js';
import { loadLive } from './load.js';
import { createRenderer } from './render.js';

// The page has no text of its own. #status only appears if loading fails, or with ?debug.
const status = document.getElementById('status');
const say = (text) => { status.textContent = text; status.hidden = false; };
if (CONFIG.basemap?.attribution) document.getElementById('credit').innerHTML = CONFIG.basemap.attribution;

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

// Background water shapes; the page still works without them.
async function loadBasemap() {
  if (CONFIG.basemap?.type !== 'water') return null;
  try {
    const res = await fetch(CONFIG.basemap.url);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

try {
  const [{ data, from }, basemap] = await Promise.all([loadCurrent(), loadBasemap()]);
  window.trafficData = data; // handy for poking at in the console

  const renderer = createRenderer({
    waterCanvas: document.getElementById('water'),
    basemap,
    roadsCanvas: document.getElementById('roads'),
    dotsCanvas: document.getElementById('dots'),
    tip: document.getElementById('tip'),
    data,
    config: CONFIG,
  });

  // The page shows one year: the newest in data.years. The data format and renderer
  // handle any number of years; to add a year picker, merge more years into
  // data.years and call renderer.setYear(year) when the reader picks one.
  const { years, stats } = renderer;
  const year = years[years.length - 1];
  renderer.setYear(year);
  document.title = `greater boston traffic ${year}`;

  // Add ?debug to the URL to see the year, data source, dot count and drawing speed.
  if (params.has('debug')) {
    const summary = `${year} · ${Object.keys(data.roads).length} roads · ${from}`;
    setInterval(() => {
      say(`${summary} · ${stats.dots.toLocaleString()} dots · ${stats.drawMs.toFixed(1)} ms/frame · ${stats.fps} fps`);
    }, 1000);
  }
} catch (err) {
  say(`Couldn't load traffic data: ${err.message}`);
  console.error(err);
}
