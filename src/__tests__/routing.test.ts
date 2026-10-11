import { afterEach, describe, expect, it, vi } from 'vitest';
import { ValhallaProvider, RoutingError, clampPreference, costingForPreference, presetForPreference } from '../routing';
import { decodePolyline, encodePolyline, isValidLatLng } from '../geo';
import { buildQuery, kindFromTags, parseSpots, simplifyForQuery } from '../data';
import { cumulativeDistances } from '../geo';
import { straightLine } from './fixtures';

describe('polyline codec', () => {
  it('round-trips precision-6 coordinates', () => {
    const pts = [
      { lat: 37.7222, lng: -122.449 },
      { lat: 37.72305, lng: -122.44617 },
      { lat: 37.728065, lng: -122.440874 },
    ];
    const dec = decodePolyline(encodePolyline(pts));
    dec.forEach((p, i) => {
      expect(p.lat).toBeCloseTo(pts[i].lat, 5);
      expect(p.lng).toBeCloseTo(pts[i].lng, 5);
    });
  });
});

describe('isValidLatLng', () => {
  it('rejects garbage', () => {
    expect(isValidLatLng({ lat: 91, lng: 0 })).toBe(false);
    expect(isValidLatLng({ lat: Number.NaN, lng: 0 })).toBe(false);
    expect(isValidLatLng(null)).toBe(false);
    expect(isValidLatLng({ lat: 37.7, lng: -122.4 })).toBe(true);
  });
});

describe('ValhallaProvider error handling', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('rejects invalid coordinates before calling the network', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const p = new ValhallaProvider('https://example.invalid');
    await expect(p.route({ origin: { lat: 999, lng: 0 }, destination: { lat: 0, lng: 0 }, preference: 0.5, avoidSteps: false, closures: [] })).rejects.toBeInstanceOf(RoutingError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps a Valhalla "no path" error to a user message and does not fabricate a route', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error_code: 442, error: 'No path could be found for input' }), { status: 400 })),
    );
    const p = new ValhallaProvider('https://example.invalid');
    const err = await p
      .route({ origin: { lat: 37.72, lng: -122.45 }, destination: { lat: 37.73, lng: -122.44 }, preference: 0.5, avoidSteps: false, closures: [] })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RoutingError);
    expect((err as RoutingError).userMessage).toMatch(/No pedestrian route/);
  });

  it('reports network failures plainly', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const p = new ValhallaProvider('https://example.invalid');
    const err = await p
      .route({ origin: { lat: 37.72, lng: -122.45 }, destination: { lat: 37.73, lng: -122.44 }, preference: 0.5, avoidSteps: false, closures: [] })
      .catch((e: unknown) => e);
    expect((err as RoutingError).code).toBe('network');
  });

  it('returns null edge attributes (never fake ones) when trace fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"x"}', { status: 400 })));
    const p = new ValhallaProvider('https://example.invalid');
    const edges = await p.edgeAttributes({ id: 'x', provider: 'v', encodedShape: 'abc', geometry: [], distanceM: 0, durationS: 0, maneuvers: [] });
    expect(edges).toBeNull();
  });

  it('parses a route response including alternates and sends slider-derived costing', async () => {
    const shape = encodePolyline([{ lat: 37.7222, lng: -122.449 }, { lat: 37.7232, lng: -122.449 }]);
    const trip = { legs: [{ shape, maneuvers: [{ type: 1, instruction: 'Walk north.', length: 0.11, time: 80, begin_shape_index: 0, end_shape_index: 1 }], summary: { length: 0.11, time: 80 } }], summary: { length: 0.11, time: 80 }, units: 'kilometers' };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ trip, alternates: [{ trip }] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const p = new ValhallaProvider('https://example.invalid');
    const routes = await p.route({ origin: { lat: 37.7222, lng: -122.449 }, destination: { lat: 37.7232, lng: -122.449 }, preference: 1, avoidSteps: true, closures: [] });
    expect(routes).toHaveLength(2);
    expect(routes[0].distanceM).toBeCloseTo(110);
    expect(routes[0].geometry).toHaveLength(2);
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.costing).toBe('pedestrian');
    expect(body.costing_options.pedestrian.sidewalk_factor).toBeLessThan(1);
    expect(body.costing_options.pedestrian.step_penalty).toBeGreaterThanOrEqual(1000);
    expect(body.alternates).toBe(2);
  });
});

