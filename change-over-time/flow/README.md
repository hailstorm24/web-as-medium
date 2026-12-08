# Greater Boston traffic flow

Shows MassDOT's newest yearly traffic layer (from a saved copy, checked against MassDOT live) and animates dots
along each road. Each dot stands for a fixed number of vehicles a day
(`dots.vehiclesPerDot` in `js/config.js`, 10,000 by default), scattered at random
positions. A road with 100,000 vehicles/day gets 5 dots per km in each direction.
That's the average over the day: the number of dots follows the time of day (see below).

## Run

ES modules need a server (opening the file directly won't work):

```
python3 -m http.server 8137
```

then open http://localhost:8137 (VS Code's Live Server works too).

Before committing, run the checks (scripts parse, text slots match `copy.js`, headlines are well
formed, config names real things):

```
npm run check
```

## Files

- `js/config.js`: map rectangle, road classes, dot look. Start here.
- `copy.js`: every word on the page, written by hand. Empty slots (`null`) show as
  `[YOUR TEXT: id]`, and the browser console lists them. Code reads it through `js/text.js`
  and never writes page text itself.
- `js/load.js`: fetches MassDOT data and converts it to the format below. The only file that knows MassDOT field names.
- `js/model.js`: lookups (`volumeAt`, `buildRuns`).
- `js/text.js`: reads the page's words from `copy.js` (`text('debt.unpaid')`); warns in the console
  about slots the code asks for that `copy.js` doesn't have.
- `js/clock.js`: the page's clock in Boston time (`?time`, `?date`, `?timelapse`), shared by light mode,
  traffic and the debt meter. The chronology freezes it.
- `js/daylight.js`: light mode by day, dark by night (see below). `js/sun.js`: the sun's height over Boston.
- `js/hourly.js`: how busy each road is at the current hour.
- `data/hourly.json`: hourly traffic curves from FHWA counts. Refresh with `node scripts/hourly.mjs [year]`.
- `js/render.js`: canvas drawing and animation, including the toll rings.
- `js/debt.js`: the Big Dig debt meter.
- `js/key.js`: the key, bottom left. Real samples drawn with the map's own code and colors. Pick
  entries with `key.entries` in `js/config.js`; their words are in `copy.js`.
- `js/headlines.js`: Boston Globe Big Dig headlines crawling across the top, picked at random and weighted by influence tier, with no repeats within 20 (`?headlines=0` hides them). Hovering one picks it out; clicking opens the chronology.
- `js/intro.js`: the intro window over the live map, every time the page loads. It can show the
  time in Boston, live. `?intro=0` skips it.
- `js/chronology.js`: every headline in date order, opened by clicking one in the crawl. The
  map, debt meter and clock freeze while it's open, and the map dims. A thin rule between years
  (empty years too), sizes by tier, nothing folded. Settings under `chronology` in
  `js/config.js`.
- `data/headlines.json`: those headlines, built from `../data/big-dig-globe-headlines-all.csv`. Rebuild with `node scripts/headlines.mjs`.
- `data/latest.json`: saved copy of MassDOT's data. The page starts from it, so the map appears at once,
  then checks MassDOT in the background and eases to a newer year if there is one. Refresh it with
  `node scripts/snapshot.mjs` (the console says when it's out of date).
- `data/basemap.json`: the background's water shapes (reservoirs, lakes, rivers, harbor and ocean)
  from MassGIS 1:25,000 hydrography, simplified and clipped to the map area. Rebuild with
  `node scripts/build-basemap.mjs`. Land and water colors are `--bg` and `--water` in `style.css`.

## Traffic through the day

AADT is a daily total, so on its own every road would look the same at 3 am as at 5 pm.
`data/hourly.json` says how that total spreads over the day. It comes from FHWA's Travel
Monitoring Analysis System (TMAS): hourly counts at Massachusetts' permanent count stations
(2023: 192 urban stations with both directions counted). For each road class (interstate,
freeway, principal arterial), weekdays and weekends, it gives the share of the day's two-way
traffic in each hour, for each direction.

- **How busy:** each direction's dots are scaled by 48 × its share in the current hour, which
  averages 1 over the day. On a weekday interstate that's about 0.1 at 3 am and 1.8 at rush
  hour. Hours are blended into each other, so dots fade in and out instead of jumping at :00.
  Runs are seeded for their busiest hour, so a dot is drawn only where
  `u × busiest < traffic here × factor`.
- **Which way:** the morning commute carries more traffic one way and the evening commute the
  other. TMAS publishes no station locations, so the script finds each station's commute
  direction from its counts: the direction with a larger share of its traffic 6-9 am than
  3-6 pm. On the map, dots heading toward downtown (`traffic.center` in `js/config.js`)
  follow that curve, dots heading away follow the other, and dots heading across (Route 128)
  a blend.
- **Limits:** the curves are statewide averages (urban stations from Pittsfield to Boston),
  not Greater Boston only, and every road in a class shares one curve. Holidays count as
  ordinary weekdays. Speeds don't change with traffic.

`?hourly=0` turns it off (every road shows its daily average all day). With `?debug` the
status line shows the interstate factor in each direction.

## Tolls and the Big Dig debt

Bottom left is a thermometer of what's left to pay on the bonds the Big Dig's tolls are
pledged to (MassDOT's Metropolitan Highway System bonds, principal + interest). Every time a
dot passes a toll point on the map, a ring flashes there and the meter pulses and ticks down.

- **The amount:** tolls pay it down. It opens at the balance for the page's date: up to
  June 30, 2025 the balance MassDOT reported each June 30, after that the repayment schedule
  in the FY2025 report, year by year to zero in 2039 ($129.7M due in FY2026, $131.4M in
  2027, $146.6M, $155.2M, $121.8M in 2030, then about $119M a year to 2035 and $130M a year
  to 2039; interest on the variable-rate bonds can change, so later years are MassDOT's
  projection). From there only tolls move it. Each toll on the map takes off an equal share
  of today's payment: the day's payment divided by the tolls the map shows in a day, counted
  hour by hour from the same traffic curves the dots follow (`tollRate` in `js/render.js`).
  So it falls fast at rush hour (about 100 tolls a second, ~$7/s) and barely moves at night
  (about 8 a second, under $1/s), and a whole day of tolls pays a day of the schedule.
  Each toll is about 6-7¢; `?debug` shows the current figure. In a `?timelapse` each toll
  pays more, since a day's payment has fewer tolls to spread over. Notches mark the balance
  each June 30 since 2012; FY2012-2016 include Western Turnpike bonds, so those notches sit
  a little high. Try `?date=2038-01-15` to see the end.
- **Who pays it:** tolls on the MHS plus a fixed $125M a year from the state (FY2024 on). Tolls
  aren't the only thing paying it down, and the state's own Big Dig bonds aren't in the meter.
- **Toll points** (`tolls` in `js/config.js`): the Pike gantries in Newton (mile 126.18),
  Brighton (130.04) and Allston (131.15), from MassDOT's 2016 AET FAQ. The Ted Williams
  Tunnel, Sumner/Callahan tunnels and Tobin Bridge points are approximate: the FAQ only says
  which side they're on. The data has one line for the Sumner/Callahan pair (the Callahan's).
- **Sources:** MassDOT financial statements FY2012-FY2025, note 6 "Pledged Revenues", and
  MassDOT's AET FAQ (2016). Every figure is in `../data/big-dig-costs.csv` with its page.

`debt.enabled` / `tolls.enabled` in `js/config.js` turn them off.

## Day and night

The page is in light mode while the sun is up over Boston and dark mode after sunset
(`js/daylight.js`, settings under `daylight` in `js/config.js`). If the page is open when the sun
crosses the horizon, it fades to black over 1.5 s, switches, and fades back in. The day palette
in `style.css` is derived from the night one: each pair (text, dots, stations on land) keeps its
APCA contrast with the polarity flipped. Water and roads keep their OKLab lightness difference.
The toll purple is the same day and night. Day dots are drawn 15% bigger to make up
for the irradiation illusion. The comment above `:root[data-light="day"]` has the numbers.

To watch a sunset a few seconds after loading: `?date=2026-12-07&time=16:10&timelapse=600`.

## URL switches

Times are Boston time.

- `?intro=0`: skip the intro (handy while working on the page)
- `?light=day` / `?light=night`: pin light or dark mode
- `?time=18:40`: pin the clock; `?date=2026-06-21`: another day (with `?time`, or alone)
- `?timelapse=60`: a whole day in 60 seconds (traffic and light mode follow along)
- `?hourly=0`: traffic off the clock, every road at its daily average
- `?headlines=0`: no crawl (and so no chronology)
- `?lines=1`: a line under each road, widened by traffic
- `?stations=1`: count stations, with their numbers on hover
- `?debug`: a status line with the data year and source, light mode, the sun's height, the
  traffic factor, what each toll pays, the dot count and the frame rate

## Sources

- Traffic: MassDOT Traffic Inventory (yearly layers), gis.massdot.state.ma.us
- Traffic by hour: FHWA Travel Monitoring Analysis System (TMAS) traffic volume, via
  data.transportation.gov (2023: dataset `kv7k-jsg5`)
- Background water: MassGIS, 1:25,000 USGS-MassDEP Hydrography (water bodies)

All text on the page comes from `copy.js`.

## Adding more years

The page shows one year: the newest MassDOT layer. Everything below the page is built for
more: the data format keys traffic by year, `js/model.js` looks traffic up by year, and
`renderer.setYear(year)` eases every road from one year's numbers to another's. To add years,
call `renderer.addYear(year, yearData)` (the page already does this when MassDOT has a newer
year than the saved copy) and `setYear` from whatever picks the year (a scroll, a slider, buttons).

An earlier version did this: 1959–2024 with a scroll picker, past MassDOT years matched onto
today's roads by location, and pre-Big Dig numbers from the 1978 planning study and 1985 FEIS.
It's in commit `76d7b83` on the `traffic-flow` branch (`git show 76d7b83 --stat`).

## Data format

```
meta      { version, bbox, units, generated }
roads     { [routeId]: { name, route, direction, class, segments: [{ from, to, path: [[lng, lat]], lanes }] } }
stations  { [stationNumber]: { name, road, at, lngLat, town, type } }
years     { [year]: { source,
                      volumes:  { [routeId]: [{ from, to, aadt, countedIn, method, station }] },
                      stations: { [stationNumber]: { aadt, countedIn } } } }
```

- `from` / `to` / `at` are miles along the route. Traffic is stored as mile ranges, not segment
  IDs, so different years line up even when MassDOT re-cuts segments.
- `aadt` counts both directions. MassDOT stores each highway as one line.
- `countedIn` is the year the count was taken, which may be earlier than the layer's year.
- `method`: `count` | `grown` | `interpolated` | `default`.
