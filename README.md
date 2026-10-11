# SafeWalk

Pedestrian-first walking navigation for San Francisco, built on real OpenStreetMap data and a real
open-source routing engine (Valhalla). The initial map focus is Lick-Wilmerding High School
(755 Ocean Ave), but routing works city-wide.

**Zero recurring cost. No API keys. No AI model.** Every service used is free and public.

## What it does

- Real San Francisco map (OpenStreetMap tiles, Leaflet) with click-to-set start/destination,
  draggable markers, and Nominatim address search bounded to SF.
- Real pedestrian routes from Valhalla's pedestrian costing, with up to two alternatives.
- **Safety-vs-time slider** that genuinely changes the routing engine's pedestrian costing
  (sidewalk/footway preference, alley/driveway penalties, step penalty, lighting preference)
  *and* how the returned alternatives are ranked.
- **Pedestrian instruction layer** built from per-edge map attributes: separate "cross at the
  mapped pedestrian crossing" steps, steps/stairs, mapped sidewalks vs. footways, and
  sidewalk-side instructions only when they can be derived reliably.
- **Infrastructure score (0–100) + data-confidence (%)** with the formula shown in the UI.
  Unknown data never counts as safe.
- **Live walk mode**: continuous GPS with accuracy ring and heading, your position snapped onto
  the route, a live "In 40 m: cross Ocean Avenue" strip with distance counting down, ETA from
  your measured pace, spoken sidewalk and crossing cues (on-device Web Speech), and automatic
  reroute from where you actually are after three off-route fixes. The GPS trace never leaves the
  device; only start and end points go to the routing service.
- **Sidewalk guidance layer**: solid green on separately mapped sidewalks/paths (exact position),
  dashed green offset to the known side of a street (approximate, 4.5 m from centreline), dotted
  on both sides when both are mapped, plain blue when the sidewalk position is unknown.
- Streets / **Satellite** basemap toggle; navigation mode zooms into each step.
- **Photo spots along the way**: viewpoints, artwork, murals, parks, landmarks and fountains
  mapped in OpenStreetMap within 120 m of the route, listed with distance along the route,
  shown as camera markers on the map, and surfaced in navigation when you reach one.
- Data-quality overlay colouring the route by segment category; explicit "Data limitations" panel.
- **Simulated closures (demo)**: place up to five markers on the map; the engine excludes the
  walking network near them and re-routes. Clearly labelled as simulated, never real closures.
- Honest failure: routing errors show a message and keep the map; nothing is faked.

## Run it

```bash
npm install
npm run dev          # http://localhost:5173
npm run check        # lint + unit tests + production build
npm run test:live    # optional: hits the public Valhalla instance with real SF routes
```

Shareable URLs: `/?from=37.7222,-122.4490&to=37.7331,-122.4338&safety=80&steps=avoid&go=1`.

## Architecture (short)

| Layer | Where | Notes |
|---|---|---|
| Routing adapter | `src/routing.ts` | `RoutingProvider` interface; `ValhallaProvider` implementation. Swap for a local Valhalla by setting `VITE_VALHALLA_URL`. |
| Slider → costing | `src/routing.ts` | Linear interpolation between documented FASTEST and SAFEST option sets. |
| Edge attributes | Valhalla `/trace_attributes` | use (sidewalk/footway/crossing/steps/road…), sidewalk flag, road class, OSM way id. |
| OSM enrichment | `src/data.ts` | Best-effort Overpass query for way tags (crossing markings, `sidewalk=*`) and road geometry. App works without it. |
| Scoring | `src/analysis.ts` | `SCORING_CONFIG` – every number is a policy choice, documented. |
| Instructions | `src/analysis.ts` | Chunks edges into walk/cross/steps, merges tiny maneuvers. |
| Side of street | `src/geo.ts` | Two methods, both geometry-verified; see `docs/ARCHITECTURE.md`. |
| Route choice | `src/analysis.ts` | cost = (1−w)·timeRatio + w·(1−score/100). |
| UI | `src/components/` (Map, Panel, Nav), `src/App.tsx` | React + Leaflet, desktop sidebar / mobile bottom panel. |

Full details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Data sources and usage policies

- **Map tiles (Streets):** `tile.openstreetmap.org` – OSMF tile usage policy permits light use
  with attribution; the app never bulk-downloads tiles. Override with `VITE_TILE_URL`.
- **Satellite:** Esri World Imagery + Esri World Transportation reference labels. Free with
  attribution for light use, no key. Native zoom 19, upscaled to 20.
- **Routing:** `valhalla1.openstreetmap.de` (FOSSGIS e.V.). Public, key-less, intended for light
  non-commercial use. Requests are only made on explicit user action (plus a debounced
  recalculation when the slider changes). Point at your own Valhalla for heavier use.
- **Geocoding:** Nominatim (`nominatim.openstreetmap.org`). Search only on submit (no
  autocomplete), throttled to 1 request/second, cached in memory and localStorage.
- **OSM tags and photo spots:** Overpass API (three public mirrors, two retry rounds, cached in
  localStorage). Optional; the mirrors shed load with intermittent 500s. When unavailable the UI
  says so and offers "Try again". During `npm run dev`/`preview`, Vite proxies these requests
  (`/api/overpass/*`) so the browser never sees opaque CORS failures from error pages.

## Limitations (honest list)

- Valhalla routes along street centrelines where sidewalks are not mapped as separate ways.
  In that case the app reports sidewalk presence from map tags and never pretends to know
  which exact kerb you are on unless it can derive it (see ARCHITECTURE).
- The routing engine's own `sidewalk` flag is **not** relative to travel direction (verified on
  Moraga St). It is used only to say "a sidewalk exists on one side"; left/right is derived from
  OSM tags + way direction only when Overpass data is available.
- Crossing markings (marked / signalized / unmarked) are known only when Overpass responds.
- Valhalla does not always return alternates; the UI states when only one route exists.
- No hazard reports are shown because no verified source is integrated.
- Only the area around Lick-Wilmerding, Glen Park, Golden Gate Park→Ocean Beach, and a
  cross-city route to the Ferry Building were validated by hand (see `src/validation/`).
  The whole city is routable, not verified.

## License / attribution

Map data © OpenStreetMap contributors (ODbL). Routing by Valhalla. Code in this repository is
provided as-is for the hackathon.