describe('assertSnappedNear', () => {
  it('rejects routes whose endpoints were snapped far from the request', async () => {
    const { assertSnappedNear, MAX_SNAP_M } = await import('../routing');
    const route = { id: 'x', provider: 'v', encodedShape: '', geometry: [{ lat: 37.8956, lng: -122.7062 }, { lat: 37.7222, lng: -122.449 }], distanceM: 1, durationS: 1, maneuvers: [] };
    expect(() => assertSnappedNear(route, { lat: 37.72, lng: -122.75 }, { lat: 37.7222, lng: -122.449 })).toThrow(/nearest walkable path/);
    expect(() => assertSnappedNear(route, { lat: 37.8956, lng: -122.7062 }, { lat: 37.7222, lng: -122.449 })).not.toThrow();
    expect(MAX_SNAP_M).toBeLessThanOrEqual(300);
  });
});

describe('simulated closures', () => {
  it('sends exclude_locations to the engine only when closures are set', async () => {
    const { ValhallaProvider } = await import('../routing');
    const { encodePolyline } = await import('../geo');
    const shape = encodePolyline([{ lat: 37.7222, lng: -122.449 }, { lat: 37.7232, lng: -122.449 }]);
    const trip = { legs: [{ shape, maneuvers: [], summary: { length: 0.11, time: 80 } }], summary: { length: 0.11, time: 80 }, units: 'kilometers' };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ trip }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const p = new ValhallaProvider('https://example.invalid');
    await p.route({ origin: { lat: 37.7222, lng: -122.449 }, destination: { lat: 37.7232, lng: -122.449 }, preference: 0.5, avoidSteps: false, closures: [{ lat: 37.7227, lng: -122.449 }] });
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.exclude_locations).toEqual([{ lat: 37.7227, lon: -122.449 }]);
    await p.route({ origin: { lat: 37.7222, lng: -122.449 }, destination: { lat: 37.7232, lng: -122.449 }, preference: 0.5, avoidSteps: false, closures: [] });
    const body2 = JSON.parse((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body as string);
    expect(body2.exclude_locations).toBeUndefined();
    vi.unstubAllGlobals();
  });
});

describe('costingForPreference', () => {
  it('prefers sidewalks and penalises alleys more as the slider moves to safety', () => {
    const fast = costingForPreference({ preference: 0, avoidSteps: false, closures: [] });
    const mid = costingForPreference({ preference: 0.5, avoidSteps: false, closures: [] });
    const safe = costingForPreference({ preference: 1, avoidSteps: false, closures: [] });
    expect(fast.sidewalk_factor).toBeGreaterThan(mid.sidewalk_factor);
    expect(mid.sidewalk_factor).toBeGreaterThan(safe.sidewalk_factor);
    expect(safe.alley_factor).toBeGreaterThan(fast.alley_factor);
    expect(safe.step_penalty).toBeGreaterThan(fast.step_penalty);
    expect(safe.use_lit).toBeGreaterThan(fast.use_lit);
    expect(fast.shortest).toBe(true);
    expect(safe.shortest).toBeUndefined();
  });
  it('applies a very large step penalty when avoiding steps', () => {
    expect(costingForPreference({ preference: 0.3, avoidSteps: true, closures: [] }).step_penalty).toBeGreaterThanOrEqual(1000);
  });
  it('clamps invalid preferences', () => {
    expect(clampPreference(-3)).toBe(0);
    expect(clampPreference(7)).toBe(1);
    expect(clampPreference(Number.NaN)).toBe(0.5);
  });
  it('maps slider ranges to presets', () => {
    expect(presetForPreference(0)).toBe('fastest');
    expect(presetForPreference(0.5)).toBe('balanced');
    expect(presetForPreference(1)).toBe('safety');
  });
});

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
