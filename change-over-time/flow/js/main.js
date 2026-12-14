import { CONFIG } from './config.js';
import { loadLive } from './load.js';
import { createRenderer } from './render.js';
import { createClock, bostonTime, bostonZone } from './clock.js';
import { createHourly } from './hourly.js';
import { createDebtMeter } from './debt.js';
import { createHeadlines } from './headlines.js';
import { text, unwritten } from './text.js';
import { createKey } from './key.js';
import { startDaylight } from './daylight.js';
import { createChronology } from './chronology.js';
import { createIntro } from './intro.js';

// Every word on the page comes from copy.js (via text()). #status only appears if loading
// fails, or with ?debug.
document.title = text('page.title');
document.getElementById('headlines').setAttribute('aria-label', text('headlines.label'));

// The header: the page's title top left (copy.js page.heading; '' for none) and the ? top right
// (added with the intro, below). Everything anchored to the top sits below it, via --top
// (style.css).
const masthead = document.getElementById('masthead');
const heading = masthead.querySelector('.title');
heading.textContent = text('page.heading');
heading.hidden = !heading.textContent;

const todo = unwritten();
if (todo.length) console.info(`copy.js: ${todo.length} slots not written yet:\n  ${todo.join('\n  ')}`);

const status = document.getElementById('status');
const say = (text) => { status.textContent = text; status.hidden = false; };

// URL switches: ?lines=1 / ?stations=1 / ?hourly=1 / ?headlines=1 to show, =0 to hide.
const params = new URLSearchParams(location.search);
for (const [param, key] of [['lines', 'roadLines'], ['stations', 'stations']]) {
  if (params.has(param)) CONFIG[key] = params.get(param) !== '0';
}
if (params.has('hourly')) CONFIG.traffic.hourly = params.get('hourly') !== '0';
if (params.has('headlines')) CONFIG.headlines.enabled = params.get('headlines') !== '0';

// Boston time, shared by the colors and the traffic. ?time, ?date and ?timelapse set it.
const clock = createClock(params);

// The time in Boston, bottom left: the page's clock, so it agrees with the traffic and light
// mode (and moves with ?time and ?timelapse, and stops while the chronology is open).
// The place (copy.js clock.place) small above, then "9:50:12" big and "PM EST" small on one line.
if (CONFIG.clock?.enabled) {
  const root = document.getElementById('now');
  root.innerHTML = '<div class="place"></div><time class="time"><span class="hms"></span><span class="suffix"></span></time>';
  root.querySelector('.place').textContent = text('clock.place');
  const [time, hms, suffix] = ['.time', '.hms', '.suffix'].map((s) => root.querySelector(s));
  let last = '';
  const tick = () => {
    const now = clock.now();
    const shown = bostonTime(now, { seconds: true }); // "9:50:12 pm"
    if (shown === last) return;
    last = shown;
    const [hms12, ampm] = shown.split(' ');
    hms.textContent = hms12;
    suffix.textContent = `${ampm} ${bostonZone(now)}`;
    time.dateTime = now.toISOString();
  };
  tick();
  setInterval(tick, 200); // often enough that seconds never skip
  root.hidden = false;
}

// Light by day, dark by night, with a fade to black at sunrise and sunset (js/daylight.js).
// Starts before anything else so the intro and the loading page are already in the right
// colors. The map and key join `redraw` once they exist.
const redraw = [];
const recolor = () => { for (const f of redraw) f(); };
const daylight = CONFIG.daylight?.enabled ? startDaylight(CONFIG.daylight, params, clock, recolor) : null;

// The intro, over the map every time the page loads. It doesn't wait for the map: the map
// loads behind it.
// The ? button, top right, opens it again.
if (CONFIG.intro?.enabled) createIntro(document.getElementById('intro'), clock, params, document.getElementById('help'));

// The header shows if it has a title or a ? in it.
masthead.hidden = heading.hidden && document.getElementById('help').hidden;

// --top (the header's height) and --crawl-h (the crawl's) place everything under them, the map
// included (style.css). Kept up to date as they change size: the web font loading, the crawl
// appearing once its headlines load, the window resizing.
{
  const crawlEl = document.getElementById('headlines');
  const root = document.documentElement.style;
  new ResizeObserver(() => {
    root.setProperty('--top', `${masthead.offsetHeight}px`); // 0 while hidden
    root.setProperty('--crawl-h', `${crawlEl.offsetHeight}px`);
  }).observe(masthead);
  new ResizeObserver(() => root.setProperty('--crawl-h', `${crawlEl.offsetHeight}px`)).observe(crawlEl);
}

// The map, once it's loaded (below).
let renderer = null;

// While the chronology is open everything else stops: the crawl, the clock (and with it the
// debt meter and light mode) and the map, which also dims. What's behind it is made inert, so
// keyboard focus can't wander into it. A map that finishes loading meanwhile starts frozen.
let frozen = false;
let crawl = null;
const BEHIND = ['stage', 'debt', 'key', 'headlines', 'help'].map((id) => document.getElementById(id));
function freeze(on) {
  frozen = on;
  document.body.classList.toggle('chronology-open', on);
  for (const el of BEHIND) el.inert = on;
  if (on) { crawl?.stop(); clock.freeze(); } else { crawl?.start(); clock.resume(); }
  renderer?.setFrozen(on);
}

