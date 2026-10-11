/**
 * Live validation against the public Valhalla instance. Skipped unless LIVE=1.
 *   LIVE=1 npx vitest run src/validation
 * These tests check data honesty on real San Francisco routes; they do not assert
 * exact distances because the underlying OSM data changes.
 */
import { describe, expect, it } from 'vitest';
import { ValhallaProvider } from '../routing/valhalla';
import { analyzeRoute } from '../analysis/analyze';
import { compareRoutes } from '../analysis/selectRoute';
import { fetchOverpassEnrichment } from '../data/overpass';
import { bboxOf, padBbox } from '../geo/geometry';
import type { LatLng } from '../types';

const live = process.env.LIVE === '1';
const provider = new ValhallaProvider();
const LWHS: LatLng = { lat: 37.7222, lng: -122.449 };
const PLACES: Record<string, LatLng> = {
  balboaParkBart: { lat: 37.7216, lng: -122.4474 },
  cityCollege: { lat: 37.7258, lng: -122.4521 },
  nantucketAve: { lat: 37.7281, lng: -122.441 },
  glenParkBart: { lat: 37.7331, lng: -122.4338 },
  ferryBuilding: { lat: 37.7955, lng: -122.3937 },
  goldenGateParkConservatory: { lat: 37.7726, lng: -122.4601 },
  oceanBeach: { lat: 37.7594, lng: -122.5107 },
};

async function fullAnalysis(origin: LatLng, destination: LatLng, preference: number, withOverpass = false) {
  const raws = await provider.route({ origin, destination, preference, avoidSteps: false, closures: [] });
  const edges = await Promise.all(raws.map((r) => provider.edgeAttributes(r)));
  let enrichment = null;
  if (withOverpass) {
    const wayIds = edges.flatMap((es) => (es ?? []).map((e) => e.wayId!).filter(Boolean));
    enrichment = await fetchOverpassEnrichment(wayIds, padBbox(bboxOf(raws.flatMap((r) => r.geometry)), 60));
  }
  const analyzed = raws.map((r, i) => analyzeRoute(r, edges[i], { preference, avoidSteps: false, closures: [] }, enrichment));
  return { raws, edges, analyzed, comparison: compareRoutes(analyzed, preference), enrichment };
}

