// The chronology: every Globe headline in date order, opened by clicking one in the crawl.
//
// The story: the crawl is the Big Dig as background noise, headlines picked at random. Clicking
// one pulls it out of the noise: the crawl stops, the map dims and freezes (main.js), the
// headline, date and all, slides left along the crawl's line (never down) into its row, and the
// rest of the list unrolls downward from it. The list starts where the crawl does: the header's
// title keeps the left margin, with space under it. Earlier headlines are above
// it, later ones below. Esc, or a click anywhere that isn't a headline, closes it.
//
// - One section per year, from the first headline's year to the last, with a thin rule between
//   them. Empty years are included (as a few px between rules): the gaps in coverage are part
//   of the record. Each year has a heading for screen readers; on screen, the headlines' own
//   dates are enough. (Other looks, shaded bands, space only, and untiered headlines drawn
//   as bars, are in commit 4fc08e2.)
// - Size by tier (config.chronology.sizes): the most influential are biggest. Tier 3 looks
//   like tier 2 (config.chronology.sameAs). Nothing is folded away: the length of 2006 is the
//   point.
// - Dates sit in a column as wide as the widest date, so every headline starts on one line.
// - The headline that was clicked stays highlighted until the list closes.
// - Each headline links to its article, in a new tab, as in the crawl before.
// - The page's header title (#masthead, main.js) stays at the top over the list too; the list
//   scrolls under it, and the picked headline stays in its row, where the crawl was.
//
// createChronology(root, items, config, { onClose }) -> { open(headline, crawlElement), close() }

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
    // On screen the date's margin is the gap (a space would grow with the tier's size); the
    // hidden space keeps "Jul 19, 2006 Romney..." apart for screen readers.
    const gap = document.createElement('span');
    gap.className = 'visually-hidden';
    gap.textContent = ' ';
    const words = document.createElement('span');
    words.className = 'words';
    words.textContent = h.headline;
    el.append(date, gap, words);
    li.append(el);
    return li;
  }

  const first = yearOf(sorted[0]);
  const last = yearOf(sorted[sorted.length - 1]);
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
  let pickedRow = null; // its row in the list, highlighted while the list is open

  // Every date gets the width of the widest one, so all the headlines start on one line.
  // Measured the first time the list is on screen (it can't be measured while hidden).
  let measured = false;
  function alignDates() {
    if (measured) return;
    measured = true;
    let widest = 0;
    for (const t of column.querySelectorAll('time')) widest = Math.max(widest, t.getBoundingClientRect().width);
    root.style.setProperty('--date-w', `${Math.ceil(widest)}px`);
  }

  // The header's title keeps the left margin to itself, with empty space under it: the list
  // (dates, then headlines) starts where the crawl does, just right of the title, and at the
  // crawl's height, so even the first headline can stay level with it. Measured again when the
  // window changes size, since the crawl moves (on phones it gets its own line).
  function placeColumn() {
    const crawlBox = document.getElementById('headlines').getBoundingClientRect();
    const pageEdge = parseFloat(getComputedStyle(column).paddingRight); // the page's side margin
    root.style.setProperty('--column-left', `${Math.max(pageEdge, crawlBox.left)}px`);
    root.style.setProperty('--column-top', `${crawlBox.top}px`);
  }
  window.addEventListener('resize', () => {
    if (isOpen) placeColumn();
  });

  function open(h, crawlEl) {
    if (isOpen) return;
    isOpen = true;
    const li = rowOf.get(h);
    root.hidden = false;
    root.classList.remove('closing');
    alignDates();
    pickedRow = li;
    li.classList.add('picked');

    placeColumn();

    // Scroll so the picked headline is at the crawl's height: it moves sideways, never down.
    const link = li.querySelector('.headline');
    const from = crawlEl.getBoundingClientRect();
    root.style.setProperty('--column-shift', '0px');
    root.scrollTop += link.getBoundingClientRect().top - from.top;
    // Near the top of the list the scroll bottoms out at 0, leaving the row a little low (the
    // first year's padding and rule): pull the column up by what's left.
    const short = link.getBoundingClientRect().top - from.top;
    if (short > 0.5) root.style.setProperty('--column-shift', `${-short}px`);
    const to = link.getBoundingClientRect();

    picked = crawlEl;
    crawlEl.style.visibility = 'hidden';
    link.focus({ preventScroll: true });

    if (reduceMotion.matches) return;

    // Slide: the whole crawl item, date and headline together, from its spot and size in the
    // crawl to its row in the list, where its date starts (the list's dates are right-aligned,
    // so a short date starts a little in from the column's edge).
    const scale = from.height / to.height;
    const dateAt = to.left + (link.querySelector('time').getBoundingClientRect().left - to.left) * scale;
    link.animate(
      [
        { transform: `translate(${from.left - dateAt}px, ${from.top - to.top}px) scale(${scale})` },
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
      pickedRow?.classList.remove('picked');
      pickedRow = null;
      if (picked) {
        picked.style.visibility = '';
        picked.focus({ preventScroll: true });
      }
      picked = null;
    };
    if (reduceMotion.matches) done();
    else setTimeout(done, config.closeMs);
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

  return { open, close };
}
