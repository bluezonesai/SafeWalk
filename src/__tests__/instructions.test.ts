import { describe, expect, it } from 'vitest';
import { buildInstructions, mergeTiny } from '../analysis/instructions';
import { classifyEdge } from '../analysis/scoring';
import { edge, maneuver, rawRoute, straightLine } from './fixtures';
import type { PedestrianInstruction } from '../types';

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
    const { crossedStreetName } = await import('../analysis/instructions');
    const crossing = straightLine(3, 5); // short N-S crossing
    const mid = crossing[1];
    const ew = { id: 1, name: 'Ocean Avenue', highway: 'secondary', geometry: [{ lat: mid.lat, lng: mid.lng - 0.0005 }, { lat: mid.lat, lng: mid.lng + 0.0005 }] };
    const ns = { id: 2, name: 'Parallel Street', highway: 'residential', geometry: straightLine(4, 10, { lat: mid.lat - 0.0001, lng: mid.lng + 0.00005 }) };
    expect(crossedStreetName(crossing, [ns, ew])).toBe('Ocean Avenue');
    expect(crossedStreetName(crossing, [ns])).toBeNull();
    expect(crossedStreetName(crossing, null)).toBeNull();
  });
});
