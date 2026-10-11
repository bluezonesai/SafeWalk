import { describe, expect, it } from 'vitest';
import { classifyEdge, countCrossings, crossingKindFromTags, scoreRoute, SCORING_CONFIG, buildInstructions, mergeTiny, compareRoutes, selectionCost, analyzeRoute, buildSpans, enrichEdges } from '../analysis';
import { edge, maneuver, rawRoute, straightLine } from './fixtures';
import type { PedestrianInstruction, AnalyzedRoute } from '../types';

describe('classifyEdge', () => {
  it('treats separately mapped sidewalks as top quality and known', () => {
    const r = classifyEdge(edge({ use: 'sidewalk', lengthM: 50 }), false);
    expect(r.category).toBe('sidewalk');
    expect(r.quality).toBe(SCORING_CONFIG.quality.sidewalk);
    expect(r.knowledge).toBe('known');
  });
  it('marks a road with no sidewalk info as unknown, not safe', () => {
    const r = classifyEdge(edge({ use: 'road', lengthM: 50, sidewalk: 'none', roadClass: 'secondary' }), false);
    expect(r.category).toBe('road-unknown');
    expect(r.knowledge).toBe('unknown');
    expect(r.quality).toBeLessThanOrEqual(0.4);
  });
  it('uses engine sidewalk flags when OSM tags are absent', () => {
    expect(classifyEdge(edge({ use: 'road', lengthM: 10, sidewalk: 'both' }), false).category).toBe('road-sidewalk-both');
    expect(classifyEdge(edge({ use: 'road', lengthM: 10, sidewalk: 'left' }), false).category).toBe('road-sidewalk-one-side');
  });
  it('prefers explicit OSM sidewalk=no over engine flag and marks it known', () => {
    const r = classifyEdge(edge({ use: 'road', lengthM: 10, sidewalk: 'none', osmTags: { sidewalk: 'no' } }), false);
    expect(r.category).toBe('road-no-sidewalk');
    expect(r.knowledge).toBe('known');
  });
  it('distinguishes crossing types from OSM tags', () => {
    expect(crossingKindFromTags({ crossing: 'traffic_signals' })).toBe('signalized');
    expect(crossingKindFromTags({ crossing: 'marked' })).toBe('marked');
    expect(crossingKindFromTags({ 'crossing:markings': 'zebra' })).toBe('marked');
    expect(crossingKindFromTags({ crossing: 'unmarked' })).toBe('unmarked');
    expect(crossingKindFromTags({ 'crossing:markings': 'no' })).toBe('unmarked');
    expect(crossingKindFromTags(undefined)).toBe('unknown');
    const r = classifyEdge(edge({ use: 'pedestrian_crossing', lengthM: 8 }), false);
    expect(r.category).toBe('crossing-unknown');
    expect(r.knowledge).toBe('unknown');
  });
  it('penalises steps heavily only when the user avoids them', () => {
    expect(classifyEdge(edge({ use: 'steps', lengthM: 5 }), false).quality).toBe(SCORING_CONFIG.quality.steps);
    expect(classifyEdge(edge({ use: 'steps', lengthM: 5 }), true).quality).toBe(SCORING_CONFIG.quality.stepsWhenAvoiding);
  });
});

describe('scoreRoute', () => {
  it('is length-weighted', () => {
    const qs = [
      classifyEdge(edge({ use: 'sidewalk', lengthM: 300 }), false),
      classifyEdge(edge({ use: 'road', lengthM: 100, sidewalk: 'none' }), false),
    ];
    const s = scoreRoute(qs, false);
    // (300*1.0 + 100*0.4)/400 = 0.85
    expect(s.infrastructureScore).toBe(85);
    expect(s.dataConfidence).toBe(75);
    expect(s.knownLengthM).toBe(300);
  });
  it('does not count unknown data as safe', () => {
    const allUnknown = [classifyEdge(edge({ use: 'road', lengthM: 500, sidewalk: 'none', roadClass: 'primary' }), false)];
    const s = scoreRoute(allUnknown, false);
    expect(s.dataConfidence).toBe(0);
    expect(s.infrastructureScore).toBeLessThan(50);
  });
  it('returns null score for empty routes', () => {
    expect(scoreRoute([], false).infrastructureScore).toBeNull();
  });
  it('groups split crossing edges into a single crossing and applies penalties', () => {
    const qs = [
      classifyEdge(edge({ use: 'sidewalk', lengthM: 100 }), false),
      classifyEdge(edge({ use: 'pedestrian_crossing', lengthM: 6, osmTags: { crossing: 'unmarked' } }), false),
      classifyEdge(edge({ use: 'pedestrian_crossing', lengthM: 6, osmTags: { crossing: 'unmarked' } }), false),
      classifyEdge(edge({ use: 'sidewalk', lengthM: 100 }), false),
      classifyEdge(edge({ use: 'pedestrian_crossing', lengthM: 6, osmTags: { crossing: 'marked' } }), false),
    ];
    expect(countCrossings(qs)).toEqual({ marked: 1, unmarked: 1, unknown: 0 });
    const s = scoreRoute(qs, false);
    expect(s.penalties.map((p) => p.points)).toEqual([SCORING_CONFIG.penalties.unmarkedCrossing]);
  });
  it('caps total penalties', () => {
    const qs: ReturnType<typeof classifyEdge>[] = [];
    for (let i = 0; i < 30; i++) {
      qs.push(classifyEdge(edge({ use: 'sidewalk', lengthM: 20 }), false));
      qs.push(classifyEdge(edge({ use: 'pedestrian_crossing', lengthM: 5, osmTags: { crossing: 'unmarked' } }), false));
    }
    const s = scoreRoute(qs, false);
    const raw = s.penalties.reduce((a, p) => a + p.points, 0);
    expect(raw).toBeGreaterThan(SCORING_CONFIG.maxPenalty);
    expect(s.infrastructureScore).toBeGreaterThanOrEqual(0);
  });
});

