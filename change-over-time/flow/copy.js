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
    // The project's title: in the browser tab, and as the intro's heading. Was (tab): "big dig"
    project: "The Big Dig",
    // The header title, top left, with the headlines crawling beside it. It stays when the
    // list of headlines is open. Set to '' for none.
    heading: "Big Dig Headlines",
  },

  headlines: {
    // Screen reader: name for the crawl of Globe headlines across the top.
    // Was: "Boston Globe headlines about the Big Dig"
    label: "Big Dig headlines in the Boston Globe",
  },

  debt: {
    // Screen reader, and the tooltip when hovering the meter's column. {payoffYear} -> 2039.
    // Was: "left to pay on the Big Dig's toll-road bonds, paid off {payoffYear}; each ring is a
    // toll paying it down"
    meaning: "outstanding Big Dig cost, projected to be paid off by {payoffYear}",

    // Under the dollar amount. Was: "still unpaid"
    unpaid: "outstanding",

    // Screen reader: the < button next to that, which opens the bars of past cost estimates.
    // Was: "show what the Big Dig was supposed to cost"
    open: "see cost projections",
    // Screen reader: the same button once they're open. Was: "hide the cost estimates"
    close: "hide cost projections",

    // Tooltip on each cost-estimate bar. {cost} -> $2.56B (that estimate's total);
    // {year} -> 1985 (the year it was issued, also shown under the bar).
    estimate: "{cost} estimated total cost",
  },

  // The intro: a window over the map every time the page loads.
  intro: {
    // Its heading is the project's title (page.project, above).
    // The body. One string for one paragraph, or a list for several:
    //   body: ['First paragraph.', 'Second paragraph.'],
    body: [
      "In 1982, planning began on what would become the second most expensive public construction project in U.S history: Boston's Central Artery/Tunnel Project, more commonly known as the 'Big Dig'",
      "The proposal included moving the central artery underground and creating the greenway in its place, connecting I-90 to Logan airport via tunnel, constructing a bridge across the Charles River, and supporting public transit, with an estimated timeline of seven years and budget of $2.56 billion dollars. Instead, construction spanned sixteen years from 1991 to 2007 and cost the city $14.8 billion, fivefold the original quote.",
    ],
    // Under the body, smaller: how to use the page (clicking a headline, the arrow by the debt,
    // hovering a toll zone). One string or a list, like body.
    instructions: "Explore the reminants of the big dig today: follow live Boston traffic patterns, visualize the city continue to pay off debt accrued, or click through key Boston Globe headlines.",
    // A line with the time in Boston, live. {time} -> 3:12 PM, {date} -> December 7, 2026.
    // Set to '' to leave it out.
    time: '',
    // The button that closes it. It takes {date} and {time} too, live.
    start: "Discover",
    // Screen reader: name for the window, used only if there's no project title.
    label: "Overview",
    // The ? button top right that opens this again: read aloud, and shown on hover.
    reopen: "Overview",
  },

  // The clock, bottom left.
  clock: {
    // Small, above the time.
    place: "Boston, MA",
  },

  // The key, top left. Which entries show is set in js/config.js (key.entries).
  key: {
    // Heading above the entries. Set to '' for none.
    title: '',
    // Screen reader: name for the key as a whole.
    label: "map key",
    entries: {
      // Beside one dot. {vehicles} -> 10,000 (dots.vehiclesPerDot in js/config.js).
      dot: " traffic volume",
      // Beside a stretch of road full of dots. {volume} -> 150,000 (set in js/config.js).
      // It shows the daily average: the map thins it at night and thickens it at rush hour.
      density: null,
      // Beside a toll point (its ring flashes when the row is hovered).
      toll: "toll zone",
      // Beside a miniature of tce debt meter's column.
      debt: "accrued debt",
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
    label: "big dig headlines",
    // Screen reader / keyboard: a button that closes the chronology and goes back to the map.
    // Not shown (Esc or clicking the dimmed map does the same).
    close: "Return to Map",
  },

  // Tooltips on the map.
  tip: {
    // Hovering a toll zone: the zone's name shows (from js/config.js), then this line under it.
    // {name} -> Allston. '' for just the name.
    toll: '',

    // The rest are for hovering a count station (only when stations are turned on: ?stations=1).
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
    // Shown top right only if the traffic data can't load. {error} -> the technical reason.
    // Was: "Couldn't load traffic data: {error}"
    loadFailed: "Couldn't load traffic data: {error}",
  },
};
