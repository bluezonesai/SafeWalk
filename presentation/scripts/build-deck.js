/* SafeWalk hackathon pitch deck generator.
 * Run: node scripts/build-deck.js   -> SafeWalk-pitch.pptx
 * Every number on a slide is either measured in this repo (tests, live validation) or derived
 * from real route data in assets/data; see presentation/README.md.
 */
const path = require('path');
const fs = require('fs');
const pptxgen = require('pptxgenjs');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const sharp = require('sharp');
const Icons = require('react-icons/fi');
const { applyTheme } = require('./vendor/apply_theme.js');

const ROOT = path.join(__dirname, '..');
const SHOTS = path.join(ROOT, '..', 'docs', 'screenshots');
const GEN = path.join(ROOT, 'assets', 'generated');
const OUT = path.join(ROOT, 'SafeWalk-pitch.pptx');
const constellationStats = JSON.parse(fs.readFileSync(path.join(GEN, 'constellation-stats.json'), 'utf8'));

/** Same palette as the web app (src/index.css): light page, white cards, ink text, primary blue. */
const THEME = {
  name: 'SafeWalk',
  headFontFace: 'Calibri',
  bodyFontFace: 'Calibri',
  colors: {
    dk1: '0F172A', lt1: 'FFFFFF', dk2: '334155', lt2: 'F4F6FA',
    accent1: '1D4ED8', accent2: '15803D', accent3: 'F97316', accent4: 'DBEAFE', accent5: '64748B', accent6: 'E2E8F0',
    hlink: '1D4ED8', folHlink: '15803D',
  },
};

/** Pre-crop a screenshot to an exact aspect ratio (Keynote ignores OOXML srcRect crops). */
async function crop(file, box, outName) {
  const dir = path.join(GEN, 'crops'); fs.mkdirSync(dir, { recursive: true });
  const out = path.join(dir, outName);
  await sharp(path.join(SHOTS, file)).extract({ left: box.x, top: box.y, width: box.w, height: box.h }).png().toFile(out);
  return out;
}

async function iconPng(name, hex, size = 256) {
  const Comp = Icons[name];
  const svg = renderToStaticMarkup(React.createElement(Comp, { color: `#${hex}`, size }));
  const buf = await sharp(Buffer.from(svg)).png().toBuffer();
  return 'image/png;base64,' + buf.toString('base64');
}