describe('buildInstructions', () => {
  it('falls back to engine maneuvers with an explicit limitation when no edge data', () => {
    const raw = rawRoute(straightLine(3), [maneuver(1, 'Walk north on Main Street.', 0, 2, 20, ['Main Street']), maneuver(4, 'You have arrived.', 2, 2, 0)]);
    const ins = buildInstructions(raw, null, null);
    expect(ins).toHaveLength(2);
    expect(ins[0].limitation).toMatch(/unavailable/);
    expect(ins[0].text).toBe('Walk north on Main Street');
  });

  it('emits a separate crossing instruction for mapped crossings inside a maneuver', () => {
    const geom = straightLine(5);
    const edges = [
      edge({ use: 'footway', lengthM: 40, beginShapeIndex: 0, endShapeIndex: 1 }),
      edge({ use: 'pedestrian_crossing', lengthM: 6, beginShapeIndex: 1, endShapeIndex: 2, osmTags: { crossing: 'traffic_signals' } }),
      edge({ use: 'pedestrian_crossing', lengthM: 6, beginShapeIndex: 2, endShapeIndex: 3, osmTags: { crossing: 'traffic_signals' } }),
      edge({ use: 'footway', lengthM: 60, beginShapeIndex: 3, endShapeIndex: 4 }),
    ];
    const raw = rawRoute(geom, [maneuver(2, 'Walk north on the walkway.', 0, 4, 112), maneuver(4, 'Arrive.', 4, 4, 0)]);
    const ins = buildInstructions(raw, edges.map((e) => classifyEdge(e, false)), null);
    const kinds = ins.map((i) => i.kind);
    expect(kinds).toEqual(['start', 'cross', 'continue', 'arrive']);
    expect(ins[1].detail).toMatch(/Signalized/);
    expect(ins[1].lengthM).toBe(12);
    expect(ins[2].text).toMatch(/pedestrian path/);
  });

  it('never claims a side from the engine flag alone (flag is not travel-relative)', () => {
    const geom = straightLine(3);
    const edges = [edge({ use: 'road', lengthM: 100, beginShapeIndex: 0, endShapeIndex: 2, sidewalk: 'right', names: ['Ocean Avenue'] })];
    const raw = rawRoute(geom, [maneuver(1, 'Walk north on Ocean Avenue.', 0, 2, 100, ['Ocean Avenue']), maneuver(4, 'Arrive.', 2, 2, 0)]);
    const ins = buildInstructions(raw, edges.map((e) => classifyEdge(e, false)), null);
    expect(ins[0].side).toBeNull();
    expect(ins[0].detail).toMatch(/one side of this street only/);
    expect(ins[0].limitation).toMatch(/way direction not loaded/);
  });

  it('derives the side from OSM sidewalk tag + way direction, flipping when walking against node order', () => {
    const wayGeom = straightLine(6, 10); // OSM node order: south -> north
    const edgesNorth = [edge({ use: 'road', lengthM: 50, beginShapeIndex: 0, endShapeIndex: 5, sidewalk: 'right', names: ['Ocean Avenue'], osmTags: { sidewalk: 'right' }, osmGeometry: wayGeom })];
    const rawNorth = rawRoute(wayGeom, [maneuver(1, 'Walk north on Ocean Avenue.', 0, 5, 50, ['Ocean Avenue']), maneuver(4, 'Arrive.', 5, 5, 0)]);
    const north = buildInstructions(rawNorth, edgesNorth.map((e) => classifyEdge(e, false)), null);
    expect(north[0].side?.side).toBe('right');
    expect(north[0].side?.method).toBe('osm-tag-and-way-direction');

    const rawSouth = rawRoute([...wayGeom].reverse(), [maneuver(1, 'Walk south on Ocean Avenue.', 0, 5, 50, ['Ocean Avenue']), maneuver(4, 'Arrive.', 5, 5, 0)]);
    const south = buildInstructions(rawSouth, edgesNorth.map((e) => classifyEdge(e, false)), null);
    expect(south[0].side?.side).toBe('left');
    expect(south[0].detail).toMatch(/left side only/);
  });

  it('states that sidewalk-side information is unavailable instead of guessing', () => {
    const geom = straightLine(3);
    const edges = [edge({ use: 'road', lengthM: 100, beginShapeIndex: 0, endShapeIndex: 2, sidewalk: 'none' })];
    const raw = rawRoute(geom, [maneuver(1, 'Walk north.', 0, 2, 100), maneuver(4, 'Arrive.', 2, 2, 0)]);
    const ins = buildInstructions(raw, edges.map((e) => classifyEdge(e, false)), null);
    expect(ins[0].side).toBeNull();
    expect(ins[0].detail).toMatch(/unavailable/);
  });

  it('describes separately mapped sidewalks without a side when road geometry is missing', () => {
    const geom = straightLine(3);
    const edges = [edge({ use: 'sidewalk', lengthM: 100, beginShapeIndex: 0, endShapeIndex: 2 })];
    const raw = rawRoute(geom, [maneuver(1, 'Walk north on the walkway.', 0, 2, 100), maneuver(4, 'Arrive.', 2, 2, 0)]);
    const ins = buildInstructions(raw, edges.map((e) => classifyEdge(e, false)), null);
    expect(ins[0].detail).toBe('Follow the mapped sidewalk.');
    expect(ins[0].limitation).toMatch(/road geometry not loaded/);
  });

  it('derives sidewalk side from a parallel road when geometry is available', () => {
    // Sidewalk runs north 20 m east of a north-south road => walking north, road is on the LEFT, so sidewalk is on road's RIGHT side.
    const sidewalk = straightLine(4, 10, { lat: 37.7222, lng: -122.449 });
    const roadLng = -122.449 - 20 / (111320 * Math.cos((37.7222 * Math.PI) / 180));
    const road = { id: 1, name: 'Test Street', highway: 'residential', geometry: straightLine(6, 10, { lat: 37.7221, lng: roadLng }) };
    const edges = [edge({ use: 'sidewalk', lengthM: 30, beginShapeIndex: 0, endShapeIndex: 3, names: ['Test Street'] })];
    const raw = rawRoute(sidewalk, [maneuver(1, 'Walk north.', 0, 3, 30, ['Test Street']), maneuver(4, 'Arrive.', 3, 3, 0)]);
    const ins = buildInstructions(raw, edges.map((e) => classifyEdge(e, false)), [road]);
    expect(ins[0].side?.side).toBe('right');
    expect(ins[0].side?.method).toBe('parallel-road-geometry');
    expect(ins[0].detail).toMatch(/right-hand sidewalk of Test Street/);
  });

  it('labels steps', () => {
    const geom = straightLine(3);
    const edges = [
      edge({ use: 'footway', lengthM: 30, beginShapeIndex: 0, endShapeIndex: 1 }),
      edge({ use: 'steps', lengthM: 10, beginShapeIndex: 1, endShapeIndex: 2, osmTags: { step_count: '24' } }),
    ];
    const raw = rawRoute(geom, [maneuver(1, 'Walk north.', 0, 2, 40), maneuver(4, 'Arrive.', 2, 2, 0)]);
    const ins = buildInstructions(raw, edges.map((e) => classifyEdge(e, false)), null);
    expect(ins[1].kind).toBe('steps');
    expect(ins[1].detail).toMatch(/24 steps/);
  });
});

