// Every word on the page lives here.
//
// null = not written yet: the page shows [YOUR TEXT: id] in its place, so nothing unwritten
// can pass for finished. The browser console lists every slot still null.
//
// {braces} are filled in by the page with live numbers and dates, e.g. {year} -> 2024.
// Keep them, move them around in your sentence, or leave them out.
//
// "Screen reader" slots are never shown: they're read aloud to people who can't see the page,
// so they still need to make sense alone.
//
// "Was:" notes record what the slot said before this file existed. They're for reference only;
// they don't appear on the page.
//
// '' (empty quotes) means deliberately blank: the page shows nothing there.

export const COPY = {
  page: {
    // Browser tab.
    title: 'big dig',
  },

  headlines: {
    // Screen reader: name for the crawl of Globe headlines across the top.
    // Was: "Boston Globe headlines about the Big Dig"
    label: null,
  },

  debt: {
    // Screen reader, and the tooltip when hovering the meter's column. {payoffYear} -> 2039.
    // Was: "left to pay on the Big Dig's toll-road bonds, paid off {payoffYear}; each ring is a
    // toll paying it down"
    meaning: null,

    // Under the dollar amount. Was: "still unpaid"
    unpaid: null,

    // Screen reader: the < button next to that, which opens the bars of past cost estimates.
    // Was: "show what the Big Dig was supposed to cost"
    open: null,
    // Screen reader: the same button once they're open. Was: "hide the cost estimates"
    close: null,

    // Tooltip for each estimate bar, shown as "1985 · your text · $2.56B".
    // Keyed by the estimate's name in the source (see `estimates` in js/config.js).
    estimates: {
      '1985 EIS': null, //          was: "first official estimate"
      '1987 ICE': null, //          was: "federal highway estimate"
      '1989 ICE': null, //          was: "federal highway estimate"
      '1991 ICE': null, //          was: "federal highway estimate"
      '1991 APF': null, //          was: "project estimate"
      '1992 APF': null, //          was: "project estimate"
      '1992 APF w/ NCRC': null, //  was: "adds the Charles River crossing"
      '1994 CSU6': null, //         was: "first to count future inflation"
      '1997 rebaseline': null, //   was: "budget reset"
      '2000 CSU7': null, //         was: "after a $1.4B overrun came to light"
      '2001 CSU8': null, //         was: "annual update"
      '2002 CSU9': null, //         was: "annual update"
      'final budget': null, //      was: "final budget"
    },
  },

  // The intro: a window over the map on someone's first visit (and whenever they press the
  // button bottom left).
  intro: {
    // Heading. Set to '' for none.
    title: null,
    // The body. One string for one paragraph, or a list for several:
    //   body: ['First paragraph.', 'Second paragraph.'],
    body: null,
    // A line with the time in Boston, live. {time} -> 3:12 am. Set to '' to leave it out.
    time: null,
    // The button that closes it.
    start: null,
    // The button bottom left that opens it again.
    reopen: null,
    // Screen reader: name for the window, used only if title is ''.
    label: null,
  },

  // The key, bottom left. Which entries show is set in js/config.js (key.entries).
  key: {
    // Heading above the entries. Set to '' for none.
    title: null,
    // Screen reader: name for the key as a whole.
    label: null,
    // Screen reader: the corner glyph that opens and closes it.
    open: null,
    close: null,
    entries: {
      // Beside one dot. {vehicles} -> 10,000 (dots.vehiclesPerDot in js/config.js).
      dot: null,
      // Beside a stretch of road full of dots. {volume} -> 150,000 (set in js/config.js).
      // It shows the daily average: the map thins it at night and thickens it at rush hour.
      density: null,
      // Beside a toll point (its ring flashes when the row is hovered).
      toll: null,
      // Beside a miniature of the debt meter's column.
      debt: null,
      // Beside a patch of water.
      water: null,
      // Beside a road line (only shown with ?lines=1).
      road: null,
      // Beside a count station (only shown with ?stations=1).
      station: null,
    },
  },

  // The chronology: all the headlines in order, opened by clicking one in the crawl.
  chronology: {
    // Screen reader: name for the chronology as a whole.
    label: null,
    // Screen reader: the "…" that opens a run of folded headlines. {count} -> 14.
    more: null,
    // Screen reader / keyboard: a button that closes the chronology and goes back to the map.
    // Not shown (Esc or clicking the dimmed map does the same).
    close: null,
  },

  // Tooltip on hovering a count station (only when stations are turned on: ?stations=1).
  tip: {
    // In place of the name when a station has none. Was: "Station"
    unnamed: null,
    // Second line, after the town. {id} -> 8104. Was: "station {id}"
    station: null,
    // Third line. {volume} -> 112,345. The year follows in gray. Was: "{volume} vehicles/day"
    volume: null,
    // Third line when there's no count. {year} -> 2024. Was: "no number for {year}"
    noVolume: null,
  },

  status: {
    // Shown top left only if the traffic data can't load. {error} -> the technical reason.
    // Was: "Couldn't load traffic data: {error}"
    loadFailed: null,
  },
};
