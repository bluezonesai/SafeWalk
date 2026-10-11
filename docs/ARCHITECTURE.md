# SafeWalk architecture

## 1. Routing design

```
UI (React) ──▶ useRoutePlanner ──▶ RoutingProvider.route()         (Valhalla /route, alternates=2)
                     │            ──▶ RoutingProvider.edgeAttributes() (Valhalla /trace_attributes)
                     │            ──▶ fetchOverpassEnrichment()       (optional, best-effort)
                     ▼
              analyzeRoute()  = classifyEdge ▸ scoreRoute ▸ buildInstructions ▸ buildSpans
                     ▼
              compareRoutes() = pick recommended route for slider value w
```

- `RoutingProvider` (`src/routing.ts`) is the only contract the UI and analysis depend
  on. `ValhallaProvider` is the sole implementation today. A self-hosted Valhalla (Docker image
  `ghcr.io/gis-ops/docker-valhalla` with a California extract) is a drop-in via `VITE_VALHALLA_URL`.
- `/route` is called with `costing: pedestrian`, `alternates: 2`, and `search_cutoff: 250 m` on
  each location. After the response we re-check that the route's first/last point is within
  250 m of the request; otherwise a `RoutingError` is raised. (The public server was observed
  snapping a point in the ocean to Marin, 20 km away, and returning a 60 km "route".)
- `/trace_attributes` with `shape_match: edge_walk` on the route's own encoded shape returns the
  exact edges traversed with `use`, `sidewalk`, `road_class`, `way_id`, shape indices. If it fails
  we retry with `map_snap`, then give up and return `null` → the UI shows road-level directions
  with an explicit limitation. We never synthesise attributes.
- Two-phase rendering: routes + engine attributes render immediately; Overpass enrichment
  (if it arrives) re-runs the analysis and updates the panel.

### Slider → Valhalla pedestrian costing (`src/routing.ts`)

Linear interpolation on w ∈ [0,1]:

| option | w = 0 (fastest) | w = 1 (safety) | effect |
|---|---|---|---|
| walkway_factor | 1.0 | 0.4 | <1 makes footways cheaper |
| sidewalk_factor | 1.0 | 0.4 | <1 makes streets with sidewalks cheaper |
| alley_factor | 1.0 | 5.0 | avoid alleys |
| driveway_factor | 2.0 | 8.0 | avoid driveways |
| step_penalty (s) | 0 | 90 | 1000 when "Avoid stairs" is on |
| use_lit | 0 | 1.0 | prefer lit ways |
| use_living_streets | 0.5 | 0.8 | |
| use_tracks | 0.5 | 0.2 | |
| use_hills | 0.5 | 0.3 | |
| shortest | true | – | w = 0 only |

Verified live: LWHS → Glen Park BART, w=0 gives 2005 m / score 42; w=1 gives 2092 m / score 78
(different geometry).

### Route selection (`src/analysis.ts`)

`cost = (1 − w) · (duration / fastestDuration) + w · (1 − score / 100)`; lowest wins. A route
without a score counts as 50 and the rationale says so. With one route the UI states that no
comparison was possible.

## 2. Infrastructure score and confidence (`src/analysis.ts`)

Each edge gets a *quality* q ∈ [0,1] and a *knowledge* flag from `SCORING_CONFIG.quality`:

| category | q | known? |
|---|---|---|
| separately mapped sidewalk (`use=sidewalk`) | 1.00 | yes |
| footway / pedestrian street | 0.95 | yes |
| path | 0.80 | yes |
| crossing, signalized / marked (OSM tag) | 0.95 / 0.90 | yes |
| crossing, markings unknown | 0.70 | only if OSM tags loaded |
| crossing, unmarked (OSM tag) | 0.50 | yes |
| steps | 0.70 (0.10 if avoiding) | yes |
| street, sidewalks both sides | 0.90 | yes |
| street, sidewalk mapped separately (`sidewalk=separate`) | 0.85 | yes |
| street, sidewalk one side | 0.75 | yes |
| living street | 0.75 | yes |
| street, **no sidewalk info** (residential / arterial) | 0.40 / 0.25 | **no** |
| street, OSM `sidewalk=no` (residential / arterial) | 0.30 / 0.10 | yes |
| service road / driveway / parking aisle / alley | 0.5 / 0.4 / 0.4 / 0.3 | yes |

