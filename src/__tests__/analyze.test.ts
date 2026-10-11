import { describe, expect, it } from 'vitest';
import { analyzeRoute, buildSpans, enrichEdges } from '../analysis/analyze';
import { classifyEdge } from '../analysis/scoring';
import { edge, maneuver, rawRoute, straightLine } from './fixtures';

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
    const { fetchOverpassEnrichment } = await import('../data/overpass');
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
    const { overpassPost, OVERPASS_RETRY } = await import('../data/overpass');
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
    const { overpassPost } = await import('../data/overpass');
    const { vi } = await import('vitest');
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(async () => (n++ === 0 ? new Response('x', { status: 503 }) : new Response('{"elements":[1]}', { status: 200 }))));
    const r = await overpassPost<{ elements: number[] }>('[out:json];');
    vi.unstubAllGlobals();
    expect(r?.json.elements).toEqual([1]);
  });
});
