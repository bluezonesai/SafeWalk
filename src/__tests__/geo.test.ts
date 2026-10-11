import { describe, expect, it } from 'vitest';
import { determineSideFromGeometry, osmSidewalkSide, sideFromOsmTagAndDirection, offsetPolyline, haversineM } from '../geo';
import { straightLine } from './fixtures';
import { readUrlState, writeUrlState } from '../config';

const LAT = 37.7222;
const mPerDegLng = 111320 * Math.cos((LAT * Math.PI) / 180);
const eastOf = (lng: number, m: number) => lng + m / mPerDegLng;

describe('determineSideFromGeometry', () => {
  const road = { id: 1, name: 'Ocean Avenue', highway: 'secondary', geometry: straightLine(8, 10, { lat: LAT - 0.0001, lng: -122.449 }) };

  it('sidewalk east of a N-S road, walking north => right side', () => {
    const sw = straightLine(4, 10, { lat: LAT, lng: eastOf(-122.449, 12) });
    expect(determineSideFromGeometry(sw, ['Ocean Avenue'], [road])?.side).toBe('right');
  });
  it('same sidewalk walking south => left side (direction-relative)', () => {
    const sw = straightLine(4, 10, { lat: LAT, lng: eastOf(-122.449, 12) }).reverse();
    expect(determineSideFromGeometry(sw, ['Ocean Avenue'], [road])?.side).toBe('left');
  });
  it('sidewalk west of the road walking north => left side', () => {
    const sw = straightLine(4, 10, { lat: LAT, lng: eastOf(-122.449, -12) });
    expect(determineSideFromGeometry(sw, ['Ocean Avenue'], [road])?.side).toBe('left');
  });
  it('refuses when the sidewalk is too far from any road', () => {
    const sw = straightLine(4, 10, { lat: LAT, lng: eastOf(-122.449, 80) });
    expect(determineSideFromGeometry(sw, ['Ocean Avenue'], [road])).toBeNull();
  });
  it('refuses when the road is not parallel', () => {
    const ewRoad = { id: 2, name: 'Ocean Avenue', highway: 'secondary', geometry: [
      { lat: LAT + 0.0001, lng: -122.4495 },
      { lat: LAT + 0.0001, lng: -122.4485 },
    ] };
    const sw = straightLine(4, 10, { lat: LAT, lng: eastOf(-122.449, 5) });
    expect(determineSideFromGeometry(sw, ['Ocean Avenue'], [ewRoad])).toBeNull();
  });
  it('refuses when the named sidewalk has no road with that name nearby', () => {
    const sw = straightLine(4, 10, { lat: LAT, lng: eastOf(-122.449, 12) });
    expect(determineSideFromGeometry(sw, ['Plymouth Avenue'], [road])).toBeNull();
  });
  it('accepts an unnamed sidewalk next to a single parallel road', () => {
    const sw = straightLine(4, 10, { lat: LAT, lng: eastOf(-122.449, 12) });
    const r = determineSideFromGeometry(sw, [], [road]);
    expect(r?.side).toBe('right');
    expect(r?.streetName).toBe('Ocean Avenue');
  });
  it('refuses on too-short sidewalk edges', () => {
    const sw = straightLine(2, 3, { lat: LAT, lng: eastOf(-122.449, 12) });
    expect(determineSideFromGeometry(sw, [], [road])).toBeNull();
  });
});

describe('osmSidewalkSide', () => {
  it('reads sidewalk and sidewalk:left/right tags', () => {
    expect(osmSidewalkSide({ sidewalk: 'left' })).toBe('left');
    expect(osmSidewalkSide({ 'sidewalk:right': 'yes' })).toBe('right');
    expect(osmSidewalkSide({ 'sidewalk:right': 'yes', 'sidewalk:left': 'yes' })).toBeNull();
    expect(osmSidewalkSide({ sidewalk: 'both' })).toBeNull();
    expect(osmSidewalkSide(undefined)).toBeNull();
  });
});