describe('mergeTiny', () => {
  const base = (over: Partial<PedestrianInstruction>): PedestrianInstruction => ({
    id: 'x',
    kind: 'continue',
    text: 'Continue',
    detail: null,
    lengthM: 5,
    beginShapeIndex: 0,
    endShapeIndex: 1,
    category: 'footway',
    side: null,
    maneuverType: null,
    limitation: null,
    ...over,
  });
  it('folds tiny continues into the previous instruction but never merges crossings', () => {
    const list = [
      base({ id: 'a', kind: 'turn', lengthM: 100, maneuverType: 10 }),
      base({ id: 'b', lengthM: 5 }),
      base({ id: 'c', kind: 'cross', lengthM: 4 }),
      base({ id: 'd', lengthM: 3 }),
      base({ id: 'e', kind: 'arrive', lengthM: 0, maneuverType: 4 }),
    ];
    const out = mergeTiny(list);
    expect(out.map((i) => i.id)).toEqual(['a', 'c', 'd', 'e']);
    expect(out[0].lengthM).toBe(105);
  });
  it('folds tiny soft engine maneuvers', () => {
    const list = [base({ id: 'a', kind: 'turn', lengthM: 50, maneuverType: 15 }), base({ id: 'b', kind: 'continue', lengthM: 8, maneuverType: 9 })];
    expect(mergeTiny(list)).toHaveLength(1);
  });
});

