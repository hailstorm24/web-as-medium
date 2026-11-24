# Greater Boston traffic flow

Loads MassDOT's newest yearly traffic layer live on page load and animates dots
along each road. Each dot stands for a fixed number of vehicles a day
(`dots.vehiclesPerDot` in `js/config.js`, 10,000 by default), scattered at random
positions. A road with 100,000 vehicles/day gets 5 dots per km in each direction.

## Run

ES modules need a server (opening the file directly won't work):

```
python3 -m http.server 8137
```

then open http://localhost:8137

## Files

- `js/config.js`: map rectangle, road classes, dot look. Start here.
- `js/load.js`: fetches MassDOT data and converts it to the format below. The only file that knows MassDOT field names.
- `js/model.js`: lookups (`volumeAt`, `buildRuns`).
- `js/render.js`: canvas drawing and animation.
- `data/latest.json`: saved copy, used if the live fetch fails. Refresh with `node scripts/snapshot.mjs`.
- `data/basemap.json`: the background's water shapes (reservoirs, lakes, rivers, harbor and ocean)
  from MassGIS 1:25,000 hydrography, simplified and clipped to the map area. Rebuild with
  `node scripts/build-basemap.mjs`. Land and water colors are `--bg` and `--water` in `style.css`.

## Sources

- Traffic: MassDOT Traffic Inventory (yearly layers), gis.massdot.state.ma.us
- Background water: MassGIS, 1:25,000 USGS-MassDEP Hydrography (water bodies)

The page shows no text. Map tiles (e.g. Esri's) can be swapped back in with `basemap.type: 'tiles'`
in `js/config.js`, but those come with labels and need a credit line.

## Adding more years

The page shows one year: the newest MassDOT layer. Everything below the page is built for
more: the data format keys traffic by year, `js/model.js` looks traffic up by year, and
`renderer.setYear(year)` eases every road from one year's numbers to another's. To add years,
merge them into `data.years` in `js/main.js` and call `setYear` from whatever picks the year
(a scroll, a slider, buttons).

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
