# Greater Boston traffic flow

Loads MassDOT's newest yearly traffic layer live on page load and animates dots
along each road. Each dot stands for a fixed number of vehicles a day
(`dots.vehiclesPerDot` in `js/config.js`, 5,000 by default), scattered at random
positions. A road with 100,000 vehicles/day gets 10 dots per km in each direction.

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
- `data/history.json`: every year MassDOT publishes (2004 onward), lined up onto today's roads.
  Rebuild with `node scripts/build-history.mjs` (about a minute).

## Before 2004 (hand-made)

`data/pre-big-dig.json` holds years before MassDOT's map data begins, in the same format,
plus roads that no longer exist (the elevated Central Artery). Each year has a `note` shown
under the year and a `source` link. Current years and sources:

| Year | What | Source |
|---|---|---|
| 1959 | Artery about 75,000/day | Wikipedia, Big Dig |
| 1972 | Artery about 135,000, Mass Pike about 60,000 | Central Artery/I-93 South Area Planning Study (1978), archive.org `centralarteryi93mass` |
| 1982 | Artery (4 stretches), Southeast Expressway, Tobin, harbor tunnels, Pike, Storrow, Route 1A, and 16 city streets (Charlestown Bridge, Cross St, Atlantic Ave, Congress St, Causeway St, Dorchester Ave, Broadway Bridge, L St, Columbia Rd, …): weekday counts | Third Harbor Tunnel / Central Artery FEIS (1985), Table 1, archive.org `thirdharbortunne01mass` |

1982 notes: each street row was kept only if its 1990 forecast equals its 1982 count times the
table's own % change (catches OCR errors). Streets the page doesn't draw (smaller than principal
arterials: Hanover, North St, Maverick, Bennington, D St, …) are left out. Each range has a
`label` naming the table row.
| 1990 | Artery 200,000+ | Mass.gov, Big Dig project background |

Values are attached to today's roads by route + mile marker (the old Artery uses I-93's
markers, 16.42–18.46). Add a year by adding an entry under `years`; every number needs a source.

## Change over time

Scrolling the page moves through the years (the list on the right jumps to one). `?year=2015`
opens on a year. Switching years eases every road's traffic from the old number to the new one,
on one fixed scale for all years.

Past years are matched to today's roads by location: for each of today's segments, the
nearest old segment within 30 m, preferring the same route number. Before 2015 MassDOT's
mile markers all start at 0, so matching by route + mile marker isn't possible. About 95–99%
of today's segments find a match each year. Roads that were built or removed show no traffic
in the years they don't exist.

Each year's number is the latest count MassDOT had then, so a quiet road can repeat the
same number for several years until it's counted again.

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