describe.skipIf(!live)('live Valhalla validation (San Francisco)', () => {
  it('LWHS -> Nantucket Ave: edges align with maneuvers and crossings are detected', async () => {
    const { raws, edges, analyzed } = await fullAnalysis(LWHS, PLACES.nantucketAve, 0.5);
    expect(raws.length).toBeGreaterThanOrEqual(1);
    const e = edges[0]!;
    expect(e[0].beginShapeIndex).toBe(0);
    expect(e[e.length - 1].endShapeIndex).toBe(raws[0].geometry.length - 1);
    const lastManeuver = raws[0].maneuvers[raws[0].maneuvers.length - 1];
    expect(lastManeuver.endShapeIndex).toBe(raws[0].geometry.length - 1);
    const a = analyzed[0];
    expect(a.score.crossings.marked + a.score.crossings.unknown + a.score.crossings.unmarked).toBeGreaterThan(0);
    expect(a.instructions.some((i) => i.kind === 'cross')).toBe(true);
    expect(a.instructions[a.instructions.length - 1].kind).toBe('arrive');
    // Instruction lengths should sum to roughly the route length (within 5%).
    const sum = a.instructions.reduce((s, i) => s + i.lengthM, 0);
    expect(Math.abs(sum - raws[0].distanceM) / raws[0].distanceM).toBeLessThan(0.05);
    console.log('\nLWHS->Nantucket instructions:\n' + a.instructions.map((i) => `  [${i.kind}] ${i.text} — ${i.detail ?? ''} ${i.limitation ? '(!' + i.limitation + ')' : ''} ${Math.round(i.lengthM)}m`).join('\n'));
  }, 60000);

  it('the slider changes costing and route selection (LWHS -> Glen Park)', async () => {
    const fast = await fullAnalysis(LWHS, PLACES.glenParkBart, 0);
    const safe = await fullAnalysis(LWHS, PLACES.glenParkBart, 1);
    const f = fast.comparison.routes.find((r) => r.raw.id === fast.comparison.recommendedId)!;
    const s = safe.comparison.routes.find((r) => r.raw.id === safe.comparison.recommendedId)!;
    console.log(`\nfast: ${Math.round(f.raw.distanceM)}m ${Math.round(f.raw.durationS / 60)}min score ${f.score.infrastructureScore}; safe: ${Math.round(s.raw.distanceM)}m ${Math.round(s.raw.durationS / 60)}min score ${s.score.infrastructureScore}`);
    expect(f.raw.durationS).toBeLessThanOrEqual(s.raw.durationS + 1);
    expect(s.score.infrastructureScore ?? 0).toBeGreaterThanOrEqual(f.score.infrastructureScore ?? 0);
    // Different costing or different selection should yield a different geometry in at least one of the two.
    expect(f.raw.encodedShape !== s.raw.encodedShape || fast.raws.length === 1).toBe(true);
  }, 90000);

  it('engine sidewalk flag is NOT travel-relative (Moraga St / Lomita Ave), so we never use it alone for side', async () => {
    // A route known to traverse one-sided-sidewalk ways (Moraga St way 8917781, Lomita Ave 475457063).
    const first = (await provider.route({ origin: { lat: 37.75, lng: -122.483 }, destination: { lat: 37.76, lng: -122.47 }, preference: 0, avoidSteps: false, closures: [] }))[0];
    const edges = (await provider.edgeAttributes(first)) ?? [];
    const oneSided = edges.filter((e) => e.sidewalk === 'left' || e.sidewalk === 'right');
    console.log(`\none-sided edges on sweep route: ${oneSided.map((e) => `${e.names[0] ?? e.wayId}:${e.sidewalk}`).join(', ') || 'none'}`);
    let checked = 0;
    for (const e of oneSided.slice(0, 2)) {
      const a = first.geometry[e.beginShapeIndex];
      const b = first.geometry[e.endShapeIndex];
      // Walk the same way in the opposite direction and read the flag again.
      const rev = (await provider.route({ origin: b, destination: a, preference: 0, avoidSteps: false, closures: [] }))[0];
      const revEdges = (await provider.edgeAttributes(rev)) ?? [];
      const same = revEdges.filter((x) => x.wayId === e.wayId);
      if (same.length === 0) continue;
      console.log(`way ${e.wayId} (${e.names[0] ?? '?'}): forward=${e.sidewalk} reverse=${same[0].sidewalk}`);
      expect(same[0].sidewalk).toBe(e.sidewalk); // identical both ways => tied to OSM way direction
      checked++;
    }
    console.log(`verified direction-independence on ${checked} way(s)`);
  }, 120000);

  it('cross-city route works and is honest about missing alternates', async () => {
    const { comparison, analyzed } = await fullAnalysis(LWHS, PLACES.ferryBuilding, 0.5);
    expect(analyzed[0].raw.distanceM).toBeGreaterThan(8000);
    if (comparison.singleRouteOnly) expect(comparison.rationale[0]).toMatch(/only one/);
    expect(analyzed[0].score.dataConfidence).toBeGreaterThanOrEqual(0);
    console.log(`\ncross-city: ${analyzed.length} route(s), ${Math.round(analyzed[0].raw.distanceM)}m, score ${analyzed[0].score.infrastructureScore}, confidence ${analyzed[0].score.dataConfidence}%, ${analyzed[0].instructions.length} instructions`);
  }, 90000);

  it('west side route (Golden Gate Park -> Ocean Beach)', async () => {
    const { analyzed } = await fullAnalysis(PLACES.goldenGateParkConservatory, PLACES.oceanBeach, 0.8);
    expect(analyzed[0].instructions.length).toBeGreaterThan(2);
    expect(analyzed[0].score.infrastructureScore === null || analyzed[0].score.infrastructureScore <= 100).toBe(true);
  }, 90000);

  it('a point in the ocean yields a clear error, not a fake route', async () => {
    await expect(provider.route({ origin: { lat: 37.72, lng: -122.75 }, destination: LWHS, preference: 0.5, avoidSteps: false, closures: [] })).rejects.toMatchObject({ name: 'RoutingError' });
  }, 60000);

  it('Overpass enrichment (if reachable) adds OSM tags and enables geometry-based side detection', async () => {
    const { analyzed, enrichment } = await fullAnalysis(LWHS, PLACES.nantucketAve, 0.5, true);
    if (!enrichment) {
      console.log('\nOverpass unreachable right now; enrichment skipped (app shows this as a limitation).');
      expect(analyzed[0].osmEnriched).toBe(false);
      expect(analyzed[0].limitations.join(' ')).toMatch(/Overpass/);
      return;
    }
    console.log(`\nOverpass ok via ${enrichment.endpoint}: ${enrichment.tagsByWay.size} ways tagged, ${enrichment.roads.length} roads with geometry`);
    expect(analyzed[0].osmEnriched).toBe(true);
    const sides = analyzed[0].instructions.filter((i) => i.side);
    console.log('side determinations: ' + sides.map((i) => `${i.text}: ${i.side!.side} of ${i.side!.streetName} (${i.side!.method})`).join('; '));
  }, 120000);
});
