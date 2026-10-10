import { describe, expect, it } from 'vitest';
import { classifyEdge, countCrossings, crossingKindFromTags, scoreRoute, SCORING_CONFIG } from '../analysis/scoring';
import { edge } from './fixtures';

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
