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

## Current priorities
1. Overpass reliability: add a small cache keyed by way id in localStorage so repeated demos
   don't depend on the mirrors; consider pre-fetching tags for the LWHS area at build time
   (static JSON committed to the repo, clearly dated).
2. More side-of-street coverage: when Overpass is up, verify method B on Moraga St / Lomita Ave
   end-to-end in the UI and add those as live tests.
3. Crossing naming: use `node.intersecting_edge.names` from trace_attributes to say
   "Cross Ocean Avenue" instead of "Cross at the mapped pedestrian crossing".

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
