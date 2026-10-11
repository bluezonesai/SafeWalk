// Renders the "Crafting Constellations" visual from REAL route data (assets/data/lwhs-routes.json):
// intersections (maneuver points) become stars, pedestrian paths become lines, mapped crossings glow.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../assets/data/lwhs-routes.json'), 'utf8'));
const W = 1920, H = 1080;

function decode(str, precision = 6) {
  const f = Math.pow(10, precision); let i = 0, lat = 0, lng = 0; const out = [];
  while (i < str.length) {
    let shift = 0, res = 0, b;
    do { b = str.charCodeAt(i++) - 63; res |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    lat += res & 1 ? ~(res >> 1) : res >> 1; shift = 0; res = 0;
    do { b = str.charCodeAt(i++) - 63; res |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    lng += res & 1 ? ~(res >> 1) : res >> 1;
    out.push([lat / f, lng / f]);
  }
  return out;
}

const routes = data.routes.map((r) => ({ ...r, pts: decode(r.shape) }));
const all = routes.flatMap((r) => r.pts);
const lats = all.map((p) => p[0]), lngs = all.map((p) => p[1]);
const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
const cosLat = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
const spanX = (maxLng - minLng) * cosLat, spanY = maxLat - minLat;
const pad = 90, LEFT = 700; // left area is reserved for slide text
const scale = Math.min((W - LEFT - 2 * pad) / spanX, (H - 2 * pad) / spanY);
const offX = LEFT + (W - LEFT - spanX * scale) / 2, offY = (H - spanY * scale) / 2;
const px = ([lat, lng]) => [offX + (lng - minLng) * cosLat * scale, H - (offY + (lat - minLat) * scale)];

const LIGHT = process.argv.includes('--light');
// Dark palette (original) vs. light palette matching the web app (src/index.css).
const NAVY = LIGHT ? 'F4F6FA' : '0B1220', TEAL = LIGHT ? '1D4ED8' : '2DD4BF', MINT = LIGHT ? '22C55E' : '86EFAC', WHITE = LIGHT ? '0F172A' : 'FFFFFF', ORANGE = LIGHT ? 'EA580C' : 'F97316';
const BG_INNER = LIGHT ? 'FFFFFF' : '15213B', DUST = LIGHT ? '94A3B8' : 'FFFFFF';
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>
  <radialGradient id="bg" cx="50%" cy="45%" r="75%"><stop offset="0%" stop-color="#${BG_INNER}"/><stop offset="100%" stop-color="#${NAVY}"/></radialGradient>
  <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <filter id="softglow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
</defs>
<rect width="${W}" height="${H}" fill="url(#bg)"/>`;
// faint background "stars" (deterministic pseudo-random)
let seed = 7; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
for (let i = 0; i < 160; i++) svg += `<circle cx="${(rnd() * W).toFixed(1)}" cy="${(rnd() * H).toFixed(1)}" r="${(0.6 + rnd() * 1.2).toFixed(1)}" fill="#${DUST}" opacity="${(0.15 + rnd() * 0.35).toFixed(2)}"/>`;
// paths
for (const r of routes) {
  const d = r.pts.map((p, i) => (i ? 'L' : 'M') + px(p).map((v) => v.toFixed(1)).join(' ')).join(' ');
  svg += `<path d="${d}" fill="none" stroke="#${TEAL}" stroke-opacity="${r.alt ? 0.35 : 0.6}" stroke-width="${r.alt ? 2 : 3}" stroke-linejoin="round" stroke-linecap="round"/>`;
}
// crossings glow (mint)
const crossings = [];
for (const r of routes) for (const e of r.edges) if (e.use === 'pedestrian_crossing') {
  const seg = r.pts.slice(e.b, e.e + 1);
  if (seg.length < 2) continue;
  const d = seg.map((p, i) => (i ? 'L' : 'M') + px(p).map((v) => v.toFixed(1)).join(' ')).join(' ');
  svg += `<path d="${d}" fill="none" stroke="#${MINT}" stroke-width="7" stroke-linecap="round" filter="url(#softglow)"/>`;
  crossings.push(px(seg[Math.floor(seg.length / 2)]));
}
// stars at intersections (maneuver points), de-duplicated
const stars = new Map();
for (const r of routes) for (const i of r.maneuver_indices) { const p = px(r.pts[i]); const k = `${Math.round(p[0] / 6)},${Math.round(p[1] / 6)}`; stars.set(k, p); }
for (const [, [x, y]] of stars) {
  svg += LIGHT
    ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="9" fill="#${TEAL}" opacity="0.15"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.8" fill="#${WHITE}" stroke="#FFFFFF" stroke-width="1.5"/>`
    : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="9" fill="#${WHITE}" opacity="0.18"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.6" fill="#${WHITE}" filter="url(#glow)"/>`;
}
// destination stars
const seen = new Set();
for (const r of routes) { if (seen.has(r.dest)) continue; seen.add(r.dest); const [x, y] = px(r.pts[r.pts.length - 1]); svg += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7" fill="#${TEAL}" filter="url(#glow)"/>`; }
// origin: Lick-Wilmerding
const [ox, oy] = px([data.origin.lat, data.origin.lng]);
svg += `<circle cx="${ox.toFixed(1)}" cy="${oy.toFixed(1)}" r="26" fill="#${ORANGE}" opacity="0.25"/><circle cx="${ox.toFixed(1)}" cy="${oy.toFixed(1)}" r="11" fill="#${ORANGE}" filter="url(#glow)"/>`;
svg += `</svg>`;

const out = path.join(__dirname, LIGHT ? '../assets/generated/constellation-light.png' : '../assets/generated/constellation.png');
fs.writeFileSync(path.join(__dirname, '../assets/generated/constellation-stats.json'), JSON.stringify({ routes: routes.length, intersections: stars.size, crossingSegments: crossings.length, fetched: data.fetched }));
sharp(Buffer.from(svg)).png().toFile(out).then(() => {
  console.log(`wrote ${out}: ${routes.length} real routes, ${stars.size} intersections, ${crossings.length} mapped crossing segments`);
});