describe('sideFromOsmTagAndDirection', () => {
  const way = straightLine(5, 10); // south -> north node order
  it('keeps the OSM side when travelling with node order and flips against it', () => {
    expect(sideFromOsmTagAndDirection(way, { sidewalk: 'left' }, way, 'X')?.side).toBe('left');
    expect(sideFromOsmTagAndDirection([...way].reverse(), { sidewalk: 'left' }, way, 'X')?.side).toBe('right');
  });
  it('refuses without a one-sided tag or geometry', () => {
    expect(sideFromOsmTagAndDirection(way, { sidewalk: 'both' }, way, 'X')).toBeNull();
    expect(sideFromOsmTagAndDirection(way, { sidewalk: 'left' }, undefined, 'X')).toBeNull();
  });
});

describe('offsetPolyline', () => {
  it('shifts a northbound line to the west for a positive (left) offset', () => {
    const line = straightLine(4, 10);
    const left = offsetPolyline(line, 4);
    const right = offsetPolyline(line, -4);
    expect(left[1].lng).toBeLessThan(line[1].lng);
    expect(right[1].lng).toBeGreaterThan(line[1].lng);
    expect(haversineM(left[1], line[1])).toBeCloseTo(4, 0);
    expect(left).toHaveLength(line.length);
  });
  it('is direction-relative: reversing the line flips the side', () => {
    const line = straightLine(4, 10);
    const a = offsetPolyline(line, 4);
    const b = offsetPolyline([...line].reverse(), 4).reverse();
    expect(a[1].lng).toBeLessThan(line[1].lng);
    expect(b[1].lng).toBeGreaterThan(line[1].lng);
  });
  it('returns the input for degenerate cases', () => {
    expect(offsetPolyline([{ lat: 1, lng: 1 }], 3)).toHaveLength(1);
    expect(offsetPolyline(straightLine(3), 0)).toHaveLength(3);
  });
});

describe('urlState', () => {
  it('parses valid params and ignores invalid ones', () => {
    const s = readUrlState('?from=37.7222,-122.449&to=garbage&safety=80&steps=avoid&go=1');
    expect(s.origin).toEqual({ lat: 37.7222, lng: -122.449 });
    expect(s.destination).toBeNull();
    expect(s.options).toEqual({ preference: 0.8, avoidSteps: true });
    expect(s.auto).toBe(true);
  });
  it('parses and writes simulated closures', () => {
    const s = readUrlState('?closures=37.7230,-122.4469;bad');
    expect(s.options.closures).toEqual([{ lat: 37.723, lng: -122.4469 }]);
    const url = writeUrlState(null, null, { preference: 0.5, avoidSteps: false, closures: [{ lat: 37.723, lng: -122.4469 }] });
    expect(url).toContain('closures=37.72300%2C-122.44690');
  });
  it('round-trips', () => {
    const url = writeUrlState({ lat: 37.7222, lng: -122.449 }, { lat: 37.73, lng: -122.44 }, { preference: 0.25, avoidSteps: false, closures: [] });
    const s = readUrlState(url);
    expect(s.origin?.lat).toBeCloseTo(37.7222, 4);
    expect(s.options.preference).toBe(0.25);
    expect(s.options.avoidSteps).toBeUndefined();
  });
});

describe('live navigation helpers', () => {
  it('projects a position onto the route with distance along and off-route', async () => {
    const { projectOnRoute, cumulativeDistances, estimatePaceMps } = await import('../geo');
    const geom = straightLine(11, 10); // 100 m northbound
    const cum = cumulativeDistances(geom);
    const mPerDegLng = 111320 * Math.cos((geom[0].lat * Math.PI) / 180);
    const p = { lat: geom[4].lat + 5 / 110540, lng: geom[0].lng + 8 / mPerDegLng }; // 45 m along, 8 m east
    const r = projectOnRoute(geom, cum, p)!;
    expect(r.alongM).toBeCloseTo(45, 0);
    expect(r.offRouteM).toBeCloseTo(8, 0);
    expect(r.index).toBe(4);
    expect(r.point.lng).toBeCloseTo(geom[0].lng, 6);
    expect(projectOnRoute([geom[0]], [0], p)).toBeNull();
    expect(estimatePaceMps([])).toBe(1.4);
    expect(estimatePaceMps([1.1, 1.3, 1.2, 9, 0.1])).toBe(1.2);
  });
});
