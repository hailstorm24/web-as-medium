// Boston Globe Big Dig headlines crawling across the top of the page, picked at random.
// Picks are weighted by tier (config.headlines.weights), so the most influential come up most,
// and none comes back until noRepeatWithin others have shown (the recently shown are left out
// of the draw). Hovering pauses the crawl and picks out the headline under the pointer;
// clicking one calls onPick(headline, element), which opens the chronology (js/chronology.js),
// where the links to the articles are. With reduced motion, headlines swap in place instead
// of moving. On load the crawl is already underway, at a random point.
//
// Returns { stop(), start() }: the chronology stops the crawl while it's open.
// Data: data/headlines.json (built by scripts/headlines.mjs from ../data/big-dig-globe-headlines-all.csv).

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "2006-07-12" -> "Jul 12, 2006"; "2009-05" -> "May 2009"
export function formatDate(d) {
  const [y, m, day] = d.split('-').map(Number);
  if (!m) return String(y);
  return day ? `${MONTHS[m - 1]} ${day}, ${y}` : `${MONTHS[m - 1]} ${y}`;
}

// Weighted random pick from items, skipping the most recently shown.
export function picker(items, weights, noRepeatWithin) {
  const weight = items.map((h) => weights[h.tier ?? 'none'] ?? weights.none ?? 1);
  const recent = []; // indices, oldest first
  const keep = Math.max(0, Math.min(noRepeatWithin, items.length - 1));
  return () => {
    let total = 0;
    for (let i = 0; i < items.length; i++) if (!recent.includes(i)) total += weight[i];
    let r = Math.random() * total;
    let pick = -1;
    for (let i = 0; i < items.length; i++) {
      if (recent.includes(i)) continue;
      pick = i;
      if ((r -= weight[i]) < 0) break;
    }
    recent.push(pick);
    if (recent.length > keep) recent.shift();
    return items[pick];
  };
}

export function createHeadlines(root, items, { pxPerSec = 60, holdMs = 7000, weights = { none: 1 }, noRepeatWithin = 20, onPick = null } = {}) {
  const next = picker(items, weights, noRepeatWithin);
  let stopped = false;

  const make = (h) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'headline';
    el.addEventListener('click', () => onPick?.(h, el));
    const date = document.createElement('time');
    date.dateTime = h.date;
    date.textContent = formatDate(h.date);
    el.append(date, ` ${h.headline}`);
    return el;
  };

  const track = document.createElement('div');
  track.className = 'track';
  root.replaceChildren(track);
  root.hidden = false;

  // Reduced motion: one headline at a time, swapped every holdMs.
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const show = () => { if (!stopped) track.replaceChildren(make(next())); };
    show();
    setInterval(show, holdMs);
    return { stop() { stopped = true; }, start() { stopped = false; } };
  }

  // Keep the track at least two screens wide; drop items once they've scrolled off the left.
  // It starts already full, as if it had been running: from a random point partway through
  // the first headline, not from an empty screen.
  let x = 0;
  let paused = false;
  let prev = performance.now();
  const fill = () => {
    while (x + track.scrollWidth < root.clientWidth * 2) track.append(make(next()));
  };
  fill();
  x = -Math.random() * (track.firstElementChild?.offsetWidth ?? 0);
  track.style.transform = `translateX(${x}px)`;

  root.addEventListener('mouseenter', () => { paused = true; });
  root.addEventListener('mouseleave', () => { paused = false; });

  const frame = (now) => {
    const dt = Math.min(now - prev, 100) / 1000; // don't jump after a background tab
    prev = now;
    if (!paused && !stopped) x -= pxPerSec * dt;
    const first = track.firstElementChild;
    if (first && x + first.offsetWidth < 0) {
      x += first.offsetWidth;
      first.remove();
    }
    fill();
    track.style.transform = `translateX(${x}px)`;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return { stop() { stopped = true; }, start() { stopped = false; } };
}
