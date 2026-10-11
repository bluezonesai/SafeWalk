# RouteRescue pitch deck

`RouteRescue-pitch.pptx` is a 10-slide, editable PowerPoint deck for the hackathon pitch
("Crafting Constellations"), with speaker notes on every slide.

| File | What |
|---|---|
| `RouteRescue-pitch.pptx` | The deck (16:9, 13.33 × 7.5 in, app colour scheme, Calibri) |
| `preview/RouteRescue-pitch.pdf` | PDF export |
| `preview/slide-01.png … slide-10.png` | One image per slide |
| `scripts/build-deck.js` | PptxGenJS generator: every slide, every note |
| `scripts/constellation.js` | Renders slide 7's visual from real route data |
| `assets/data/lwhs-routes.json` | 19 real pedestrian routes from Lick-Wilmerding (Valhalla, fetched 2026-10-10) |
| `assets/generated/` | Constellation PNG, stats JSON, pre-cropped screenshots |
| `scripts/export-keynote.sh` | Re-renders PDF + PNG previews with Keynote (macOS) |

Screenshots come from `../docs/screenshots/` (real app captures, headless Chrome).

## Regenerate

```bash
cd presentation
npm install                      # pptxgenjs, sharp, react-icons
node scripts/constellation.js --light   # optional: rebuild the slide-7 visual from assets/data
node scripts/build-deck.js       # writes RouteRescue-pitch.pptx
./scripts/export-keynote.sh      # optional, macOS: refresh preview/ (PDF + PNGs)
```

To refresh the route data behind the constellation, re-run the fetch described in
`assets/data/lwhs-routes.json` (`source` field) or ask for a new pull; it needs network access.

## Accuracy rules baked into the deck

- Every figure is measured in this repo: 68 unit tests, 7 live validation routes, the fastest vs
  safety-focused comparison on the Glen Park route (scores 42 vs 78), and the constellation
  counts (routes, intersections, crossing segments) computed from `assets/data`.
- No user numbers, accident statistics, benchmarks, partnerships or testimonials appear.
- Slide 6 marks planned components with dashed outlines; everything solid is in the code.
- Slide 9's closure is labelled as a simulated demo marker on the slide and in the notes.
- "Typical point-to-point walking directions" on slide 8 is described generically; no competitor
  is named or characterised.

## Design

Same palette as the web app (`src/index.css`): page `F4F6FA`, white cards with `E2E8F0`
borders, ink text `0F172A`, body `334155`, muted `64748B`, primary blue `1D4ED8`, soft blue
`DBEAFE` icon circles, green `15803D` for infrastructure/safety, orange `F97316` for the current
step and the school. Theme colours are applied to the .pptx theme (`scripts/vendor/apply_theme.js`),
so they can be restyled in PowerPoint's Design › Variants. `node scripts/constellation.js --light`
renders the light constellation used on slides 7 and 10 (the dark variant is kept for reuse).