// Globe headlines across the top. Independent of the map, so they start right away.
// They crawl at the same speed as the traffic dots. Clicking one opens the chronology:
// the crawl stops and the map, debt meter and clock freeze and dim until it closes.
if (CONFIG.headlines?.enabled) {
  fetch(CONFIG.headlines.url)
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
    .then(({ headlines }) => {
      const chronology = CONFIG.chronology?.enabled
        ? createChronology(document.getElementById('chronology'), headlines, CONFIG.chronology, {
          onClose: () => freeze(false),
        })
        : null;
      crawl = createHeadlines(document.getElementById('headlines'), headlines, {
        ...CONFIG.headlines,
        pxPerSec: CONFIG.dots.speedPxPerSec,
        onPick: chronology ? (h, el) => { freeze(true); chronology.open(h, el); } : null,
      });
    })
    .catch((err) => console.warn('Headlines failed to load:', err));
}

// The saved copy first, so the map appears without waiting on MassDOT's server (which can
// take seconds, or time out). MassDOT itself is checked once the map is up (checkLive below).
// Only if there's no saved copy does the page wait for the live data.
async function loadCurrent() {
  try {
    const res = await fetch(CONFIG.savedUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return { data, from: `saved copy from ${data.meta.generated.slice(0, 10)}`, saved: true };
  } catch (err) {
    console.warn('No saved copy, loading live from MassDOT:', err);
    const data = await loadLive(CONFIG, AbortSignal.timeout(CONFIG.liveTimeoutMs));
    return { data, from: 'live from MassDOT', saved: false };
  }
}

// Does MassDOT have a newer year than the saved copy? Once a year it will, until the copy is
// refreshed. If so, the map eases to the new year's numbers.
async function checkLive(data, renderer, onNewer) {
  const newest = Math.max(...Object.keys(data.years).map(Number));
  try {
    const live = await loadLive(CONFIG, AbortSignal.timeout(CONFIG.liveTimeoutMs));
    const liveYear = Math.max(...Object.keys(live.years).map(Number));
    if (liveYear <= newest) return;
    console.info(`MassDOT has ${liveYear} data; the saved copy has ${newest}. Refresh it with node scripts/snapshot.mjs`);
    renderer.addYear(liveYear, live.years[liveYear]);
    renderer.setYear(liveYear);
    onNewer(liveYear);
  } catch (err) {
    console.info('Couldn\'t check MassDOT for newer data:', err.message);
  }
}

// How traffic spreads over the day; without it, every road shows its daily average all day.
async function loadHourly() {
  if (!CONFIG.traffic.hourly) return null;
  try {
    const res = await fetch(CONFIG.traffic.url);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

// Background water shapes; the page still works without them.
async function loadBasemap() {
  if (!CONFIG.basemap?.url) return null;
  try {
    const res = await fetch(CONFIG.basemap.url);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

try {
  const [{ data, from: source, saved }, basemap, hourlyData] = await Promise.all([loadCurrent(), loadBasemap(), loadHourly()]);
  let from = source;
  const hourly = hourlyData ? createHourly(hourlyData) : null;
  window.trafficData = data; // handy for poking at in the console

  // What's left to pay on the Big Dig's toll-road bonds; each toll on the map pays it down.
  // It splits each day's payment across the day's tolls, so it asks the renderer how many
  // tolls the map shows at a given traffic level (renderer is made just below).
  const debtEl = document.getElementById('debt');
  const meter = CONFIG.debt?.enabled && CONFIG.tolls?.enabled
    ? createDebtMeter(debtEl, CONFIG.debt, clock, {
      rate: (levels) => renderer.tollRate(levels),
      levelsAt: (date) => (hourly ? hourly.at(date) : null),
      lapseSec: clock.lapseSec,
    })
    : null;
  debtEl.hidden = !meter;

  renderer = createRenderer({
    waterCanvas: document.getElementById('water'),
    basemap,
    roadsCanvas: document.getElementById('roads'),
    dotsCanvas: document.getElementById('dots'),
    tip: document.getElementById('tip'),
    data,
    config: CONFIG,
    hourly,
    clock,
    onToll: meter ? () => meter.pay() : null,
  });
  renderer.setFrozen(frozen);

  // The key, top left: real samples of the map's marks.
  const key = CONFIG.key ? createKey(document.getElementById('key'), CONFIG, renderer) : null;

  // Redrawn when light mode switches.
  redraw.push(renderer.recolor);
  if (key) redraw.push(key.redraw);

  // The page shows one year: the newest in data.years (or a newer one from MassDOT). The
  // renderer handles any number: renderer.addYear(year, yearData) adds one, and
  // renderer.setYear(year) eases the roads to it.
  const { years, stats } = renderer;
  let year = years[years.length - 1];
  renderer.setYear(year);
  if (saved) {
    checkLive(data, renderer, (newer) => { year = newer; from = 'live from MassDOT'; });
  }

  // Add ?debug to the URL to see the year, data source, dot count and drawing speed.
  if (params.has('debug')) {
    const summary = () => `${year} · ${Object.keys(data.roads).length} roads · ${from}`;
    setInterval(() => {
      const level = stats.levels?.['1'];
      const traffic = level
        ? ` · ${hourly.dayType(clock.now())} interstate traffic ×${level.peak.toFixed(2)} commute way, ×${level.counter.toFixed(2)} other way`
        : '';
      const toll = meter ? ` · each toll pays $${meter.perToll().toFixed(2)} (${renderer.tollRate(stats.levels).toFixed(1)} tolls/s)` : '';
      say(`${summary()}${daylight ? ` · ${daylight.describe()}` : ''}${traffic}${toll} · ${stats.dots.toLocaleString()} dots · ${stats.drawMs.toFixed(1)} ms/frame · ${stats.fps} fps`);
    }, 1000);
  }
} catch (err) {
  say(text('status.loadFailed', { error: err.message }));
  console.error(err);
}
