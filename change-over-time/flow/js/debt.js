// The debt meter: a thermometer of what's left to pay on the Big Dig bonds that the
// Metropolitan Highway System's tolls are pledged to (config.debt, sourced there).
//
// Tolls pay it down. It starts at the balance for the page's current moment (the reported
// balance at each June 30 up to 2025, then the repayment schedule to zero in 2039). After
// that only tolls move it: each toll on the map takes off its share of today's payment.
// A share is today's payment divided by the tolls the map will show today, counting the
// hour-by-hour traffic, so the meter falls fast at rush hour and barely moves at 3 am, and
// on average a day of tolls pays a day of the schedule. The column pulses with each toll.

import { bostonInstant, bostonParts } from './clock.js';
import { text } from './text.js';

const DAY_MS = 86400000;
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const june30 = (year) => Date.UTC(year, 5, 30, 4); // midnight in Boston (EDT)

// [time, balance] at each June 30: the reported balances, then the last one minus each
// year's scheduled payments.
function knots(debt) {
  const out = Object.entries(debt.history)
    .map(([y, v]) => [june30(Number(y)), v])
    .sort((a, b) => a[0] - b[0]);
  let left = out[out.length - 1][1];
  for (const [y, paid] of Object.entries(debt.schedule).sort((a, b) => a[0] - b[0])) {
    left = Math.max(0, left - paid);
    out.push([june30(Number(y)), left]);
  }
  return out;
}