describe('crossedStreetName', () => {
  it('names a perpendicular road under the crossing and ignores parallel ones', async () => {
    const { crossedStreetName } = await import('../analysis');
    const crossing = straightLine(3, 5); // short N-S crossing
    const mid = crossing[1];
    const ew = { id: 1, name: 'Ocean Avenue', highway: 'secondary', geometry: [{ lat: mid.lat, lng: mid.lng - 0.0005 }, { lat: mid.lat, lng: mid.lng + 0.0005 }] };
    const ns = { id: 2, name: 'Parallel Street', highway: 'residential', geometry: straightLine(4, 10, { lat: mid.lat - 0.0001, lng: mid.lng + 0.00005 }) };
    expect(crossedStreetName(crossing, [ns, ew])).toBe('Ocean Avenue');
    expect(crossedStreetName(crossing, [ns])).toBeNull();
    expect(crossedStreetName(crossing, null)).toBeNull();
  });
});

function makeRoute(id: string, durationS: number, uses: string[]): AnalyzedRoute {
  const geom = straightLine(uses.length + 1);
  const edges = uses.map((use, i) => edge({ use, lengthM: 100, beginShapeIndex: i, endShapeIndex: i + 1, sidewalk: 'none' }));
  const raw = rawRoute(geom, [maneuver(1, 'Walk north.', 0, uses.length, uses.length * 100), maneuver(4, 'Arrive.', uses.length, uses.length, 0)], id, durationS);
  return analyzeRoute(raw, edges, { preference: 0.5, avoidSteps: false, closures: [] }, null);
}

describe('compareRoutes', () => {
  const fast = makeRoute('fast', 600, ['road', 'road', 'road', 'road']); // unknown sidewalks
  const safe = makeRoute('safe', 700, ['sidewalk', 'sidewalk', 'sidewalk', 'sidewalk']);

  it('picks the fastest route when the slider is at 0', () => {
    const c = compareRoutes([fast, safe], 0);
    expect(c.recommendedId).toBe('fast');
    expect(c.singleRouteOnly).toBe(false);
  });
  it('picks the best infrastructure route when the slider is at 1', () => {
    const c = compareRoutes([fast, safe], 1);
    expect(c.recommendedId).toBe('safe');
  });
  it('balances at 0.5 (here the safer route wins: +17% time vs +60 score points)', () => {
    const c = compareRoutes([fast, safe], 0.5);
    expect(c.recommendedId).toBe('safe');
    expect(c.rationale.join(' ')).toMatch(/infrastructure score/);
  });
  it('explains when only a single route exists', () => {
    const c = compareRoutes([fast], 0.8);
    expect(c.singleRouteOnly).toBe(true);
    expect(c.rationale[0]).toMatch(/only one/);
  });
  it('selection cost is monotone in time at w=0 and in score at w=1', () => {
    expect(selectionCost(fast, 600, 0)).toBeLessThan(selectionCost(safe, 600, 0));
    expect(selectionCost(safe, 600, 1)).toBeLessThan(selectionCost(fast, 600, 1));
  });
  it('treats a route without edge data as neutral and says so', () => {
    const noData = analyzeRoute(fast.raw, null, { preference: 0.5, avoidSteps: false, closures: [] }, null);
    const c = compareRoutes([noData, safe], 1);
    expect(c.recommendedId).toBe('safe');
    expect(c.rationale.join(' ')).toMatch(/no segment data/);
  });
});

