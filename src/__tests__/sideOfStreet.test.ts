import { describe, expect, it } from 'vitest';
import { determineSideFromGeometry, osmSidewalkSide, sideFromOsmTagAndDirection } from '../geo/sideOfStreet';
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
