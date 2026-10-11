# ROADMAP

## Completed
- [x] Vite + React + TypeScript + Leaflet scaffold, lint, unit tests, production build
- [x] Replaceable routing adapter; Valhalla public instance with alternates
- [x] Per-edge attributes via trace_attributes; snapping guard against far-away points
- [x] Slider → pedestrian costing (verified to change routes) + route ranking formula
- [x] Infrastructure score + data confidence with UI explanation
- [x] Pedestrian instruction layer: crossings, steps, sidewalk notes, tiny-maneuver merging
- [x] Side-of-street: parallel-road geometry (separate sidewalks) and OSM tag + way direction
      (centreline streets); engine flag verified NOT travel-relative and no longer trusted alone
- [x] Overpass enrichment (best-effort, multi-mirror failover) for crossing markings / sidewalk tags
- [x] Nominatim search (policy-compliant), click-to-pick, draggable markers, LWHS quick buttons
- [x] Route cards, rationale, limitations panel, data-quality overlay with legend
- [x] Navigation view with geolocation (permission handling, off-route notice)
- [x] Responsive layout (desktop sidebar / mobile bottom panel), shareable URL state
- [x] Live validation suite (7 real SF routes)
- [x] Satellite basemap (Esri imagery + transportation labels), navigation step zoom
- [x] Sidewalk guidance layer (exact on mapped sidewalks, offset on known side)
- [x] Overpass localStorage cache; "Cross <street>" naming from road geometry
- [x] Photo spots along the route (OSM tourism/historic/park tags), map markers, nav call-outs
- [x] Overpass: shared client with two retry rounds, way-id-0 filter, Vite dev proxy, Try again
- [x] Simulated closures (demo): map markers → Valhalla exclude_locations, rationale line, URL state
- [x] Live walk mode: GPS projection on route, live distances/ETA, voice cues, auto-reroute, locate button
- [x] Hackathon pitch deck (presentation/): 10 slides, notes, PDF + PNG previews, reproducible generator

## Current priorities
1. Overpass reliability: localStorage cache is in; still consider pre-fetching tags for the
   LWHS area at build time (static JSON committed to the repo, clearly dated) so a fresh browser
   gets crossing markings and side-of-street immediately.
2. More side-of-street coverage: when Overpass is up, verify method B on Moraga St / Lomita Ave
   end-to-end in the UI and add those as live tests.
3. Side-of-street coverage: Ocean Ave and most streets near LWHS have no `sidewalk=*` tag in
   OSM, so guidance there stays blue. Options: contribute tags to OSM, or import SF's open
   sidewalk dataset (DataSF) as a verifiable local layer.

## Outstanding / nice to have
- Self-hosted Valhalla docker-compose for unlimited use (documented env var already exists)
- Elevation-aware "avoid hills" toggle (Valhalla `use_hills` already wired)
- Curb ramp (`kerb=lowered`) detection from Overpass node data for an accessibility mode
- Keyboard shortcuts and screen-reader pass on the instruction list
- Component tests (jsdom) for the panel; currently covered by headless-Chrome manual checks

## Known issues
- Public Overpass mirrors are frequently overloaded; the UI degrades honestly but loses
  crossing-marking detail and side-of-street for centreline streets.
- Long routes (10 km+) produce 100+ instructions; consider collapsing repeated
  "continue on the pedestrian path / cross" pairs.
- Valhalla sometimes returns zero alternates (observed on the cross-city route); UI states it.