// tolls: { rate(levels) -> tolls per second on the map, levelsAt(date) -> traffic levels,
//          lapseSec -> length of a page-day in real seconds (0 = a real day) }
export function createDebtMeter(root, debt, clock, tolls) {
  const top = Math.max(...Object.values(debt.history));
  const points = knots(debt);

  // Index of the June-30-to-June-30 stretch containing t (or -1 outside the data).
  const stretch = (t) => {
    for (let i = 1; i < points.length; i++) if (t <= points[i][0]) return t >= points[i - 1][0] ? i : -1;
    return -1;
  };
  const balanceAt = (t) => {
    const i = stretch(t);
    if (i < 0) return t < points[0][0] ? points[0][1] : 0;
    const [t0, v0] = points[i - 1];
    const [t1, v1] = points[i];
    return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
  };
  // Paid per day in the fiscal year containing t. (The balance rose in FY2019, likely a
  // refinancing; tolls can't make it go up, so that year they pay nothing.)
  const paidPerDayAt = (t) => {
    const i = stretch(t);
    if (i < 0) return 0;
    const [t0, v0] = points[i - 1];
    const [t1, v1] = points[i];
    return Math.max(0, ((v0 - v1) / (t1 - t0)) * DAY_MS);
  };

  // Tolls the map shows in one page-day: the toll rate at each hour of this Boston day.
  let dayKey = null;
  let tollsPerDay = 0;
  function tollsToday(date) {
    const p = bostonParts(date);
    const key = `${p.y}-${p.mo}-${p.d}`;
    if (key === dayKey) return tollsPerDay;
    dayKey = key;
    let perRealDay = 0;
    for (let h = 0; h < 24; h++) {
      perRealDay += tolls.rate(tolls.levelsAt(bostonInstant(p.y, p.mo, p.d, h, 30))) * 3600;
    }
    // In a timelapse a page-day goes by in lapseSec real seconds, so fewer tolls fit in it.
    tollsPerDay = perRealDay * (tolls.lapseSec ? tolls.lapseSec / 86400 : 1);
    return tollsPerDay;
  }

  // On screen: the amount, "still unpaid", and the chevron that opens the estimate bars. The
  // fuller meaning is in the label (and the column's tooltip).
  const meaning = text('debt.meaning', { payoffYear: debt.payoffYear });
  root.setAttribute('aria-label', meaning);
  root.innerHTML = `
    <div class="tube">
      <div class="fill"></div>
    </div>
    <div class="readout">
      <div class="amount"><span class="dollars"></span><span class="cents"></span></div>
      <div class="unpaid"><span class="words"></span> <button type="button" class="open" hidden><svg viewBox="0 0 16 16" aria-hidden="true"><polyline points="10.5 2.5 5 8 10.5 13.5"/></svg></button></div>
    </div>`;
  root.querySelector('.tube').title = meaning;
  root.querySelector('.unpaid .words').textContent = text('debt.unpaid');
  const fill = root.querySelector('.fill');
  const dollars = root.querySelector('.dollars');
  const cents = root.querySelector('.cents');

  const estimates = createEstimates(root, debt.estimates ?? [], clock);

  let balance = balanceAt(clock.now().getTime());
  function show() {
    const text = usd.format(balance);
    dollars.textContent = text.slice(0, -3);
    cents.textContent = text.slice(-3);
    fill.style.height = `${(balance / top) * 100}%`;
    estimates?.mark();
  }
  show();

  // Glow decays smoothly; each toll tops it up.
  let glow = 0;
  let last = performance.now();
  function tick(now) {
    glow *= Math.exp(-(now - last) / 220);
    last = now;
    root.style.setProperty('--glow', glow.toFixed(3));
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  return {
    // One toll on the map: take off its share of today's payment.
    pay() {
      const now = clock.now();
      const perDay = tollsToday(now);
      if (perDay > 0) balance = Math.max(0, balance - paidPerDayAt(now.getTime()) / perDay);
      glow = Math.min(1, glow + 0.35);
      show();
    },
    // What one toll pays right now, for ?debug.
    perToll() {
      const now = clock.now();
      const perDay = tollsToday(now);
      return perDay > 0 ? paidPerDayAt(now.getTime()) / perDay : 0;
    },
  };
}

// What the Big Dig was supposed to cost (config.debt.estimates): one hollow bar per official
// estimate, in date order, running leftward from the column, so the newest (2012's final
// budget) sits right next to it. The chevron under the amount opens and closes them (so does
// clicking the column), and hovering a bar names it. The estimate in effect at the page's date is outlined in the
// toll color; later ones are faint. The bars have their own scale (the biggest estimate is
// the column's full height), not the column's.
const short = (v) => `$${(v / 1e9).toFixed(v >= 10e9 ? 1 : 2)}B`;

function createEstimates(root, list, clock) {
  if (!list.length) return null;
  const rows = list
    .map((e) => ({ ...e, t: Date.UTC(e.date[0], e.date[1] - 1, 1) }))
    .sort((a, b) => a.t - b.t);
  const max = Math.max(...rows.map((e) => e.cost));

  const bars = document.createElement('div');
  bars.className = 'estimates';
  bars.hidden = true;
  for (const e of rows) {
    e.el = document.createElement('div');
    e.el.className = 'bar';
    e.el.style.height = `${(e.cost / max) * 100}%`;
    e.el.dataset.tip = text('debt.estimate', { cost: short(e.cost), year: e.date[0] });
    // The year it was issued, under the bar.
    const year = document.createElement('span');
    year.className = 'year';
    year.textContent = e.date[0];
    year.setAttribute('aria-hidden', 'true');
    e.el.append(year);
    bars.appendChild(e.el);
  }
  // #debt is row-reverse: tube, bars, readout puts the bars between them, against the tube.
  root.insertBefore(bars, root.querySelector('.readout'));

  // The chevron after "still unpaid" is the toggle (it points < while closed, > while open:
  // style.css turns it); the column and the
  // bars also toggle on click, as a bigger target.
  const button = root.querySelector('.open');
  const label = () => text(open ? 'debt.close' : 'debt.open');
  button.hidden = false;

  let open = false;
  let current;
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-label', label());

  // Outlines the newest estimate as of the page's date (and fades later ones).
  function mark(force = false) {
    if (!open) return;
    const now = clock.now().getTime();
    const latest = rows.filter((e) => e.t <= now).pop() ?? null;
    if (latest === current && !force) return;
    current = latest;
    for (const e of rows) {
      e.el.classList.toggle('on', e === latest);
      e.el.classList.toggle('later', e.t > now);
    }
  }

  function toggle() {
    open = !open;
    root.classList.toggle('open', open);
    bars.hidden = !open;
    button.setAttribute('aria-expanded', open);
    button.setAttribute('aria-label', label());
    mark(true);
  }
  button.addEventListener('click', toggle);
  root.querySelector('.tube').addEventListener('click', toggle);
  bars.addEventListener('click', toggle);

  return { mark: () => mark() };
}
