# MeridianWay

Pedestrian navigation app that finds the **sunniest** and **shadiest** walking routes between two addresses, based on real-time sun position and building/tree shadows.

Live at [meridian-way.ch](https://meridian-way.ch), available in French, German, Italian, Romansh and English.

---

## How it works

1. **Setting the two endpoints:** type an address (autocomplete via Photon, komoot.io; the final address-to-coordinates lookup on search uses Nominatim/OSM), use the "my location" button on either field, or **click anywhere on the map** and pick "start here" / "end here" from the menu that opens at that spot. A map-picked point is usable immediately from its coordinates; Nominatim's reverse geocoding then replaces them with an address in the field, and supplies the country code that routes Swiss walks to the swisstopo dataset (see 4). Reverse geocoding is also what the geolocation buttons use.
2. **Sun position:** altitude and azimuth computed with [SunCalc](https://github.com/mourner/suncalc) for the chosen date, time and route midpoint. The date/time inputs are interpreted as wall-clock time at the destination (via `tz-lookup`), not the browser's local time. The sun is not frozen at departure: shadow scoring moves it along the walk (see 5).
3. **Route generation:** OpenRouteService (`foot-walking`, GeoJSON) returns up to 3 alternative routes per query (`alternative_routes`, capped by ORS itself), tuned for diversity with `weight_factor`/`share_factor`. Requests go through a Cloudflare Worker proxy (`ors-proxy/`) that holds the ORS API key server-side and caches responses in KV for 7 days, so the key never ships in the client bundle and repeat searches are free.
4. **Building & vegetation data:** for routes fully within Switzerland (both endpoints resolve to country code `ch`), building footprints and heights come from swisstopo's **swissBUILDINGS3D 3.0** dataset instead — offline-converted nationwide (see [Swiss building-height data](#swiss-building-height-data) below) and served from Cloudflare R2 through a bbox-lookup Worker (`swissbuildings-lookup/`), so every building has a real geometry-derived height, no fallback guessing. Everywhere else, buildings are read straight out of the vector basemap the map already loads (see [Buildings from the basemap tiles](#buildings-from-the-basemap-tiles)), and only when that cannot answer does the Overpass API (via a caching Cloudflare Worker, `overpass-cache/`, 30-day KV TTL) fetch building footprints in the route bounding box, with real heights from OSM tags (`height`, `building:levels`) and per-type defaults otherwise (10 m for ordinary buildings, ~2.5 m for garages/sheds/huts, 22 m for churches and towers). Vegetation — trees (`natural=tree`, `natural=tree_row`) and forest polygons (`landuse=forest`, `natural=wood`), with seasonal leaf-coverage modelling (deciduous vs evergreen, based on the chosen date and hemisphere) — always comes from Overpass, everywhere, regardless of country. Forest canopy counts as fractional shade (~85% dense), so a route through a wood scores shady in summer but mostly sunny under bare winter branches.
5. **Shadow scoring:** for each route segment (sampled at 25/50/75%), every building's and tree's shadow is evaluated with a geometrically exact model: the sun ray from the sample point toward the sun is tested against each polygon (point-in-polygon plus edge-intersection), correctly handling buildings anywhere between the ground point and the shadow-tip, not just at the exact shadow length. Each segment is scored with the sun at its **estimated arrival time** (cumulative distance ÷ walking pace, SunCalc memoized per minute of walking) — over a 45-min walk the sun moves ~11° of azimuth, enough to flip which side of a street is shaded, and a mid-route sunset shades the remaining segments.
6. **Ranking:** routes are deduplicated by geometry overlap (not by distance) so that two similar-length routes on different streets both survive, then sorted by sun fraction; the sunniest and shadiest are highlighted. At night (sun below the horizon) shadow scoring is skipped entirely and only the shortest route is shown.
7. **Display:** both routes are drawn with a per-segment orange-to-blue gradient matching the actual sun/shade pattern; the recommended tab is pre-selected using forecast temperature when available (Open-Meteo, up to 15 days out), falling back to a season/altitude heuristic otherwise.
8. **Elevation:** ORS returns elevation inline with each route (`elevation: true`), no separate API call. D+ and D- are computed from the coordinate elevation profile and shown in the results drawer; the displayed walking duration folds in a climb-time supplement (~4 min per 100 m of ascent, ascent only) rather than showing it as a separate figure.

---



## Stack


| Layer                                       | Technology                                                                                                                                                                                                              |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Framework                                   | [Astro](https://astro.build) v6                                                                                                                                                                                         |
| Map                                         | [Leaflet](https://leafletjs.com) + [MapLibre GL](https://maplibre.org) (`@maplibre/maplibre-gl-leaflet`), Stadia Maps Alidade Smooth vector tiles (`alidade_smooth`, an OSM Bright derivative); [OpenFreeMap](https://openfreemap.org) Positron as the fallback when Stadia refuses (quota) |
| Pedestrian routing + elevation              | [OpenRouteService](https://openrouteservice.org) `foot-walking`, proxied and cached through a Cloudflare Worker                                                                                                         |
| Geocoding (autocomplete)                    | [Photon](https://photon.komoot.io) (komoot.io)                                                                                                                                                                          |
| Geocoding (search / reverse)                | [Nominatim](https://nominatim.org) (OSM)                                                                                                                                                                                |
| Sun position                                | [SunCalc](https://github.com/mourner/suncalc)                                                                                                                                                                           |
| Building footprints & heights (Switzerland) | [swisstopo swissBUILDINGS3D 3.0](https://www.swisstopo.admin.ch/en/landscape-model-swissbuildings3d-3-0-beta), offline-converted nationwide, served via Cloudflare R2 + a bbox-lookup Worker (`swissbuildings-lookup/`) |
| Building footprints & heights (elsewhere)   | The `openmaptiles` vector tiles the basemap already loads, read in-memory (see [Buildings from the basemap tiles](#buildings-from-the-basemap-tiles)), falling back to [Overpass API](https://overpass-api.de) (OSM)    |
| Tree/forest footprints (everywhere)         | [Overpass API](https://overpass-api.de) (OSM), proxied and cached through a Cloudflare Worker                                                                                                                           |
| Weather (tab preselection)                  | [Open-Meteo](https://open-meteo.com) cloud cover / temperature forecast                                                                                                                                                 |
| Timezone resolution                         | `tz-lookup`                                                                                                                                                                                                             |
| Error monitoring                            | [Sentry](https://sentry.io) (`@sentry/astro`)                                                                                                                                                                           |
| Analytics                                   | [Umami](https://umami.is)                                                                                                                                                                                               |
| LLM-readable pages                          | [astro-mark-don](https://github.com/paultursuru/astro-mark-don), an Astro integration by the same author: a `.md` copy of every page at build time, plus `/llms.txt` with the rule for linking straight to a route    |


Nominatim, Photon, SunCalc, Overpass and Open-Meteo are free and require no API key. OpenRouteService requires a key, held server-side in the `ors-proxy` Worker and never exposed to the client.

---



## Project structure

```
meridian/
├── src/
│   ├── pages/
│   │   ├── index.astro          # French (default locale)
│   │   ├── about.astro / privacy.astro
│   │   └── {de,it,rm,en}/       # per-locale routes (index, about, privacy)
│   ├── layouts/
│   │   ├── AppLayout.astro      # main app shell: map, search panel, results drawer, script orchestration
│   │   ├── AboutLayout.astro
│   │   └── PrivacyLayout.astro
│   ├── components/
│   │   ├── AboutContent.astro
│   │   └── PrivacyContent.astro
│   ├── lib/
│   │   ├── analytics.js      # manual Umami pageview send (the tag runs with auto-pageview off)
│   │   ├── autocomplete.js   # address dropdown (Photon suggest, debounced)
│   │   ├── buildings.js      # building polygon parsing + bbox helper
│   │   ├── geocode.js        # Photon autocomplete + Nominatim geocode/reverse geocode
│   │   ├── helpers.js        # haversine, bearing, fmtDist, fmtDur
│   │   ├── i18n.ts           # translations (fr/de/it/rm/en)
│   │   ├── lastPosition.js   # localStorage cache of the last precise geolocation fix
│   │   ├── map.js            # Leaflet + MapLibre init, gradient route drawing, pins, locate-me control
│   │   ├── mapFit.js         # fitBounds padding + zoom guards, split out of map.js to stay testable
│   │   ├── overpass.js       # Overpass proxy fetch with retry/backoff
│   │   ├── preselect.js      # sunny/shady tab preselection (temperature or season heuristic)
│   │   ├── pwa.js            # install-prompt banner, standalone-mode detection, service worker registration
│   │   ├── routing.js        # ORS proxy fetch, alternative routes, dedup by geometry overlap
│   │   ├── loops.js          # Loops back to the start, near a given duration
│   │   ├── meeting.js        # Where two people can meet halfway, in the sun or the shade
│   │   ├── via.js            # Routes through a point on the way: two legs, paired
│   │   ├── season.js         # leaf-coverage fraction by date (deciduous vs evergreen)
│   │   ├── shadow.js         # per-segment shadow scoring (sun-ray vs polygon)
│   │   ├── share.js          # shareable-URL serialization (from/to/date/time query params)
│   │   ├── sun.js            # SunCalc wrapper -> {azDeg, altDeg} + memoized time sampler
│   │   ├── tileBuildings.js  # buildings read from the basemap's own vector tiles (non-Swiss routes)
│   │   ├── timezone.js       # IANA timezone lookup + wall-clock <-> UTC conversion
│   │   ├── trees.js          # tree footprint fetch + seasonal canopy shadow scoring
│   │   ├── tzCenters.js      # IANA timezone -> approximate [lat, lng], for the first-load map center
│   │   ├── ui.js             # status toast, tabs, swipeable results drawer
│   │   └── weather.js        # Open-Meteo cloud cover / temperature fetch
│   ├── llms.md               # body of /llms.txt: how an LLM builds a link to a route
│   └── styles/main.css
├── tests/                    # Vitest unit tests
├── ors-proxy/                # Cloudflare Worker: ORS API key + response cache (KV)
├── overpass-cache/           # Cloudflare Worker: Overpass response cache (KV)
├── swissbuildings-lookup/    # Cloudflare Worker: bbox lookup over the converted swisstopo data (R2)
├── swisstopo-etl/            # offline ETL: swisstopo FileGDB → app's building shape → R2 (see below)
├── docs/                     # product review notes
├── Dockerfile, nginx.conf             # production image (nginx + the static build)
├── config/deploy.yml, .kamal/         # Kamal deploy to the Infomaniak VPS
└── package.json
```

---



## Getting started

**Requires Node ≥ 22** (Astro 6 constraint). If you use nvm:

```sh
nvm install 22 && nvm use 22
```

```sh
cd meridian
npm install
npm run dev        # http://localhost:4321
```

```sh
npm run build      # production build → dist/
npm run preview    # preview the build locally
npm test           # run the Vitest suite
```

The Cloudflare Workers in `ors-proxy/`, `overpass-cache/` and `swissbuildings-lookup/` are separate deployables (each with its own `wrangler.toml`; the first two bind a KV namespace, `swissbuildings-lookup/` binds the `swissbuildings-tiles` R2 bucket instead); they are not part of the Astro build and only need redeploying when their own code changes.

Outside Switzerland, `overpass-cache` asks a keyed Overpass instance first, then falls back to `overpass-api.de`, which often refuses requests when saturated. The instance's full URL, key included, is the Worker secret `OVERPASS_KEYED_URL`. Without it, `overpass-api.de` serves alone.

The browser never calls `*.workers.dev` directly: `nginx.conf` relays `/api/route`, `/api/overpass` and `/api/buildings/` to the three Workers (Vite's dev proxy does the same locally), because some corporate web filters block `workers.dev` hosts while the site's own domain gets through. Since `swissbuildings-lookup` rate-limits per IP and every relayed request comes from the web server, nginx forwards the visitor's IP with a shared secret.

---



## Shadow model

The shadow cast by a building or tree of height `h` at solar altitude `α` extends in the direction opposite to the sun (azimuth + 180°) by `sLen = h / tan(α)` metres.

A route sample point is in shadow if the sun ray from that point toward the shadow tip crosses the building's ground-floor polygon or tree crown, tested with ray-casting (point-in-polygon) plus a segment-intersection check against every polygon edge. This is geometrically exact for flat-roofed buildings and correctly catches buildings that lie anywhere along the ray, not just exactly at the shadow-tip distance.

Trees add fractional shade on top of buildings: deciduous trees are weighted by a seasonal leaf-coverage fraction (bare in winter, full canopy May-September, shifted six months in the southern hemisphere), evergreen trees always score full shade.

The sun position itself is time-stepped: each segment is evaluated with the sun at the moment the walker is expected to reach it, derived from the route's own pace (`makeSunSampler` in `sun.js`, quantized to 60 s buckets and memoized). This costs a handful of extra SunCalc calls per route — the expensive polygon tests run exactly as often as with a fixed sun.

A conservative bounding-radius pre-filter (`|point - centroid| > sLen + radius`) skips buildings/trees that cannot possibly cast shadow on a given point, keeping per-route scoring fast even with hundreds of features.

---



## Geographic coverage

The app uses OSM-based services everywhere (Nominatim, Photon, ORS, Overpass), so it works for any city in the world, not just Switzerland. The core shadow model, sun position, and routing logic are fully geography-agnostic.

The initial map view adapts to the visitor's location: before any search, it centers on the browser's IANA timezone (`src/lib/tzCenters.js`), or on precise geolocation if that permission was already granted in an earlier visit — either way, silently, with no permission prompt shown to a first-time visitor.

The main variable across regions is **building height data quality**: OSM coverage is excellent in dense European cities but sparse elsewhere — Switzerland is now the one exception with authoritative, complete coverage (see [Swiss building-height data](#swiss-building-height-data) below). The table below shows the main limitations elsewhere and how they could be improved.

## Results drawer

After a route search, a bottom drawer slides up from the map edge. The drawer has two states:

- **Peeked (default):** the active tab and its sun/shade ratio bar are visible at a glance without covering the map.
- **Expanded:** drag the handle upward (or tap it) to reveal the full detail panel: distance, walking duration, elevation D+/D-, and the shaded vs. sunny distance split. Drag down or tap to collapse.

The displayed walking duration includes a **climb-time supplement** when the route goes uphill: roughly `+4 min per 100 m of ascent` (Naismith-style, counting ascent only, strong walkers feel little of it) is added to the flat-walking time before formatting, so the duration shown is a single all-in figure rather than a base time plus a separate breakout.

A share button copies (or opens the native share sheet for) a URL that encodes the search: start/end coordinates and labels plus the destination-local date/time, so a route can be bookmarked or sent to someone else.

The same URL opens a route from anywhere, an LLM included: `https://meridian-way.ch/?from=LAT,LNG&to=LAT,LNG&dt=YYYY-MM-DDTHH:MM&r=shady`. `from` and `to` are required and take coordinates (the app does not geocode them), `fromq`/`toq` are the labels shown in the fields, `dt` is local time at the destination (current time when absent) and `r` is `sunny` or `shady`. The full rule is in [/llms.txt](https://meridian-way.ch/llms.txt), written from [src/llms.md](src/llms.md).

The drawer is driven by touch/mouse drag events and snaps to either state with a CSS `transform` transition (no layout reflow).

A **time scrubber** sits just above the drawer once results are shown: dragging it re-scores every route ORS already returned for a different time of day (bounded to sunrise–sunset) and redraws the map and stats live. This is pure client-side re-scoring — buildings and trees are already fetched, so scrubbing makes zero new network calls.

---



## Progressive Web App

MeridianWay is installable (Add to Home Screen / Chrome's install prompt): a manifest (`public/site.webmanifest`) plus a minimal service worker (`public/service-worker.js`, registered from `pwa.js`) exist solely to satisfy the browser's installability requirements — there is no offline support or asset caching. A custom banner walks Android/Chrome users through the native `beforeinstallprompt` flow, and shows manual "Share → Add to Home Screen" instructions on iOS, where that event never fires.

Reopening the installed app tries to prefill the "start" field from the device's current position — a permission prompt here is expected, unlike the passive map-centering above. If geolocation is denied or unavailable, it falls back to the last known fix cached in `localStorage` (`src/lib/lastPosition.js`), so a relaunch still starts from somewhere useful rather than two empty fields.

---



## Known limitations


| Limitation                                                                  | Potential improvement                                                                                                                                                             |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OSM building heights are incomplete in many areas outside Switzerland       | Integrate authoritative 3D building datasets per country, the way Switzerland already got swissBUILDINGS3D (e.g. IGN BD TOPO for France, OS Building Height Attribute for the UK) |
| ORS `alternative_routes` is capped at 3 by the API                          | No workaround short of a different routing backend for more variety                                                                                                               |
| Route deduplication by geometry overlap may still merge or split edge cases | Tune the grid-cell resolution and overlap threshold in `routing.js`                                                                                                               |
| Flat-roof assumption                                                        | Extend to pitched roofs using OSM `roof:shape`                                                                                                                                    |
| ORS's built-in elevation has coarse horizontal resolution in some regions   | Use a higher-res DEM (e.g. swisstopo DHM25 for Switzerland) for accurate urban D+/D−                                                                                              |


---



## Buildings from the basemap tiles

Outside Switzerland, building footprints and heights are read straight out of
the vector basemap the map already loads, with Overpass kept only as the
fallback. The `openmaptiles` source behind the Stadia style carries a
`building` layer with footprint geometry, `height` and `levels`, already in
memory and queryable synchronously. The query itself costs no network round
trip: the only wait is the basemap finishing its own tile load, measured at
0.7s on a short route against the 11.2s median of the Overpass path.

OpenFreeMap, the basemap the map switches to when Stadia refuses its requests
(a 429 once the monthly quota is spent, see `src/lib/basemap.js`), serves the
same `openmaptiles` schema, so this path keeps working after the switch.

Those tiles only carry full-resolution buildings from zoom 14 up: measured on
Milano, a z13 tile holds 16% of the buildings its z14 children do, and a z12
tile none at all. A route short enough to fit on screen at z14 is framed once
and read in a single query. A longer one is read by walking the map along it:

- **the route is cut into fixed 0.005 degree cells** (roughly 400 x 550 m).
They are bookkeeping, not framing: they record which stretches have been
answered for, and never decide the zoom. Nothing depends on which way the
route runs, so there is no bounding-box geometry to get right.
- **the map is moved to a flat z14 centred on the first pending cell**, rather
than being made to frame it. Framing fills the screen with that one cell; a
flat z14 covers as much ground around it as the screen allows.
- **one move answers for every cell under the tiles it loaded.** A query returns 
whole tiles rather than just what is on screen, so the visible box is grown out 
to the z14 tile grid and every pending cell inside it is read from that same query. 
This is what keeps a cross-Paris route to 3 moves on a desktop and 5 on a phone, 
instead of one per cell.

Buildings are kept within a 150 m margin of each cell and deduplicated across
cells, since a building near a cell edge passes two filters and would
otherwise cast twice. The whole attempt is capped at 6s, and empty tiles or a
spent budget fall through to the Overpass path unchanged. A route too long for
the grid does not: its whole bounding box is too heavy to be worth fetching
(71 MiB and 75,000 buildings across Mississauga-Toronto), so the routes are drawn
right away without building shade, and the note says why.

Harvesting by tile extent rather than by visible box was checked against a
cell-by-cell crawl of the same route: the building counts differ by about 2%,
from footprints clipped differently at tile seams, but the shade score is
identical to 0.01 of a point at low, mid and high sun.

Two invariants the basemap terms depend on hold throughout: what is read is
used for the current render and discarded, never persisted or redistributed,
and it never feeds route generation, which stays OpenRouteService's.

---



## Swiss building-height data

OSM building-height coverage varies a lot by city — a real showcase route
through Lausanne only had real height data (vs. a generic fallback guess)
for 26% of buildings, well behind Paris (70%) or New York (84%, measured
2026-07-28; an earlier revision of this file cited 98%). For
Switzerland specifically, swisstopo publishes **swissBUILDINGS3D 3.0**, an
authoritative per-building 3D dataset with real geometry-derived heights for
every building — no fallback guessing needed. As of July 2026, MeridianWay
uses it for every route fully within Switzerland.

swisstopo doesn't expose a live per-bbox API the way Overpass does — it only
distributes bulk FileGDB archives — so this is a two-phase pipeline rather
than a drop-in API swap:

- **Offline ETL** (`swisstopo-etl/`, run once against the national
`SWISSBUILDINGS3D_3_0.gdb` archive, re-run roughly yearly as swisstopo
updates it): `build_national.py` loops over Switzerland's 3230 map-sheet
chunks (the same tiling swisstopo's own STAC API uses, deduplicated across
vintages), extracts each with GDAL (`ogr2ogr -spat`), reprojects LV95 →
WGS84, and collapses every building to exactly the `{ centroid, height, verts, radius }` shape `buildings.js` already produces for OSM data — so
the rest of the app (`scoreRoute`, `shadow.js`, the height-coverage hint)
needed zero changes. `collapse.py` holds the per-building conversion logic
(see `docs/collapse-py-explained.md` and `docs/build-national-py-explained.md`
for line-by-line walkthroughs). The full national run produced **2,667,844
buildings** across 3222 non-empty chunks, uploaded to a Cloudflare R2
bucket (`swissbuildings-tiles`).
- **Runtime lookup** (`swissbuildings-lookup/`, a Cloudflare Worker bound to
that R2 bucket): given a bbox, finds the overlapping chunks, fetches them
from R2, deduplicates buildings that fall in the slight overlap margin
between adjacent map sheets, and returns those inside the exact bbox —
same response shape Overpass-derived data already has downstream.
- **Anchored lookups** (`geocode.js`): an address is resolved against the
region the user is looking at, not against the whole planet. Both `geocode()`
and `suggest()` take a `near` anchor: the other endpoint once it resolves,
otherwise the map centre. Nominatim gets a 250 km `viewbox` around it and
returns 8 candidates, which are then ranked by
`importance - 0.15 * log10(km / 10)`. The distance term stops `Ouchy` from
resolving to a farm in Queensland; the importance term stops `Rome` from
resolving to the nearest lane of the same name. The box is a bias and never a
filter (no `bounded`, no `countrycodes`), because the app routes outside
Switzerland too.
- **Country detection** (`geocode.js`): `geocode()`/`suggest()`/
`reverseGeocode()` all resolve a `countryCode` alongside coordinates
(Nominatim `addressdetails=1`, Photon's `properties.countrycode`).
`fetchBuildings(bbox, { switzerland })` (`buildings.js`) calls
`swissbuildings-lookup` when both route endpoints resolve to `ch`; every
other route is unaffected, byte-for-byte the same Overpass path as before.

Data: [swissBUILDINGS3D 3.0](https://www.swisstopo.admin.ch/en/landscape-model-swissbuildings3d-3-0-beta), © [swisstopo](https://github.com/swisstopo) — Federal Office of Topography.

---



## License

[MIT](LICENSE) © Paul Lahana.

The app relies on third-party data and services under their own terms, notably
[OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL) and
[swissBUILDINGS3D 3.0](https://www.swisstopo.admin.ch/en/landscape-model-swissbuildings3d-3-0-beta)
(© swisstopo). The MIT license covers this repository's own code, not that data.