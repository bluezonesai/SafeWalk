# SafeWalk brand & slideshow kit

## Colour scheme (from `src/index.css`)

| Role | Hex | Use |
|---|---|---|
| Primary / route blue | `#1D4ED8` | buttons, selected route line, slider, active states |
| Primary hover | `#1E40AF` | button hover |
| Primary soft | `#DBEAFE` | chips, secondary buttons, step icons |
| Ink (text) | `#0F172A` | headings and body text |
| Muted text | `#64748B` | captions, labels |
| Border | `#E2E8F0` | dividers, cards |
| Background | `#F4F6FA` | page background |
| Panel | `#FFFFFF` | sidebar and cards |
| Walk-here green | `#22C55E` | "mapped sidewalk / path: walk here" line, origin marker (`#15803D`) |
| Side-of-street green | `#4ADE80` | dashed approximate sidewalk line |
| Both-sides green | `#86EFAC` | dotted lines on both sides |
| Current-step orange | `#F97316` | highlighted step on the map, destination marker (`#EA580C`) |
| Crossing teal | `#0E7490` | navigation card for crossing steps |
| Steps purple | `#7E22CE` | navigation card for stairs |
| Success | `#15803D` on `#DCFCE7` | "Recommended" badge, arrival card |
| Warning | `#B45309` on `#FEF3C7` | data limitations panel, "updating" badge |
| Error | `#B91C1C` on `#FEE2E2` | routing errors |

Data-quality overlay (route colouring by segment category): mapped sidewalk `#15803D`, footway
`#22C55E`, marked crossing `#2563EB`, crossing unknown `#7DD3FC`, unmarked crossing `#F59E0B`,
steps `#A855F7`, street with sidewalks both sides `#86EFAC`, one side `#BEF264`, no sidewalk
`#DC2626`, unknown `#9CA3AF`, service/alley `#FB923C`.

Typography: Inter / system sans-serif. Corner radius 12 px (cards), 10 px (buttons), pill badges.
Logo mark: blue rounded square, white curved route, green origin dot, orange destination dot
(`public/favicon.svg`, exported at `docs/screenshots/logo-512.png`).

## Suggested slide palette

- Background: white `#FFFFFF` or `#F4F6FA`; dark alternative `#0F172A`.
- Headline text: `#0F172A` (on light) / `#FFFFFF` (on dark).
- Accent: `#1D4ED8`; secondary accent: `#22C55E`; highlight: `#F97316`.
- Keep green = "pedestrian infrastructure", blue = "route", orange = "you are here / current step".

## Images in `docs/screenshots/`

| File | What it shows |
|---|---|
| `01-desktop-streets.png` | Full app, three real alternatives, score/confidence cards (OSM streets) |
| `02-desktop-satellite.png` | Same route on satellite imagery with the green walk-here line on real park paths |
| `03-navigation-satellite-step.png` | Navigation mode zoomed into one step, current step in orange |
| `04-map-only-satellite.png` | Map-only hero shot, LWHS → Glen Park, panel hidden |
| `05-mobile.png` | Phone layout (390×844) |
| `06-nav-streets.png` | Navigation view with data-quality overlay on streets basemap |
| `07-photo-spots.png` | Photo spots panel (sculpture, Balboa Park, mural, Six Degrees) on the LWHS → Glen Park route |
| `08-nav-photo-spot.png` | Navigation step with "Cross Ocean Avenue" and a "Photo spot coming up" call-out |
| `09-before-closure.png` / `10-after-closure.png` | Route before and after a simulated closure marker |
| `11-live-navigation.png` | Live walk mode with GPS fix snapped to the route (emulated position) |
| `12-off-route.png` | Off-route state with auto-reroute notice (emulated position) |
| `logo-512.png` | Logo mark |

The finished pitch deck lives in `presentation/` (see its README).

Regenerate any shot with the headless-Chrome script described in HANDOFF.md.
