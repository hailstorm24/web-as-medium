// The chronology: every Globe headline in date order, opened by clicking one in the crawl.
//
// The story: the crawl is the Big Dig as background noise, headlines picked at random. Clicking
// one pulls it out of the noise: the crawl stops, the map dims and freezes (main.js), the
// headline slides left along the crawl's line to the list's left edge, and the rest of the
// list unrolls downward from it. Earlier headlines are above it, later ones below. Esc, or a
// click anywhere that isn't a headline, closes it.
//
// - One section per year, from the first headline's year to the last, with a thin rule between
//   them. Empty years are included (as a few px between rules): the gaps in coverage are part
//   of the record. Each year has a heading for screen readers; on screen, the headlines' own
//   dates are enough. (Other looks, shaded bands, space only, and untiered headlines drawn
//   as bars, are in commit 4fc08e2.)
// - Size by tier (config.chronology.sizes): the most influential are biggest. Tier 3 looks
//   like tier 2 (config.chronology.sameAs). Nothing is folded away: the length of 2006 is the
//   point.
// - Each headline links to its article, in a new tab, as in the crawl before.
// - The page's header (#masthead, main.js) stays at the top over the list too; the list scrolls
//   under it, and the picked headline lands just below it.
//
// createChronology(root, items, config, { onClose }) -> { open(headline, crawlElement), close(), isOpen }
// It also sends a 'chronology' event on document ({ detail: { open, year } }) when it opens,
// closes, or the year at the top of the screen changes: for anything that wants to follow
// along (the map could, later).

import { text } from './text.js';
import { formatDate } from './headlines.js';

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const yearOf = (h) => Number(h.date.slice(0, 4));

export function createChronology(root, items, config, { onClose } = {}) {
  const sorted = items
    .map((h, i) => ({ h, i }))
    .sort((a, b) => (a.h.date < b.h.date ? -1 : a.h.date > b.h.date ? 1 : a.i - b.i))
    .map(({ h }) => h);
  const rowOf = new Map(); // headline -> li
  // Which look a headline gets: its tier, unless config.sameAs folds that tier into another.
  const tierKey = (h) => (h.tier == null ? 'none' : String(config.sameAs?.[h.tier] ?? h.tier));

  root.setAttribute('aria-label', text('chronology.label'));
  root.style.setProperty('--size-1', `${config.sizes[1]}px`);
  root.style.setProperty('--size-2', `${config.sizes[2]}px`);
  root.style.setProperty('--size-none', `${config.sizes.none}px`);
  root.style.setProperty('--close-ms', `${config.closeMs}ms`);

  // Keyboard and screen-reader way out (the mouse has the dimmed map).
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'visually-hidden';
  closeButton.textContent = text('chronology.close');
  closeButton.addEventListener('click', () => close());

  const column = document.createElement('div');
  column.className = 'column';
  root.replaceChildren(closeButton, column);

  // The bottom of the page's title over the list (0 if there's none).
  const masthead = document.getElementById('masthead');
  const topEdge = () => (masthead && !masthead.hidden ? masthead.getBoundingClientRect().bottom : 0);

  // ---------- build ----------

  function row(h) {
    const li = document.createElement('li');
    li.className = `tier-${tierKey(h)}`;
    const el = document.createElement(h.url ? 'a' : 'span');
    el.className = 'headline';
    if (h.url) {
      el.href = h.url;
      el.target = '_blank';
      el.rel = 'noopener';
    } else {
      el.tabIndex = -1; // focusable when it's the one picked
    }
    const date = document.createElement('time');
    date.dateTime = h.date;
    date.textContent = formatDate(h.date);
    el.append(date, ` ${h.headline}`);
    li.append(el);
    return li;
  }

  const first = yearOf(sorted[0]);
  const last = yearOf(sorted[sorted.length - 1]);
  const sections = new Map(); // year -> section
  for (let year = first; year <= last; year++) {
    const section = document.createElement('section');
    section.className = 'year';
    section.dataset.year = year;
    const h3 = document.createElement('h3');
    h3.className = 'visually-hidden';
    h3.textContent = year;
    section.append(h3);
    const these = sorted.filter((h) => yearOf(h) === year);
    if (!these.length) section.classList.add('empty');
    else section.append(list(these));
    column.append(section);
    sections.set(year, section);
  }

  // A year's headlines.
  function list(these) {
    const ol = document.createElement('ol');
    for (const h of these) {
      const li = row(h);
      ol.append(li);
      rowOf.set(h, li);
    }
    return ol;
  }

  // ---------- open and close ----------

  let isOpen = false;
  let picked = null; // the crawl element that was clicked

  function announce(year = null) {
    document.dispatchEvent(new CustomEvent('chronology', { detail: { open: isOpen, year } }));
  }

  function open(h, crawlEl) {
    if (isOpen) return;
    isOpen = true;
    const li = rowOf.get(h);
    root.hidden = false;
    root.classList.remove('closing');

    // Scroll so the picked headline sits where it was in the crawl (just under the title).
    const link = li.querySelector('.headline');
    const from = crawlEl.getBoundingClientRect();
    root.scrollTop += link.getBoundingClientRect().top - from.top;
    const to = link.getBoundingClientRect();

    picked = crawlEl;
    crawlEl.style.visibility = 'hidden';
    link.focus({ preventScroll: true });
    topYear = yearOf(h);
    announce(topYear);

    if (reduceMotion.matches) return;

    // Slide: from the crawl's spot and size to the list's left edge.
    const scale = from.height / to.height;
    link.animate(
      [
        { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${scale})` },
        { transform: 'none' },
      ],
      { duration: config.slideMs, easing: 'cubic-bezier(0.3, 0.7, 0.2, 1)' },
    );
    // Unroll: everything below the picked headline is revealed downward, after the slide.
    const below = window.innerHeight - to.bottom;
    root.animate(
      [
        { clipPath: `inset(0 0 ${below}px 0)` },
        { clipPath: 'inset(0 0 0 0)' },
      ],
      { duration: config.unrollMs, delay: config.slideMs * 0.6, easing: 'cubic-bezier(0.5, 0, 0.2, 1)', fill: 'backwards' },
    );
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    root.classList.add('closing');
    const done = () => {
      root.hidden = true;
      root.classList.remove('closing');
      if (picked) {
        picked.style.visibility = '';
        picked.focus({ preventScroll: true });
      }
      picked = null;
    };
    if (reduceMotion.matches) done();
    else setTimeout(done, config.closeMs);
    announce();
    onClose?.();
  }

  document.addEventListener('keydown', (e) => {
    if (isOpen && e.key === 'Escape') close();
  });
  // Any click that isn't on a headline closes it: the dimmed map, and the empty space beside,
  // between and after the headlines (which never wrap, so the list can cover most of the map).
  root.addEventListener('click', (e) => {
    if (!e.target.closest('.headline, button')) close();
  });

  // Which year is at the top of the screen (just under the title).
  let topYear = null;
  root.addEventListener('scroll', () => {
    const top = topEdge();
    for (const [year, section] of sections) {
      if (section.getBoundingClientRect().bottom > top) {
        if (year !== topYear) { topYear = year; announce(year); }
        break;
      }
    }
  }, { passive: true });

  return { open, close, get isOpen() { return isOpen; } };
}
