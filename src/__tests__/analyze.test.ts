import { describe, expect, it } from 'vitest';
import { analyzeRoute, buildSpans, enrichEdges } from '../analysis/analyze';
import { classifyEdge } from '../analysis/scoring';
import { edge, maneuver, rawRoute, straightLine } from './fixtures';

describe('analyzeRoute', () => {
  it('surfaces explicit limitations when edge data is missing', () => {
    const raw = rawRoute(straightLine(2), [maneuver(1, 'Walk.', 0, 1, 10), maneuver(4, 'Arrive.', 1, 1, 0)]);
    const a = analyzeRoute(raw, null, { preference: 0.5, avoidSteps: false }, null);
    expect(a.score.infrastructureScore).toBeNull();
    expect(a.limitations[0]).toMatch(/no per-segment attributes/);
    expect(a.instructions[0].limitation).toBeTruthy();
  });
  it('merges Overpass tags by way id and notes when enrichment is absent', () => {
    const edges = [edge({ use: 'road', lengthM: 50, wayId: 42, beginShapeIndex: 0, endShapeIndex: 1 })];
    const enriched = enrichEdges(edges, { tagsByWay: new Map([[42, { sidewalk: 'both' }]]), roads: [], geometryByWay: new Map(), endpoint: 'test' });
    expect(enriched[0].osmTags?.sidewalk).toBe('both');
    const raw = rawRoute(straightLine(2), [maneuver(1, 'Walk.', 0, 1, 50), maneuver(4, 'Arrive.', 1, 1, 0)]);
    const a = analyzeRoute(raw, edges, { preference: 0.5, avoidSteps: false }, null);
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
