import { describe, expect, it } from 'vitest';
import { compareRoutes, selectionCost } from '../analysis/selectRoute';
import { analyzeRoute } from '../analysis/analyze';
import { edge, maneuver, rawRoute, straightLine } from './fixtures';
import type { AnalyzedRoute } from '../types';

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