describe('analyzeRoute', () => {
  it('surfaces explicit limitations when edge data is missing', () => {
    const raw = rawRoute(straightLine(2), [maneuver(1, 'Walk.', 0, 1, 10), maneuver(4, 'Arrive.', 1, 1, 0)]);
    const a = analyzeRoute(raw, null, { preference: 0.5, avoidSteps: false, closures: [] }, null);
    expect(a.score.infrastructureScore).toBeNull();
    expect(a.limitations[0]).toMatch(/no per-segment attributes/);
    expect(a.instructions[0].limitation).toBeTruthy();
  });
  it('merges Overpass tags by way id and notes when enrichment is absent', () => {
    const edges = [edge({ use: 'road', lengthM: 50, wayId: 42, beginShapeIndex: 0, endShapeIndex: 1 })];
    const enriched = enrichEdges(edges, { tagsByWay: new Map([[42, { sidewalk: 'both' }]]), roads: [], geometryByWay: new Map(), endpoint: 'test' });
    expect(enriched[0].osmTags?.sidewalk).toBe('both');
    const raw = rawRoute(straightLine(2), [maneuver(1, 'Walk.', 0, 1, 50), maneuver(4, 'Arrive.', 1, 1, 0)]);
    const a = analyzeRoute(raw, edges, { preference: 0.5, avoidSteps: false, closures: [] }, null);
    expect(a.osmEnriched).toBe(false);
    expect(a.limitations.join(' ')).toMatch(/Overpass/);
  });
  it('builds contiguous spans by category', () => {
    const qs = [
      classifyEdge(edge({ use: 'sidewalk', lengthM: 10, beginShapeIndex: 0, endShapeIndex: 1 }), false),
      classifyEdge(edge({ use: 'sidewalk', lengthM: 10, beginShapeIndex: 1, endShapeIndex: 2 }), false),
      classifyEdge(edge({ use: 'road', lengthM: 10, beginShapeIndex: 2, endShapeIndex: 3 }), false),
    ];
    const spans = buildSpans(qs);
    expect(spans).toHaveLength(2);
    expect(spans[0]).toMatchObject({ category: 'sidewalk', beginShapeIndex: 0, endShapeIndex: 2, lengthM: 20 });
  });
});

describe('overpass query building', () => {
  it('drops way id 0 and duplicates before querying', async () => {
    const { fetchOverpassEnrichment } = await import('../data');
    const calls: string[] = [];
    const { vi } = await import('vitest');
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => { calls.push(String(init.body)); return new Response('{"elements":[]}', { status: 200 }); }));
    await fetchOverpassEnrichment([0, 5, 5, 3], null);
    vi.unstubAllGlobals();
    expect(decodeURIComponent(calls[0])).toContain('way(id:3,5)');
    expect(decodeURIComponent(calls[0])).not.toContain('id:0');
  });
});

describe('overpassPost retry', () => {
  it('retries all mirrors for a second round before giving up', async () => {
    const { overpassPost, OVERPASS_RETRY } = await import('../data');
    const { CONFIG } = await import('../config');
    const { vi } = await import('vitest');
    const fetchMock = vi.fn(async () => new Response('busy', { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await overpassPost('[out:json];', undefined);
    vi.unstubAllGlobals();
    expect(r).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(CONFIG.overpassUrls.length * OVERPASS_RETRY.rounds);
  });
  it('returns the first successful mirror', async () => {
    const { overpassPost } = await import('../data');
    const { vi } = await import('vitest');
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(async () => (n++ === 0 ? new Response('x', { status: 503 }) : new Response('{"elements":[1]}', { status: 200 }))));
    const r = await overpassPost<{ elements: number[] }>('[out:json];');
    vi.unstubAllGlobals();
    expect(r?.json.elements).toEqual([1]);
  });
});

describe('speechCue', () => {
  it('builds spoken cues with distance, crossing detail and sidewalk side', async () => {
    const { speechCue } = await import('../analysis');
    const base = { id: 'x', lengthM: 10, beginShapeIndex: 0, endShapeIndex: 1, category: null, maneuverType: null, limitation: null } as const;
    const cross = { ...base, kind: 'cross' as const, text: 'Cross Ocean Avenue at the mapped pedestrian crossing', detail: 'Signalized pedestrian crossing (OSM)', side: null };
    expect(speechCue(cross, 42)).toBe('In 40 metres, cross Ocean Avenue at the mapped pedestrian crossing. Signalized pedestrian crossing.');
    const walk = { ...base, kind: 'turn' as const, text: 'Turn left onto Ocean Avenue', detail: null, side: { side: 'right' as const, streetName: 'Ocean Avenue', distanceM: 0, method: 'osm-tag-and-way-direction' as const } };
    expect(speechCue(walk)).toBe('Turn left onto Ocean Avenue. Use the right sidewalk.');
  });
});
