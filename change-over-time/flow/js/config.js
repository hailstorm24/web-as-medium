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
  // node scripts/build-basemap.mjs) on a plain land color. No text. Colors are --land and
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

  // Draw a line under each road, widened by traffic. ?lines=1 in the URL turns them on.
  roadLines: false,
  // Draw count stations (and show their numbers on hover). ?stations=1 in the URL turns them on.
  stations: false,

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