`score = clamp(100 · Σ q·len / Σ len − penalties, 0, 100)` with penalties of 2 points per
unmarked crossing, 1 per unknown-marking crossing, 10 per flight of steps when avoiding steps,
capped at 25. `confidence = 100 · known_len / total_len`.

Design rules: the score is an *estimate of mapped infrastructure*, never a probability of safety;
unknown segments get a low q **and** reduce confidence, so missing data can neither inflate the
score nor hide. All constants are in one object and shown in the UI ("How is this computed?").

## 3. Data provenance

| Fact shown | Source | When unavailable |
|---|---|---|
| route geometry, time, distance, maneuvers | Valhalla `/route` | error shown, map kept |
| edge `use`, engine sidewalk flag, road class, way id | Valhalla `/trace_attributes` | road-level directions + limitation |
| crossing markings, `sidewalk=*`, `step_count`, way node order | Overpass (`way(id:…); out tags geom`) | "unknown", not "safe"; side-of-street withheld |
| road centrelines for side-of-street geometry | Overpass bbox query (skipped if bbox > 6 km²) | side-of-street withheld |
| place search | Nominatim | error message |
| hazard reports | none integrated | never displayed |

Valhalla `use` values mapped: `sidewalk`, `footway`, `pedestrian`, `path`, `pedestrian_crossing`,
`steps`, `living_street`, `alley`, `driveway`, `parking_aisle`, `service_road`, `culdesac`,
`cycleway`, `track`, `road`/`ramp`/`turn_channel`; anything else → "other" and unknown.

## 4. Sidewalk-side instruction logic (`src/geo.ts`)

Two independent methods; if neither applies the instruction says the side is unavailable.

### A. Separately mapped sidewalk edge (`use=sidewalk`) – parallel-road geometry

1. Project the sidewalk edge and candidate roads (Overpass bbox roads) into a local metre grid.
2. For each road find the closest point on its centreline to the sidewalk midpoint.
   Reject if farther than 30 m or if the road axis deviates more than 25° from the sidewalk's
   travel direction.
3. Prefer a road whose name matches the sidewalk's name; a named sidewalk with no name match
   is **refused** (no guess).
4. Orient the road segment to the walker's travel direction, then
   `cross = d.x·v.y − d.y·v.x` with v = (sidewalk midpoint − foot point).
   `cross > 0` ⇒ sidewalk is on the **left**, else **right**.

Unit tests cover east/west of a N–S road in both travel directions, non-parallel roads,
distance limits, name mismatch and short edges.

### B. Street centreline edge with a one-sided sidewalk – OSM tag + way direction

Valhalla reports `edge.sidewalk ∈ {left,right,both,none}`. **Live verification** (Moraga St way
8917781, Lomita Ave 475457063, way 395804683): the flag is `right` when traversed in *either*
direction, i.e. it is tied to OSM node order, not the walker. Therefore the flag alone is only
used to say "a sidewalk exists on one side".

When Overpass data is present:
1. Read `sidewalk=left|right` (or `sidewalk:left/right`) – relative to OSM node order.
2. Find the OSM way segment nearest the edge midpoint, require it parallel (≤ 25°) and within 30 m.
3. If the walker's direction along the edge agrees with node order, keep the side; otherwise flip.
4. All edges in a chunk must agree, otherwise the side is withheld.

### Observed OSM reality around Lick-Wilmerding

Ocean Ave, San Jose Ave, and most streets nearby report `sidewalk=none` from the engine, which
in practice means "not tagged" rather than "no sidewalk". The app labels these *unknown* and
lowers confidence. Balboa Park's paths are mapped as footways with pedestrian crossings, which
is why routes there show explicit crossing steps.

### C. Drawing where to walk (`SidewalkGuidance` in `src/components/Map.tsx`)

- Instructions whose dominant category is `sidewalk` or `footway` are drawn solid green on the
  route geometry itself: Valhalla routed on the mapped sidewalk/path, so this is the exact position.
