// Everything you'd want to tweak lives here.
export const CONFIG = {
  // Map rectangle: [west, south, east, north] in lng/lat. Roughly inside Route 128.
  bbox: [-71.27, 42.22, -70.95, 42.45],

  // Federal functional class: 1 = interstate, 2 = freeway/expressway, 3 = principal arterial.
  roadClasses: [1, 2, 3],

  services: {
    // One layer per year ("Traffic Inventory 2023", "Traffic Inventory 2024", ...).
    // The loader picks the newest year automatically.
    traffic: 'https://gis.massdot.state.ma.us/arcgis/rest/services/Roads/TrafficInventoryYearEnd/MapServer',
    stations: 'https://gis.massdot.state.ma.us/arcgis/rest/services/Roads/TrafficCountLocations/FeatureServer/0',
  },

  // Saved copy used when the live fetch fails. Refresh with: node scripts/snapshot.mjs
  fallbackUrl: 'data/latest.json',
  liveTimeoutMs: 15000,

  // A station is attached to a road if it sits within this distance of it.
  stationSnapMeters: 75,

  // Background: water drawn from MassGIS hydrography (data/basemap.json, rebuilt with
  // node scripts/build-basemap.mjs) on a plain land color. No text. Colors are --bg (land) and
  // --water in style.css. Set to null for a plain background.
  //
  // To use map tiles instead (they come with labels and need a credit line), e.g. Esri:
  //   basemap: {
  //     type: 'tiles',
  //     base: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
  //     labels: null, // or .../Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}
  //     maxZoom: 16,
  //     attribution: 'Map: Esri, HERE, Garmin, © OpenStreetMap contributors · Traffic: MassDOT',
  //   },
  basemap: {
    type: 'water',
    url: 'data/basemap.json',
    attribution: null, // MassGIS and MassDOT data are public; sources are listed in the README
  },

  // Light mode by day, dark by night, on Boston's clock (js/daylight.js). The palettes are in
  // style.css. Leave sky (below) off while this is on: they'd both set the colors.
  daylight: {
    enabled: true,
    lat: 42.36,
    lon: -71.06,
    horizonDeg: -0.833, // sunrise/sunset: the sun's top edge on the horizon, after refraction
    fadeMs: 3000,       // the whole fade: down to black, switch, back up
    checkMs: 250,       // how often to look at the sun
  },

  // Colors follow the sun over Boston: night palette after dark, light by day, warm at
  // sunrise and sunset. All the math is in js/sky.js. URL switches for testing:
  // ?sky=0 (off), ?time=18:40, ?date=2026-06-21, ?timelapse=60 (one day in 60 s).
  sky: {
    enabled: false, // off for now: the page is grayscale (style.css)
    lat: 42.36,
    lon: -71.06,
    updateMs: 60000,
  },

  // Traffic follows the time of day (js/hourly.js): how a road's daily traffic spreads over
  // the hours, by road class, weekday or weekend and direction, from FHWA's TMAS counts at
  // Massachusetts' permanent count stations (data/hourly.json; rebuild with
  // node scripts/hourly.mjs). Dots heading toward `center` follow the morning-commute
  // direction's curve. It uses the same clock as the colors (?time, ?date, ?timelapse).
  // ?hourly=0 in the URL turns it off: every road shows its daily average all day.
  traffic: {
    hourly: true,
    url: 'data/hourly.json',
    center: [-71.0589, 42.3601], // downtown Boston (City Hall Plaza), [lng, lat]
  },

  // Draw a line under each road, widened by traffic. ?lines=1 in the URL turns them on.
  roadLines: false,
  // Draw count stations (and show their numbers on hover). ?stations=1 in the URL turns them on.
  stations: false,

  // Toll points. A dot passing one flashes a ring there and pays into the debt meter
  // (js/debt.js). These are the tolls on the Metropolitan Highway System: by law their
  // revenue goes to the MHS (the Pike east of Weston, the Big Dig, the harbor tunnels and
  // the Tobin), not the Western Turnpike. Source: MassDOT, "All Electronic Tolling (AET):
  // Frequently Asked Questions" (2016), http://willbrownsberger.com/wp-content/uploads/2016/09/AET-FAQ-Final.pdf
  //   road:  a road id from the data. mile: MassDOT mile marker (the Pike's data uses the
  //          same miles: its I-93 junction is mile 134). lngLat: used when there's no mile.
  //   approximate: true where the FAQ only says which side of the crossing the gantry is on.
  // The Weston gantry (mile 120.21) is west of the map, and it's Western Turnpike anyway.
  tolls: {
    enabled: true,
    snapPx: 6, // a gantry attaches to its road's line if it's within this many px of it
    gantries: [
      { name: 'Newton', road: 'I90 EB', mile: 126.18 },
      { name: 'Brighton', road: 'I90 EB', mile: 130.04 },
      { name: 'Allston', road: 'I90 EB', mile: 131.15 },
      // "AET equipment has been placed on existing structures": the old toll plaza at the
      // East Boston end of the tunnel.
      { name: 'Ted Williams Tunnel', road: 'I90 EB', mile: 136.9, approximate: true },
      // "gantries have been added on the East Boston side of the two tunnels". The data has
      // one line for the pair (the Callahan's), which the map fills with traffic both ways.
      { name: 'Sumner/Callahan tunnels', road: 'N476 NB', mile: 1.34, approximate: true },
      // "The southbound gantry on the Charlestown side of the Tobin Bridge ... an additional
      // gantry has been placed in Charlestown on the northbound side."
      { name: 'Tobin Bridge', road: 'US1 NB', lngLat: [-71.0564, 42.3756], approximate: true },
    ],
  },

  // The debt meter: what's left to pay on the MHS bonds the tolls are pledged to, in
  // principal + interest. Payments come from MHS tolls plus fixed contract assistance from
  // the state ($100M + $25M a year), so tolls aren't the only thing paying it down.
  // Up to June 2025 the meter follows the reported balances; after that, the repayment
  // schedule. Within a fiscal year it moves evenly (the bonds actually pay interest twice
  // a year and principal once). Every figure, with its page, is in
  // change-over-time/data/big-dig-costs.csv.
  // The key, bottom left (js/key.js). Every candidate entry is listed: set show to pick which
  // appear; reorder to reorder. The words are in copy.js under key.entries. Entries for things
  // that are turned off (station without ?stations=1, road without ?lines=1) never show.
  key: {
    enabled: true,
    open: true, // open when the page loads (the glyph in the corner opens and closes it)
    entries: [
      { id: 'dot', show: true },                     // one dot = dots.vehiclesPerDot vehicles a day
      { id: 'density', show: true, volume: 150000 }, // a stretch of road this busy (vehicles/day)
      { id: 'toll', show: true },                    // toll point, and the ring when a car pays
      { id: 'debt', show: true },                    // the debt meter's column
      { id: 'water', show: false },
      { id: 'road', show: false },                   // road lines (only with ?lines=1)
      { id: 'station', show: false },                // count stations (only with ?stations=1)
    ],
  },

  // Boston Globe Big Dig headlines crawling across the top, picked at random (js/headlines.js).
  // data/headlines.json is built from change-over-time/data/big-dig-globe-headlines-all.csv by
  // node scripts/headlines.mjs. ?headlines=0 in the URL hides them.
  headlines: {
    enabled: true,
    url: 'data/headlines.json',
    // Crawl speed: the same as the traffic dots (dots.speedPxPerSec), set in js/main.js.
    // How often each headline comes up, by its tier in the CSV (1 = most influential).
    // Headlines outside the top 100 have no tier.
    weights: { 1: 8, 2: 4, 3: 2, none: 1 },
    noRepeatWithin: 20, // a headline can't come back until this many others have shown
    holdMs: 7000, // with reduced motion: how long each headline stays before swapping
  },

  // The intro window (js/intro.js): opens on a browser's first visit, then only from its button.
  // ?intro=1 in the URL opens it anyway (for checking it), ?intro=0 never on its own.
  intro: {
    enabled: true,
    storageKey: 'bigdig.introSeen', // localStorage key that remembers it's been closed
  },

  // The chronology (js/chronology.js): every headline in date order, opened by clicking one in
  // the crawl. Sizes are font sizes in px by tier (1 = most influential).
  chronology: {
    enabled: true,
    sizes: { 1: 24, 2: 19, 3: 16, none: 14 },
    collapse: ['none'], // tiers whose runs fold into a "…"
    minRun: 2,          // fold only runs at least this long
    slideMs: 700,       // the picked headline sliding left
    unrollMs: 900,      // the list unrolling below it
    closeMs: 300,       // fading out on close
  },

  debt: {
    enabled: true,
    payoffYear: 2039,
    // Left to pay at each June 30 (MassDOT financial statements, note 6 "Pledged Revenues",
    // FY2012-FY2025). FY2012-2016 include Western Turnpike bonds. FY2023-2024 are rounded
    // in the source. 2025 is the schedule's own total (the note rounds it to $1.8B).
    history: {
      2012: 4.156e9, 2013: 4.012141e9, 2014: 3.860863e9, 2015: 3.688067e9, 2016: 3.532652e9,
      2017: 3.361291e9, 2018: 3.208503e9, 2019: 3.284382e9, 2020: 2.882696e9, 2021: 2.730412e9,
      2022: 2.611349e9, 2023: 2.2e9, 2024: 2.0e9, 2025: 1.803464e9,
    },
    // Payments due by fiscal year (ending June 30): principal + interest + net interest-rate
    // swap payments. MassDOT FY2025 financial statements, "Debt service requirements"
    // (PDF p.53) plus the swap table (PDF p.57). The source groups 2031-2035 and 2036-2039;
    // those are split evenly across their years. Interest on the variable-rate 2010 and
    // 2022 bonds "will vary" with rates, so later years are MassDOT's projection.
    schedule: {
      2026: 129.723e6, 2027: 131.422e6, 2028: 146.586e6, 2029: 155.159e6, 2030: 121.820e6,
      2031: 597.130e6 / 5, 2032: 597.130e6 / 5, 2033: 597.130e6 / 5, 2034: 597.130e6 / 5, 2035: 597.130e6 / 5,
      2036: 521.624e6 / 4, 2037: 521.624e6 / 4, 2038: 521.624e6 / 4, 2039: 521.624e6 / 4,
    },
    // What the whole project was supposed to cost: the official estimates, by issue date
    // ([year, month]), shown as bars beside the meter once a reader clicks it. `real`
    // restates each in 1982 dollars (null where the source doesn't); not drawn for now. Estimates before 1994
    // were priced at a fixed past price level with no future inflation, so the 1982-dollar
    // series is the fair comparison. National Academies, Completing the "Big Dig" (2003),
    // Figure 2.2, and the final CA/T Finance Plan budget (2012); rows in big-dig-costs.csv.
    // `name` is the bar's label in the source (EIS = Environmental Impact Statement,
    // ICE = FHWA Interstate Cost Estimate, CSU = Cost and Schedule Update, NCRC = the
    // Charles River crossing; APF isn't spelled out there). Each bar's tooltip words are in
    // copy.js (debt.estimates), keyed by `name`.
    estimates: [
      { date: [1985, 8], name: '1985 EIS', cost: 2.564e9, real: 2.564e9 },
      { date: [1986, 10], name: '1987 ICE', cost: 3.175e9, real: null },
      { date: [1988, 9], name: '1989 ICE', cost: 4.436e9, real: 3.409e9 },
      { date: [1990, 8], name: '1991 ICE', cost: 5.193e9, real: 3.708e9 },
      { date: [1992, 3], name: '1991 APF', cost: 5.780e9, real: 3.963e9 },
      { date: [1993, 9], name: '1992 APF', cost: 6.443e9, real: 4.317e9 },
      { date: [1993, 11], name: '1992 APF w/ NCRC', cost: 7.740e9, real: 5.187e9 },
      { date: [1995, 5], name: '1994 CSU6', cost: 10.468e9, real: 5.597e9 },
      { date: [1997, 6], name: '1997 rebaseline', cost: 10.841e9, real: 5.810e9 },
      { date: [2000, 7], name: '2000 CSU7', cost: 14.075e9, real: 7.658e9 },
      { date: [2001, 8], name: '2001 CSU8', cost: 14.475e9, real: 7.886e9 },
      { date: [2002, 4], name: '2002 CSU9', cost: 14.625e9, real: 8.000e9 },
      { date: [2012, 6], name: 'final budget', cost: 14.798e9, real: null },
    ],
  },

  dots: {
    // Each dot stands for this many vehicles a day. A road carrying 100,000 vehicles/day
    // (50,000 each way) gets 5 dots per km in each direction at 10,000.
    vehiclesPerDot: 10000,
    speedPxPerSec: 35,
    speedJitter: 0.3,    // each dot's speed varies by up to ±30% so they don't move in lockstep
    // Traffic is drawn as one band centered on the road, this many px to each side.
    // One direction fills one half and the other direction fills the other, with
    // centerGapPx of empty space between them (measured between dot edges).
    // Each dot keeps a random spot ("lane") in its half.
    bandHalfWidthPx: 3,
    centerGapPx: 0,
    sizePx: 1.4,
  },
};
