# HANDOFF

_Last updated: 2026-10-10 (session 1, afternoon)._

## Exact state
- Source layout (after consolidation): `src/{types,config,geo,routing,analysis,data,hooks}.ts`, `src/App.tsx`, `src/components/{Map,Panel,Nav}.tsx`; tests in `src/__tests__/{geo,routing,analysis}.test.ts` + fixtures; live suite in `src/validation/`.
- Repo: `~/Developer/SafeWalk`, branch `main`, latest working commit `8e7b11d` (+ this HANDOFF touch-up).
- **No GitHub remote exists yet.** All work is committed locally. See "GitHub" below.
- Dev server: `npm run dev` → http://localhost:5173
- `npm run check` (lint + 70 unit tests + build) passes.
- Live walk mode added (ARCHITECTURE §4d); headless screenshots of it use Chrome DevTools geolocation emulation (GEO=lat,lng,acc env in the shot script).
- Photo spots feature added (see ARCHITECTURE §4b); Overpass client hardened (retry rounds, id-0 filter, dev proxy).
- Satellite basemap, sidewalk guidance layer, step zoom, Overpass cache, crossing names added; slideshow kit in docs/BRAND.md + docs/screenshots/.
- `npm run test:live` (7 live tests vs. public Valhalla) passed at the time of writing;
  the Overpass test logs "unreachable" when mirrors are down and still passes (by design).

## What works end-to-end (verified in headless Chrome, zero console errors)
- Open `/?from=37.7222,-122.4490&to=37.7281,-122.4410&safety=50&go=1` → three real routes,
  scores 83/82/70, crossing instructions, data-quality overlay, navigation view, mobile layout.
- Safety slider changes both costing and selection (live-verified on LWHS → Glen Park).
- Ocean point → clear error, no fake route (snapping guard).

## Commands run this session
```
npm create vite@latest SafeWalk -- --template react-ts
npm i leaflet react-leaflet; npm i -D @types/leaflet vitest @testing-library/react @testing-library/jest-dom jsdom
npm run check; LIVE=1 npx vitest run src/validation
```

## Key decisions (why)
- Valhalla FOSSGIS instance: only key-less public pedestrian router with alternates and
  per-edge attributes. OSRM demo has no foot profile; ORS needs a key.
- Engine `sidewalk` flag is NOT travel-relative (verified live on Moraga St). Never claim a
  side from it; see docs/ARCHITECTURE.md §4B.
- Unknown ≠ safe: unknown segments get low quality and reduce confidence.
- Overpass is optional; app must demo without it.

## UI check script (headless Chrome, no extension needed)
A DevTools-protocol driver lived in the session scratchpad (`shot.mjs`): launches
`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --headless=new --remote-debugging-port=9333`,
navigates to a `?from=&to=&go=1` URL, optionally evaluates a JS file, captures a PNG. Recreate
if needed; ~60 lines, uses Node's built-in WebSocket.

## Remaining bugs / rough edges
- Overpass mirrors shed load (intermittent HTTP 500 on identical queries; verified with curl,
  independent of User-Agent/Origin). Enrichment, side-of-street and photo spots then show as
  unavailable with a Try-again button. Not a code bug, but hurts the demo. See ROADMAP priority 1.
- Long routes produce many instructions.

## Presentation
`presentation/SafeWalk-pitch.pptx` (10 slides + notes), PDF and PNG previews in `presentation/preview/`,
generator `presentation/scripts/build-deck.js` (see presentation/README.md). Rendering uses Keynote via
AppleScript (`scripts/export-keynote.sh`); LibreOffice is not installed on this machine.

## Next concrete actions
1. Create the GitHub repo and push (user action or with explicit go-ahead):
   `gh repo create SafeWalk --private --source=. --push`
2. ROADMAP priority 1 (cache / pre-fetched OSM tags for the LWHS area).
3. ROADMAP priority 3 (name the street being crossed).

## Git identity
Repo-local `user.name=bluezonesai`, `user.email=223541734+bluezonesai@users.noreply.github.com`
(the account `gh auth status` reports). No bot or AI identity is used anywhere.
