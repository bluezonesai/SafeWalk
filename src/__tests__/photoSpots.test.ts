import { describe, expect, it } from 'vitest';
import { buildQuery, cumulativeDistances, kindFromTags, parseSpots, simplifyForQuery } from '../data/photoSpots';
import { straightLine } from './fixtures';

describe('photo spots', () => {
  it('classifies OSM tags and ignores unnamed low-value features', () => {
    expect(kindFromTags({ tourism: 'viewpoint' })).toBe('Viewpoint');
    expect(kindFromTags({ tourism: 'artwork', artwork_type: 'mural' })).toBe('Mural');
    expect(kindFromTags({ historic: 'memorial', name: 'X' })).toBe('Historic Memorial');
    expect(kindFromTags({ historic: 'memorial' })).toBeNull();
    expect(kindFromTags({ leisure: 'park' })).toBeNull();
    expect(kindFromTags({ leisure: 'park', name: 'Balboa Park' })).toBe('Park');
    expect(kindFromTags({ shop: 'bakery', name: 'Y' })).toBeNull();
  });

  it('positions spots along the route, drops far-away ones, de-duplicates and sorts', () => {
    const geom = straightLine(11, 10); // 100 m northbound
    const near = { type: 'node', id: 1, lat: geom[8].lat, lon: geom[8].lng + 0.0001, tags: { tourism: 'artwork', name: 'Mural A', artwork_type: 'mural' } };
    const park = { type: 'way', id: 2, center: { lat: geom[2].lat, lon: geom[2].lng }, tags: { leisure: 'park', name: 'Balboa Park' } };
    const parkDup = { type: 'node', id: 3, lat: geom[2].lat, lon: geom[2].lng + 0.00005, tags: { leisure: 'park', name: 'Balboa Park' } };
    const far = { type: 'node', id: 4, lat: geom[5].lat, lon: geom[5].lng + 0.01, tags: { tourism: 'viewpoint' } };
    const spots = parseSpots([near, park, parkDup, far], geom);
    expect(spots.map((s) => s.name)).toEqual(['Balboa Park', 'Mural A']);
    expect(spots[0].alongRouteM).toBe(20);
    expect(spots[1].alongRouteM).toBe(80);
    expect(spots[1].offRouteM).toBeLessThan(15);
    expect(spots[1].shapeIndex).toBe(8);
  });

  it('keeps the Overpass query small for long routes', () => {
    const geom = straightLine(1000, 10);
    expect(simplifyForQuery(geom).length).toBeLessThanOrEqual(61);
    expect(buildQuery(geom).length).toBeLessThan(8000);
    expect(buildQuery(geom)).toContain('tourism');
  });

  it('cumulative distances are monotone', () => {
    const c = cumulativeDistances(straightLine(4, 10));
    expect(c[0]).toBe(0);
    expect(c[3]).toBeCloseTo(30, 0);
  });
});