async function main() {
  const pres = new pptxgen();
  pres.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5
  pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
  pres.title = 'SafeWalk: pedestrian-first navigation for San Francisco';
  pres.author = 'SafeWalk team';
  const C = pres.SchemeColor;
  // Semantic names kept from the original dark build; values now follow the app's light palette.
  const NAVY = C.background2; // page background F4F6FA
  const WHITE = C.text1; // heading/ink text 0F172A
  const ICE = C.text2; // body text 334155
  const TEAL = C.accent1; // primary blue 1D4ED8
  const MINT = C.accent2; // green 15803D
  const ORANGE = C.accent3; // F97316
  const CARD = C.background1; // white cards
  const MUTED = C.accent5; // 64748B
  const SOFT = C.accent4; // DBEAFE soft blue (icon circles)
  const BORDER = C.accent6; // E2E8F0
  const ONCOLOR = C.background1; // white text on blue/orange fills

  const footer = { text: { text: 'SafeWalk  ·  Crafting Constellations', options: { x: 0.6, y: 7.02, w: 6, h: 0.3, fontSize: 10, color: MUTED, margin: 0, isTextBox: true } } };
  pres.defineSlideMaster({
    title: 'DARK',
    background: { color: NAVY },
    objects: [footer, { placeholder: { options: { name: 'title', type: 'title', x: 0.6, y: 0.4, w: 12.1, h: 0.8, fontSize: 32, bold: true, color: WHITE, margin: 0, valign: 'middle' }, text: '' } }],
    slideNumber: { x: 12.3, y: 7.02, w: 0.5, h: 0.3, fontSize: 10, color: MUTED },
  });
  pres.defineSlideMaster({ title: 'DARK_FULL', background: { color: NAVY }, objects: [footer], slideNumber: { x: 12.3, y: 7.02, w: 0.5, h: 0.3, fontSize: 10, color: MUTED } });

  const ic = {};
  for (const k of ['FiMap', 'FiAlertTriangle', 'FiLayers', 'FiHelpCircle', 'FiSliders', 'FiCpu', 'FiNavigation', 'FiEye', 'FiCheckCircle', 'FiPlay', 'FiDatabase', 'FiGitMerge', 'FiShield', 'FiUsers', 'FiStar']) ic[k] = await iconPng(k, THEME.colors.accent1);

  const iconCircle = (slide, name, x, y, d = 0.6, fill = SOFT) => {
    slide.addShape(pres.ShapeType.ellipse, { x, y, w: d, h: d, fill: { color: fill }, line: { color: fill, width: 0 } });
    slide.addImage({ data: ic[name], x: x + d * 0.22, y: y + d * 0.22, w: d * 0.56, h: d * 0.56 });
  };
  const card = (slide, x, y, w, h) => slide.addShape(pres.ShapeType.roundRect, { x, y, w, h, rectRadius: 0.12, fill: { color: CARD }, line: { color: BORDER, width: 0.75 }, shadow: { type: 'outer', color: '0F172A', blur: 10, offset: 2, angle: 90, opacity: 0.08 } });
  const T = (slide, text, o) => slide.addText(text, { isTextBox: true, margin: 0, fontSize: 14, color: ICE, ...o });

  pres.addSection({ title: 'Pitch' });

  // ---------- Slide 1: Title ----------
  {
    const s = pres.addSlide({ masterName: 'DARK_FULL', sectionTitle: 'Pitch' });
    s.addImage({ path: await crop('04-map-only-satellite.png', { x: 300, y: 62, w: 768, h: 808 }, 's1-hero.png'), x: 6.2, y: 0, w: 7.13, h: 7.5 });
    T(s, 'SafeWalk', { x: 0.7, y: 1.5, w: 5.4, h: 0.6, fontSize: 20, color: TEAL, bold: true, charSpacing: 4 });
    T(s, 'A safer way to navigate every street.', { x: 0.7, y: 2.2, w: 5.5, h: 2.0, fontSize: 44, bold: true, color: WHITE, valign: 'top' });
    T(s, 'Pedestrian-first navigation for San Francisco that tells you where to walk and where to cross, built on real OpenStreetMap data and real walking routes.', { x: 0.7, y: 4.4, w: 5.3, h: 1.4, fontSize: 16, color: ICE });
    T(s, 'Hackathon theme: Crafting Constellations  ·  Focus area: Lick-Wilmerding High School', { x: 0.7, y: 6.1, w: 5.4, h: 0.4, fontSize: 11, color: MUTED });
    s.addNotes('Open with the one-liner: SafeWalk is a walking navigator that cares about the sidewalk, not just the destination. The map on the right is the live app: a real pedestrian route from Lick-Wilmerding High School to Glen Park, on real satellite imagery, with the green line showing exactly where the mapped paths are. Everything you will see is running code, no mockups.');
  }

  // ---------- Slide 2: Problem ----------
  {
    const s = pres.addSlide({ masterName: 'DARK', sectionTitle: 'Pitch' });
    s.addText('A line to your destination is not a walking plan', { placeholder: 'title' });
    const rows = [
      ['FiMap', 'Directions follow the street, not the sidewalk', 'Walking routes are usually drawn along street centrelines. Which side to walk on is left to you.'],
      ['FiAlertTriangle', 'Crossings are not implied by intersections', 'Two streets meeting does not mean a pedestrian crossing exists there. The map has to say so.'],
      ['FiHelpCircle', 'The data is incomplete, and apps rarely admit it', 'Around Lick-Wilmerding, most streets carry no sidewalk tag in OpenStreetMap at all. Silence gets read as safe.'],
    ];
    rows.forEach(([icon, h, body], i) => {
      const y = 1.5 + i * 1.7;
      card(s, 0.6, y, 7.0, 1.45);
      iconCircle(s, icon, 0.85, y + 0.42, 0.62);
      T(s, h, { x: 1.7, y: y + 0.22, w: 5.7, h: 0.45, fontSize: 18, bold: true, color: WHITE });
      T(s, body, { x: 1.7, y: y + 0.68, w: 5.7, h: 0.7, fontSize: 13, color: ICE });
    });
    s.addImage({ path: await crop('01-desktop-streets.png', { x: 0, y: 62, w: 936, h: 808 }, 's2-app.png'), x: 8.0, y: 1.5, w: 4.75, h: 4.1 });
    T(s, 'Blue only = sidewalk position unknown. SafeWalk says so instead of guessing.', { x: 8.0, y: 5.7, w: 4.75, h: 0.6, fontSize: 11, color: MUTED, italic: true });
    s.addNotes('Three problems, no invented statistics. One: directions follow the centreline, so a pedestrian never learns which side to walk. Two: an intersection is not a crossing; crossings have to be mapped. Three: the data is patchy, and we verified it: around the school most streets have no sidewalk tag in OpenStreetMap. Most apps treat missing data as fine. We treat it as unknown.');
  }

  // ---------- Slide 3: Solution ----------
  {
    const s = pres.addSlide({ masterName: 'DARK', sectionTitle: 'Pitch' });
    s.addText('Pick a destination, set your priority, follow pedestrian directions', { placeholder: 'title' });
    s.addImage({ path: await crop('02-desktop-satellite.png', { x: 0, y: 62, w: 1400, h: 900 - 62 - 30 }, 's3-app.png'), x: 0.6, y: 1.45, w: 7.9, h: 4.56 });
    const steps = [
      ['1', 'Choose start and destination', 'Click the map, drag a marker, or search an SF address.'],
      ['2', 'Calculate a real route', 'Up to three pedestrian alternatives from the routing engine.'],
      ['3', 'Adjust the priority', 'Slide between fastest and safety-focused; routes re-rank live.'],
      ['4', 'Walk it live', 'GPS snapped to the route, spoken sidewalk and crossing cues, auto-reroute from where you are.'],
    ];
    steps.forEach(([n, h, b], i) => {
      const y = 1.45 + i * 1.28;
      s.addShape(pres.ShapeType.ellipse, { x: 8.9, y: y + 0.05, w: 0.5, h: 0.5, fill: { color: TEAL }, line: { width: 0 } });
      T(s, n, { x: 8.9, y: y + 0.05, w: 0.5, h: 0.5, fontSize: 16, bold: true, color: ONCOLOR, align: 'center', valign: 'middle' });
      T(s, h, { x: 9.55, y, w: 3.3, h: 0.45, fontSize: 16, bold: true, color: WHITE });
      T(s, b, { x: 9.55, y: y + 0.45, w: 3.3, h: 0.7, fontSize: 12, color: ICE });
    });
    s.addNotes('This is the actual interface. Left panel: start, destination, walking mode, the safety slider, and a route card per alternative with time, distance, infrastructure score and data confidence. The map shows the recommended route in blue, the other alternatives dashed, and in green the exact mapped paths you walk on. Four steps, and every one is live today.');
  }

  // ---------- Slide 4: How it works ----------
  {
    const s = pres.addSlide({ masterName: 'DARK', sectionTitle: 'Pitch' });
    s.addText('How it works', { placeholder: 'title' });
    const flow = [
      ['FiDatabase', 'Real map data', 'OpenStreetMap streets, footways, crossings, stairs, sidewalk tags'],
      ['FiNavigation', 'Pedestrian route', 'Valhalla pedestrian costing returns a route plus alternatives'],
      ['FiLayers', 'Route attributes', 'Every edge: sidewalk, footway, crossing, steps, road class'],
      ['FiGitMerge', 'Instructions', 'Chunked into walk / cross / steps with sidewalk-side notes'],
      ['FiEye', 'Alternatives and limits', 'Score, confidence, rationale and what the data cannot say'],
    ];
    const w = 2.3, gap = 0.2, x0 = 0.6, y0 = 2.0;
    flow.forEach(([icon, h, b], i) => {
      const x = x0 + i * (w + gap);
      card(s, x, y0, w, 3.2);
      iconCircle(s, icon, x + 0.2, y0 + 0.25, 0.62);
      T(s, String(i + 1), { x: x + w - 0.6, y: y0 + 0.2, w: 0.45, h: 0.45, fontSize: 22, bold: true, color: MUTED, align: 'right' });
      T(s, h, { x: x + 0.2, y: y0 + 1.1, w: w - 0.4, h: 0.5, fontSize: 17, bold: true, color: WHITE });
      T(s, b, { x: x + 0.2, y: y0 + 1.65, w: w - 0.4, h: 1.4, fontSize: 12, color: ICE });
      if (i < flow.length - 1) s.addShape(pres.ShapeType.rightArrow, { x: x + w - 0.02, y: y0 + 1.45, w: gap + 0.04, h: 0.3, fill: { color: TEAL }, line: { width: 0 } });
    });
    T(s, 'All five stages are implemented and covered by 68 unit tests plus a live validation suite against real San Francisco routes.', { x: 0.6, y: 5.6, w: 12.1, h: 0.5, fontSize: 13, color: MUTED, italic: true });
    s.addNotes('The pipeline. Real map data in; a pedestrian route from the Valhalla engine; then we ask the engine for every edge it used and read its attributes: is this a separate sidewalk, a footway, a mapped crossing, stairs, or a plain street with or without a sidewalk tag. From that we build instructions a pedestrian can act on, and we score and compare the alternatives. The last box matters most: we also display what the data cannot tell us.');
  }

  // ---------- Slide 5: Safety vs time ----------
  {
    const s = pres.addSlide({ masterName: 'DARK', sectionTitle: 'Pitch' });
    s.addText('One slider, two real effects', { placeholder: 'title' });
    // slider
    s.addShape(pres.ShapeType.roundRect, { x: 1.0, y: 1.95, w: 11.3, h: 0.16, rectRadius: 0.08, fill: { color: BORDER }, line: { width: 0 } });
    s.addShape(pres.ShapeType.roundRect, { x: 1.0, y: 1.95, w: 5.65, h: 0.16, rectRadius: 0.08, fill: { color: TEAL }, line: { width: 0 } });
    [['Fastest', 1.0], ['Balanced', 6.65], ['Safety-focused', 12.3]].forEach(([l, x]) => {
      s.addShape(pres.ShapeType.ellipse, { x: x - 0.17, y: 1.86, w: 0.34, h: 0.34, fill: { color: CARD }, line: { color: TEAL, width: 2 } });
      T(s, l, { x: x - 1.2, y: 2.3, w: 2.4, h: 0.4, fontSize: 14, bold: true, color: WHITE, align: 'center' });
    });
    // effects
    card(s, 0.6, 3.0, 5.9, 1.45);
    iconCircle(s, 'FiSliders', 0.85, 3.4, 0.62);
    T(s, 'Changes the engine’s costing', { x: 1.7, y: 3.2, w: 4.7, h: 0.4, fontSize: 16, bold: true, color: WHITE });
    T(s, 'Sidewalk and footway preference, alley and driveway penalties, stairs penalty, lit-street preference all scale with the slider.', { x: 1.7, y: 3.6, w: 4.7, h: 0.8, fontSize: 12, color: ICE });
    card(s, 6.8, 3.0, 5.9, 1.45);
    iconCircle(s, 'FiCheckCircle', 7.05, 3.4, 0.62);
    T(s, 'Re-ranks the alternatives', { x: 7.9, y: 3.2, w: 4.7, h: 0.4, fontSize: 16, bold: true, color: WHITE });
    T(s, 'cost = (1 − w) · time ratio + w · (1 − score ⁄ 100).  Lowest wins. The formula is shown in the app.', { x: 7.9, y: 3.6, w: 4.7, h: 0.8, fontSize: 12, color: ICE });
    // measured example
    T(s, 'Measured on a real route, Lick-Wilmerding → Glen Park BART (public Valhalla instance, 2026-10-10)', { x: 0.6, y: 4.75, w: 12.1, h: 0.35, fontSize: 12, color: MUTED });
    [['Fastest', '2.01 km', '24 min', '42'], ['Safety-focused', '2.09 km', '25 min', '78']].forEach(([l, d, t, sc], i) => {
      const x = 0.6 + i * 6.2;
      card(s, x, 5.15, 5.9, 1.3);
      T(s, l, { x: x + 0.3, y: 5.3, w: 2.2, h: 0.4, fontSize: 15, bold: true, color: i ? MINT : WHITE });
      T(s, `${d}  ·  ${t}`, { x: x + 0.3, y: 5.75, w: 2.6, h: 0.4, fontSize: 14, color: ICE });
      T(s, sc, { x: x + 3.9, y: 5.15, w: 1.7, h: 0.8, fontSize: 40, bold: true, color: i ? MINT : WHITE, align: 'right' });
      T(s, 'infrastructure score', { x: x + 3.4, y: 5.95, w: 2.2, h: 0.35, fontSize: 10, color: MUTED, align: 'right' });
    });
    T(s, 'The score estimates mapped pedestrian infrastructure along the route. It is not a measured probability of safety, and unknown data never counts as safe.', { x: 0.6, y: 6.5, w: 12.1, h: 0.45, fontSize: 11, color: MUTED, italic: true });
    s.addNotes('The slider is not cosmetic. It does two things. First, it changes the routing engine’s pedestrian costing, so the engine itself prefers sidewalks and footways and penalises alleys and stairs as you move right. Second, it re-ranks the alternatives we get back with a formula we show on screen. On the Glen Park route this is measured: fastest gives a 2.0 km route scoring 42; safety-focused gives a 2.1 km route scoring 78, one minute longer. And a caveat we repeat in the app: the score measures mapped infrastructure, not safety itself.');
  }

  // ---------- Slide 6: Engineering ----------
  {
    const s = pres.addSlide({ masterName: 'DARK', sectionTitle: 'Pitch' });
    s.addText('The engineering: free, key-less, and replaceable', { placeholder: 'title' });
    const box = (x, y, w, h, title, sub, planned = false) => {
      s.addShape(pres.ShapeType.roundRect, { x, y, w, h, rectRadius: 0.1, fill: { color: planned ? NAVY : CARD }, line: { color: planned ? MUTED : TEAL, width: planned ? 1.25 : 1.5, dashType: planned ? 'dash' : 'solid' }, shadow: planned ? undefined : { type: 'outer', color: '0F172A', blur: 8, offset: 2, angle: 90, opacity: 0.08 } });
      T(s, title, { x: x + 0.15, y: y + 0.1, w: w - 0.3, h: 0.4, fontSize: 14, bold: true, color: planned ? MUTED : WHITE });
      T(s, sub, { x: x + 0.15, y: y + 0.48, w: w - 0.3, h: h - 0.55, fontSize: 11, color: planned ? MUTED : ICE });
    };
    const arrow = (x, y, w = 0.35) => s.addShape(pres.ShapeType.rightArrow, { x, y, w, h: 0.26, fill: { color: TEAL }, line: { width: 0 } });
    // row 1: data -> engine -> adapter -> analysis -> UI
    box(0.6, 1.7, 2.3, 1.5, 'OpenStreetMap', 'Streets, footways, crossings, stairs, sidewalk tags. Tiles: OSM + Esri imagery.');
    arrow(2.95, 2.32);
    box(3.35, 1.7, 2.3, 1.5, 'Valhalla (public)', 'Pedestrian costing, alternates, per-edge attributes. FOSSGIS instance.');
    arrow(5.7, 2.32);
    box(6.1, 1.7, 2.3, 1.5, 'Routing adapter', 'RoutingProvider interface. Snapping guard. Honest error mapping.');
    arrow(8.45, 2.32);
    box(8.85, 1.7, 3.9, 1.5, 'Analysis layer', 'Scoring + confidence · instruction chunking · side-of-street (two verified methods) · route comparison.');
    // row 2
    box(0.6, 3.6, 2.3, 1.5, 'Overpass (optional)', 'OSM tags: crossing markings, sidewalk=*, way geometry. Cached; app works without it.');
    box(3.35, 3.6, 5.05, 1.5, 'React + TypeScript UI (Leaflet)', 'Map, slider, route cards, directions, sidewalk-guidance layer, photo spots, live walk mode (GPS, voice, reroute), simulated closures.');
    box(8.85, 3.6, 3.9, 1.5, 'Quality', '68 unit tests · 7-route live validation suite · lint · production build · headless-browser UI checks.');
    // planned
    box(0.6, 5.5, 2.3, 1.1, 'Self-hosted Valhalla', 'Docker image + CA extract for unlimited use.', true);
    box(3.35, 5.5, 2.3, 1.1, 'SF open sidewalk data', 'DataSF import as a verifiable layer.', true);
    box(6.1, 5.5, 2.3, 1.1, 'Pre-cached OSM tags', 'Static JSON for the school area.', true);
    box(8.85, 5.5, 3.9, 1.1, 'Verified hazard feeds', 'No hazard data today; none will be shown unsourced.', true);
    s.addShape(pres.ShapeType.rect, { x: 0.6, y: 6.72, w: 0.3, h: 0.14, fill: { color: CARD }, line: { color: TEAL, width: 1.5 } });
    T(s, 'implemented', { x: 0.98, y: 6.67, w: 1.5, h: 0.25, fontSize: 10, color: MUTED });
    s.addShape(pres.ShapeType.rect, { x: 2.4, y: 6.72, w: 0.3, h: 0.14, fill: { color: NAVY }, line: { color: MUTED, width: 1.25, dashType: 'dash' } });
    T(s, 'planned', { x: 2.78, y: 6.67, w: 1.5, h: 0.25, fontSize: 10, color: MUTED });
    s.addNotes('Zero recurring cost, no API keys, no AI model. Solid boxes are implemented and in the repo; dashed boxes are the roadmap. OpenStreetMap supplies the data, the public Valhalla instance computes pedestrian routes and tells us the attributes of every edge, and our analysis layer turns that into scores, instructions and side-of-street guidance. The engine sits behind a small adapter, so a self-hosted instance is a one-line config change. Overpass enrichment is optional by design because the public mirrors are unreliable; the app degrades honestly.');
  }

  // ---------- Slide 7: Crafting Constellations ----------
  {
    const s = pres.addSlide({ masterName: 'DARK_FULL', sectionTitle: 'Pitch' });
    s.addImage({ path: path.join(GEN, 'constellation-light.png'), x: 0, y: 0, w: 13.33, h: 7.5 });
    T(s, 'CRAFTING CONSTELLATIONS', { x: 0.7, y: 0.5, w: 6, h: 0.4, fontSize: 14, bold: true, color: TEAL, charSpacing: 4 });
    T(s, 'A crossing is the link that turns two sidewalks into a route', { x: 0.7, y: 0.95, w: 6.4, h: 1.5, fontSize: 30, bold: true, color: WHITE });
    const stats = [[String(constellationStats.routes), 'real routes from the school'], [String(constellationStats.intersections), 'intersections, drawn as stars'], [String(constellationStats.crossingSegments), 'mapped crossing segments, glowing']];
    stats.forEach(([n, l], i) => {
      T(s, n, { x: 0.7, y: 2.75 + i * 0.95, w: 1.3, h: 0.7, fontSize: 34, bold: true, color: i === 2 ? MINT : WHITE, align: 'right' });
      T(s, l, { x: 2.15, y: 2.95 + i * 0.95, w: 4.2, h: 0.5, fontSize: 14, color: ICE });
    });
    T(s, 'Drawn from live routing data on 2026-10-10, not an illustration. Orange: Lick-Wilmerding. Blue: destinations. Green: mapped crossings.', { x: 0.7, y: 6.0, w: 6.2, h: 0.6, fontSize: 11, color: MUTED, italic: true });
    s.addNotes('This is the theme slide, and it is real data. Every line is a pedestrian route the engine returned from Lick-Wilmerding to a nearby destination. Every star is an intersection where the route turns. The glowing mint segments are mapped pedestrian crossings. The point: a pedestrian network is a constellation. Sidewalks are the stars; crossings are the lines that connect them. Remove a crossing and two sidewalks that look adjacent are no longer joined. That is exactly what our routing and scoring respect.');
  }

  // ---------- Slide 8: Differentiation ----------
  {
    const s = pres.addSlide({ masterName: 'DARK', sectionTitle: 'Pitch' });
    s.addText('What a general maps app typically gives a pedestrian, and what SafeWalk adds', { placeholder: 'title' });
    const rows = [
      ['What is drawn', 'A line along the street', 'Where to walk: mapped sidewalks in green, known side of street, blue when unknown'],
      ['Crossings', 'Implied by turns', 'Explicit “Cross Ocean Avenue at the signalized crossing” steps'],
      ['Live cues', '“In 50 m, turn left”', 'Spoken sidewalk side and crossing type as you approach, on-device'],
      ['Off route', 'Silent re-route', 'Tells you how far off you are, then re-routes from your real position'],
      ['The trade-off', 'One walking profile', 'Slider changes engine costing and ranking; formula shown'],
      ['Missing data', 'Silent', 'Confidence %, limitations panel, “unknown” never counts as safe'],
      ['Your location', 'Often tied to an account and location history', 'No account; the GPS trace never leaves the phone'],
    ];
    const x0 = 0.6, cw = [1.6, 2.4, 4.3], y0 = 1.45, rh = 0.68;
    T(s, 'Typical maps app', { x: x0 + cw[0], y: y0, w: cw[1], h: 0.4, fontSize: 12, bold: true, color: MUTED });
    T(s, 'SafeWalk', { x: x0 + cw[0] + cw[1], y: y0, w: cw[2], h: 0.4, fontSize: 12, bold: true, color: TEAL });
    rows.forEach(([a, b, c], i) => {
      const y = y0 + 0.45 + i * rh;
      if (i % 2 === 0) s.addShape(pres.ShapeType.roundRect, { x: x0, y: y - 0.06, w: cw[0] + cw[1] + cw[2], h: rh - 0.04, rectRadius: 0.08, fill: { color: CARD }, line: { color: BORDER, width: 0.75 } });
      T(s, a, { x: x0 + 0.15, y, w: cw[0] - 0.2, h: rh - 0.16, fontSize: 12, bold: true, color: WHITE, valign: 'middle' });
      T(s, b, { x: x0 + cw[0], y, w: cw[1] - 0.2, h: rh - 0.16, fontSize: 11, color: ICE, valign: 'middle' });
      T(s, c, { x: x0 + cw[0] + cw[1], y, w: cw[2] - 0.2, h: rh - 0.16, fontSize: 11, color: WHITE, valign: 'middle' });
    });
    s.addImage({ path: await crop('11-live-navigation.png', { x: 0, y: 62, w: 420, h: 740 }, 's8-live.png'), x: 9.6, y: 1.45, w: 2.9, h: 5.11 });
    T(s, 'Live walk mode: GPS snapped to the route, distance to the next move, voice cues, auto-reroute. Position emulated for the screenshot.', { x: 9.35, y: 6.6, w: 3.4, h: 0.45, fontSize: 9.5, color: MUTED, italic: true });
    T(s, '“Typical maps app” describes common point-to-point behaviour in general terms; no specific product is being characterised.', { x: 0.6, y: 6.6, w: 8.5, h: 0.35, fontSize: 10, color: MUTED, italic: true });
    s.addNotes('We are not claiming other apps are bad; we are describing what point-to-point directions typically leave out for a pedestrian. SafeWalk draws where to walk, makes crossings their own steps, and in live walk mode speaks the sidewalk side and crossing type as you approach them, something a car-centric cue like “in 50 metres turn left” does not carry. When you drift off route it says how far and re-routes from your real position. Everything about your location stays on the phone: no account, no history upload. The screenshot on the right is the live mode with an emulated GPS fix.');
  }

  // ---------- Slide 9: Demo & validation ----------
  {
    const s = pres.addSlide({ masterName: 'DARK', sectionTitle: 'Pitch' });
    s.addText('Live demo and validation', { placeholder: 'title' });
    const steps = ['Start at Lick-Wilmerding; pick Nantucket Avenue on the map', 'Calculate: three real alternatives with score and confidence', 'Slide to Safety-focused and watch the ranking and costing change', 'Compare the alternatives the engine supplied', 'Place a simulated closure on the park path and recalculate', 'Read “Why this route”: the closure was excluded, the route changed'];
    steps.forEach((t, i) => {
      const y = 1.45 + i * 0.72;
      s.addShape(pres.ShapeType.ellipse, { x: 0.6, y: y + 0.07, w: 0.42, h: 0.42, fill: { color: i === 4 ? ORANGE : TEAL }, line: { width: 0 } });
      T(s, String(i + 1), { x: 0.6, y: y + 0.07, w: 0.42, h: 0.42, fontSize: 13, bold: true, color: ONCOLOR, align: 'center', valign: 'middle' });
      T(s, t, { x: 1.15, y, w: 5.3, h: 0.56, fontSize: 13, color: WHITE, valign: 'middle' });
    });
    card(s, 0.6, 5.85, 5.85, 0.95);
    iconCircle(s, 'FiCheckCircle', 0.8, 6.02, 0.6, SOFT);
    T(s, 'Validated, not assumed', { x: 1.55, y: 5.92, w: 4.8, h: 0.35, fontSize: 13, bold: true, color: WHITE });
    T(s, '68 unit tests pass. 7 live routes checked against the public routing service on 2026-10-10, including an ocean point that is correctly refused.', { x: 1.55, y: 6.25, w: 4.8, h: 0.55, fontSize: 10.5, color: ICE });
    // before / after (whole map area, side by side)
    const mapBox = { x: 420, y: 62, w: 980, h: 808 };
    const before = await crop('09-before-closure.png', mapBox, 's9-before.png');
    const after = await crop('10-after-closure.png', mapBox, 's9-after.png');
    const iw = 2.95, ih = 2.43;
    s.addImage({ path: before, x: 6.7, y: 1.9, w: iw, h: ih });
    s.addImage({ path: after, x: 9.85, y: 1.9, w: iw, h: ih });
    const tag = (x, text, color) => { s.addShape(pres.ShapeType.roundRect, { x, y: 1.45, w: iw, h: 0.36, rectRadius: 0.18, fill: { color }, line: { width: 0 } }); T(s, text, { x, y: 1.45, w: iw, h: 0.36, fontSize: 11, bold: true, color: ONCOLOR, align: 'center', valign: 'middle' }); };
    tag(6.7, 'Before', TEAL);
    tag(9.85, 'After simulated closure', ORANGE);
    card(s, 6.7, 4.55, 6.1, 1.95);
    T(s, 'What changed (read from the app, same start and destination)', { x: 6.95, y: 4.7, w: 5.6, h: 0.35, fontSize: 12, bold: true, color: WHITE });
    T(s, [
      { text: 'Before: 3 alternatives, 13 / 13 / 15 min; recommended 1.08 km.', options: { bullet: true, breakLine: true } },
      { text: 'After: the engine excludes the path next to the marker; 2 alternatives remain and the recommended route takes the other side of Ocean Avenue.', options: { bullet: true, breakLine: true } },
      { text: '“Why this route” states that 1 simulated closure was excluded before routing.', options: { bullet: true } },
    ], { x: 6.95, y: 5.05, w: 5.65, h: 1.4, fontSize: 11, color: ICE, paraSpaceAfter: 4 });
    T(s, 'The red ✕ is a demo marker placed by the presenter, not a real closure.', { x: 6.7, y: 6.6, w: 6.1, h: 0.3, fontSize: 10, color: MUTED, italic: true });
    s.addNotes('Demo plan, three to four minutes. Start at the school, pick Nantucket Avenue. Calculate: three real alternatives appear with time, distance, score and confidence. Drag the slider to safety-focused; the recommendation and the costing both change, and the panel explains why. Then the closure: I place a simulated marker on the Balboa Park path, clearly labelled as a demo, and recalculate. The engine excludes that path, the alternatives change, and “Why this route” states that a simulated closure was excluded. No benchmarks are claimed; what we have measured is the test suite and the live validation routes.');
  }

  // ---------- Slide 10: Vision ----------
  {
    const s = pres.addSlide({ masterName: 'DARK_FULL', sectionTitle: 'Pitch' });
    s.addImage({ path: path.join(GEN, 'constellation-light.png'), x: 0, y: 0, w: 13.33, h: 7.5, transparency: 55 });
    T(s, 'Every street connected. Every pedestrian considered.', { x: 0.7, y: 0.9, w: 11.9, h: 1.6, fontSize: 40, bold: true, color: WHITE });
    const pillars = [
      ['FiNavigation', 'Practical today', 'City-wide walking routes right now, at zero cost. Next: a self-hosted engine with no rate limits.'],
      ['FiShield', 'Transparent always', 'Unknown is never safe. Every score shows its formula; every route lists what the data cannot say.'],
      ['FiUsers', 'Better guidance over time', 'Import San Francisco’s open sidewalk data, contribute tags back to OpenStreetMap, and widen the constellation.'],
    ];
    pillars.forEach(([icon, h, b], i) => {
      const x = 0.7 + i * 4.1;
      card(s, x, 3.0, 3.8, 2.6);
      iconCircle(s, icon, x + 0.25, 3.25, 0.62);
      T(s, h, { x: x + 0.25, y: 4.05, w: 3.3, h: 0.45, fontSize: 18, bold: true, color: WHITE });
      T(s, b, { x: x + 0.25, y: 4.5, w: 3.3, h: 1.0, fontSize: 12, color: ICE });
    });
    T(s, 'SafeWalk  ·  built on OpenStreetMap and Valhalla  ·  no paid APIs, no AI model, no fabricated data', { x: 0.7, y: 6.1, w: 11.9, h: 0.4, fontSize: 12, color: MUTED });
    s.addNotes('Close on the vision. Practical: this routes anywhere in San Francisco today and costs nothing to run; the next step is a self-hosted engine. Transparent: we will keep saying “unknown” where the map is silent, because a confident wrong instruction is worse than an honest gap. Better guidance: the city publishes open sidewalk data, and we can contribute what we learn back to OpenStreetMap, so the constellation gets denser for everyone. Every street connected, every pedestrian considered. Thank you.');
  }

  await pres.writeFile({ fileName: OUT });
  await applyTheme(OUT, THEME);
  console.log('wrote', OUT);
}

main().catch((e) => { console.error(e); process.exit(1); });
