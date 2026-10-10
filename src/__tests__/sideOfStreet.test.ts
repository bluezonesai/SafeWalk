import { describe, expect, it } from 'vitest';
import { determineSideFromGeometry, sideFromSidewalkFlag } from '../geo/sideOfStreet';
import { straightLine } from './fixtures';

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

describe('sideFromSidewalkFlag', () => {
  it('only resolves one-sided flags', () => {
    expect(sideFromSidewalkFlag('left', 'X')?.side).toBe('left');
    expect(sideFromSidewalkFlag('right', 'X')?.side).toBe('right');
    expect(sideFromSidewalkFlag('both', 'X')).toBeNull();
    expect(sideFromSidewalkFlag('none', 'X')).toBeNull();
  });
});