- Instructions on a street with a known one-sided sidewalk (method B) are drawn dashed green,
  offset `SIDEWALK_OFFSET_M` (4.5 m) to that side using `offsetPolyline` (direction-relative
  normal offset). The tooltip states that the position is approximate.
- Streets with sidewalks on both sides get thin dotted lines on both sides.
- Anything else stays plain blue, and the legend says "sidewalk position unknown".

### D. Crossing street names

`crossedStreetName` picks the named Overpass road within 12 m of the crossing midpoint whose
axis is ≥ 45° from the crossing direction, giving "Cross Ocean Avenue at the mapped pedestrian
crossing". Without Overpass data the generic wording is kept.

## 4b. Photo spots (`src/data.ts`)

One Overpass query per selected route: the route is subsampled to ≤ 60 points and used as an
`around:120` polyline for `tourism` (viewpoint, attraction, artwork, museum, gallery), named
`historic=*`, named parks/gardens (80 m), named peaks/beaches (240 m) and named fountains (80 m).
Each hit is positioned by its nearest route point (distance along the route + offset), features
farther than 240 m are dropped, and duplicates (same name and kind within 50 m) are merged.
Results are cached per route in memory and localStorage. The UI states that this is a list of
mapped places, not a quality rating, and distinguishes "lookup unavailable" from "none mapped".

## 4c. Simulated closures (demo)

Up to five user-placed points are sent as Valhalla `exclude_locations`, which removes the
nearest walkable edge(s) from the search. The UI labels them "simulated", the rationale states
how many were excluded, and they are encoded in the share URL (`closures=lat,lng;…`). No real
closure feed is integrated.

## 4d. Live navigation (`src/components/Nav.tsx`, `useLiveLocation` in `src/hooks.ts`)

- `watchPosition` with high accuracy; each fix carries accuracy, heading and speed. Pace is the
  median of the last ten plausible speeds (0.3–3 m/s), falling back to 1.4 m/s.
- The fix is projected onto the route polyline (`projectOnRoute`, true segment projection in a
  local metre grid) giving distance along the route and distance off it. Within 35 m counts as
  on-route; the current step is the last instruction whose start lies behind the walker.
- Live strip: distance to the next manoeuvre, remaining distance and ETA from pace. The map
  shows the raw fix (pulsing dot + heading arrow + accuracy circle) and the snapped point.
- Off-route for 3 consecutive fixes triggers a reroute from the live position (30 s cooldown,
  can be disabled; manual "Reroute now" always available).
- Voice cues use the browser's speech synthesis (on-device, free): each new step is spoken, and
  the next manoeuvre is pre-announced at 40 m with crossing type and sidewalk side when known.
- Privacy: the GPS trace is processed in the page only; routing requests contain start/end points.

## 5. Instruction generation (`src/analysis.ts`)

1. For each engine maneuver, collect the edges inside its shape-index range.
2. Split into consecutive chunks: walk / cross (`pedestrian_crossing`) / steps.
3. First walk chunk keeps the engine's turn text; crossings become "Cross at the mapped
   pedestrian crossing" with a detail line from OSM tags when known; later walk chunks become
   "Continue …".
4. Each walk chunk gets an infrastructure detail (sidewalk both sides / one side (+side if
   derivable) / none mapped / unknown) and an explicit `limitation` string when something is
   not derivable.
5. `mergeTiny` folds continue-chunks < 20 m and soft engine maneuvers < 15 m into the previous
   instruction; crossings, steps and arrival are never merged away.

## 6. Testing

- `npm test` – 66 unit tests (incl. polyline offset, crossing naming, photo spots, Overpass retry): scoring, costing, selection, instructions (incl. crossing chunks,
  merging, both side-of-street methods and the refusal cases), polyline codec, provider error
  mapping, snapping guard, URL state, enrichment.
- `npm run test:live` – 7 live tests against the public Valhalla instance (LWHS → Nantucket Ave,
  LWHS → Glen Park with w=0 vs w=1, Moraga St flag direction check, LWHS → Ferry Building,
  Golden Gate Park → Ocean Beach, ocean point rejection, Overpass enrichment when reachable).
