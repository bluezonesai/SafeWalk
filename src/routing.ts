// Routing adapter (Valhalla) and slider -> pedestrian costing.
import type { RawRoute, RouteEdge, RouteRequest, RouteOptions, RoutePreset, SafetyPreference, LatLng, Maneuver, SidewalkFlag } from './types';
import { CONFIG } from './config';
import { decodePolyline } from './geo';
import { haversineM, isValidLatLng } from './geo';

export class RoutingError extends Error {
  readonly code: string;
  readonly userMessage: string;
  constructor(code: string, userMessage: string, detail?: string) {
    super(detail ?? userMessage);
    this.name = 'RoutingError';
    this.code = code;
    this.userMessage = userMessage;
  }
}

export function valhallaErrorMessage(errorCode: number | undefined, raw: string | undefined): string {
  switch (errorCode) {
    case 171:
    case 170:
      return 'No walkable path could be found near one of your points. Try moving the marker closer to a street or path.';
    case 442:
      return 'No pedestrian route could be found between these points. One of them may be in an area without walkable connections.';
    case 154:
      return 'This route is longer than the public routing service allows for walking. Try a closer destination.';
    case 120:
    case 121:
      return 'Routing request was rejected: a location is missing or invalid.';
    default:
      return raw ? `Routing service error: ${raw}` : 'Routing service returned an unexpected error.';
  }
}

export interface RoutingProvider {
  readonly name: string;
  readonly attribution: string;
  route(req: RouteRequest): Promise<RawRoute[]>;
  edgeAttributes(route: RawRoute, signal?: AbortSignal): Promise<RouteEdge[] | null>;
}

export interface PedestrianCosting {
  walking_speed: number;
  walkway_factor: number;
  sidewalk_factor: number;
  alley_factor: number;
  driveway_factor: number;
  step_penalty: number;
  use_lit: number;
  use_living_streets: number;
  use_tracks: number;
  use_hills: number;
  shortest?: boolean;
}

const FASTEST: PedestrianCosting = {
  walking_speed: 5.1,
  walkway_factor: 1.0,
  sidewalk_factor: 1.0,
  alley_factor: 1.0,
  driveway_factor: 2.0,
  step_penalty: 0,
  use_lit: 0,
  use_living_streets: 0.5,
  use_tracks: 0.5,
  use_hills: 0.5,
};

const SAFEST: PedestrianCosting = {
  walking_speed: 5.1,
  walkway_factor: 0.4,
  sidewalk_factor: 0.4,
  alley_factor: 5.0,
  driveway_factor: 8.0,
  step_penalty: 90,
  use_lit: 1.0,
  use_living_streets: 0.8,
  use_tracks: 0.2,
  use_hills: 0.3,
};

export function clampPreference(p: SafetyPreference): number {
  if (!Number.isFinite(p)) return 0.5;
  return Math.min(1, Math.max(0, p));
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function costingForPreference(opts: RouteOptions): PedestrianCosting {
  const t = clampPreference(opts.preference);
  const c: PedestrianCosting = {
    walking_speed: FASTEST.walking_speed,
    walkway_factor: round(lerp(FASTEST.walkway_factor, SAFEST.walkway_factor, t)),
    sidewalk_factor: round(lerp(FASTEST.sidewalk_factor, SAFEST.sidewalk_factor, t)),
    alley_factor: round(lerp(FASTEST.alley_factor, SAFEST.alley_factor, t)),
    driveway_factor: round(lerp(FASTEST.driveway_factor, SAFEST.driveway_factor, t)),
    step_penalty: Math.round(lerp(FASTEST.step_penalty, SAFEST.step_penalty, t)),
    use_lit: round(lerp(FASTEST.use_lit, SAFEST.use_lit, t)),
    use_living_streets: round(lerp(FASTEST.use_living_streets, SAFEST.use_living_streets, t)),
    use_tracks: round(lerp(FASTEST.use_tracks, SAFEST.use_tracks, t)),
    use_hills: round(lerp(FASTEST.use_hills, SAFEST.use_hills, t)),
  };
  if (t === 0) c.shortest = true;
  if (opts.avoidSteps) c.step_penalty = 1000;
  return c;
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

export function presetForPreference(p: SafetyPreference): RoutePreset {
  const t = clampPreference(p);
  if (t < 0.25) return 'fastest';
  if (t > 0.75) return 'safety';
  return 'balanced';
}

export const PRESET_VALUES: Record<RoutePreset, number> = { fastest: 0, balanced: 0.5, safety: 1 };

interface ValhallaManeuver {
  type: number;
  instruction: string;
  street_names?: string[];
  length: number;
  time: number;
  begin_shape_index: number;
  end_shape_index: number;
}
interface ValhallaLeg {
  shape: string;
  maneuvers: ValhallaManeuver[];
  summary: { length: number; time: number };
}
interface ValhallaTrip {
  legs: ValhallaLeg[];
  summary: { length: number; time: number };
  units: string;
}
interface ValhallaRouteResponse {
  trip: ValhallaTrip;
  alternates?: { trip: ValhallaTrip }[];
}
interface ValhallaEdge {
  way_id?: number;
  names?: string[];
  length?: number;
  use?: string;
  sidewalk?: string;
  road_class?: string;
  surface?: string;
  lit?: boolean;
  begin_shape_index?: number;
  end_shape_index?: number;
  end_node?: { type?: string };
}

const TRACE_ATTRIBUTES = [
  'edge.names',
  'edge.length',
  'edge.use',
  'edge.sidewalk',
  'edge.surface',
  'edge.lit',
  'edge.road_class',
  'edge.begin_shape_index',
  'edge.end_shape_index',
  'edge.way_id',
  'node.type',
];

export class ValhallaProvider implements RoutingProvider {
  readonly name = 'Valhalla';
  readonly attribution = 'Routing by Valhalla (FOSSGIS public instance), data © OpenStreetMap contributors';
  private readonly baseUrl: string;
  constructor(baseUrl: string = CONFIG.valhallaUrl) {
    this.baseUrl = baseUrl;
  }

  async route(req: RouteRequest): Promise<RawRoute[]> {
    if (!isValidLatLng(req.origin) || !isValidLatLng(req.destination)) {
      throw new RoutingError('invalid-coordinates', 'Start or destination coordinates are invalid.');
    }
    const costing = costingForPreference(req);
    const body = {
      locations: [
        { lat: req.origin.lat, lon: req.origin.lng, type: 'break', search_cutoff: MAX_SNAP_M },
        { lat: req.destination.lat, lon: req.destination.lng, type: 'break', search_cutoff: MAX_SNAP_M },
      ],
      costing: 'pedestrian',
      costing_options: { pedestrian: costing },
      ...(req.closures.length > 0 ? { exclude_locations: req.closures.map((c) => ({ lat: c.lat, lon: c.lng })) } : {}),
      alternates: 2,
      units: 'kilometers',
      language: 'en-US',
    };
    const data = await this.post<ValhallaRouteResponse>('/route', body, req.signal);
    if (!data?.trip?.legs?.length) {
      throw new RoutingError('empty-response', 'Routing service returned no route.');
    }
    const routes: RawRoute[] = [this.toRawRoute(data.trip, 'primary')];
    assertSnappedNear(routes[0], req.origin, req.destination);
    (data.alternates ?? []).forEach((alt, i) => {
      if (alt?.trip?.legs?.length) routes.push(this.toRawRoute(alt.trip, `alt-${i + 1}`));
    });
    return routes;
  }

  async edgeAttributes(route: RawRoute, signal?: AbortSignal): Promise<RouteEdge[] | null> {
    const body = {
      encoded_polyline: route.encodedShape,
      shape_match: 'edge_walk',
      costing: 'pedestrian',
      filters: { attributes: TRACE_ATTRIBUTES, action: 'include' },
    };
    let data: { edges?: ValhallaEdge[] } | null = null;
    try {
      data = await this.post('/trace_attributes', body, signal);
    } catch (err) {
      if (signal?.aborted) throw err;
      // edge_walk can fail on rare shapes; retry with map matching before giving up.
      try {
        data = await this.post('/trace_attributes', { ...body, shape_match: 'map_snap' }, signal);
      } catch {
        return null;
      }
    }
    const edges = data?.edges;
    if (!Array.isArray(edges) || edges.length === 0) return null;
    return edges.map((e): RouteEdge => ({
      wayId: e.way_id,
      names: e.names ?? [],
      lengthM: (e.length ?? 0) * 1000,
      use: e.use ?? 'unknown',
      sidewalk: normaliseSidewalk(e.sidewalk),
      roadClass: e.road_class ?? 'unknown',
      surface: e.surface,
      lit: e.lit,
      beginShapeIndex: e.begin_shape_index ?? 0,
      endShapeIndex: e.end_shape_index ?? 0,
      endNodeType: e.end_node?.type,
    }));
  }

  private toRawRoute(trip: ValhallaTrip, id: string): RawRoute {
    const leg = trip.legs[0];
    const geometry: LatLng[] = decodePolyline(leg.shape, 6);
    const maneuvers: Maneuver[] = leg.maneuvers.map((m) => ({
      type: m.type,
      instruction: m.instruction,
      streetNames: m.street_names ?? [],
      lengthM: m.length * 1000,
      timeS: m.time,
      beginShapeIndex: m.begin_shape_index,
      endShapeIndex: m.end_shape_index,
    }));
    return {
      id,
      provider: this.name,
      encodedShape: leg.shape,
      geometry,
      distanceM: trip.summary.length * 1000,
      durationS: trip.summary.time,
      maneuvers,
    };
  }

  private async post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CONFIG.valhallaTimeoutMs);
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort);
    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const text = await res.text();
      let json: unknown = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      if (!res.ok) {
        const err = (json ?? {}) as { error_code?: number; error?: string };
        throw new RoutingError(
          `valhalla-${err.error_code ?? res.status}`,
          valhallaErrorMessage(err.error_code, err.error),
          `${res.status} ${text.slice(0, 200)}`,
        );
      }
      return json as T;
    } catch (err) {
      if (err instanceof RoutingError) throw err;
      if (signal?.aborted) throw new RoutingError('aborted', 'Route request cancelled.');
      if (controller.signal.aborted) {
        throw new RoutingError('timeout', 'The routing service took too long to respond. Please try again.');
      }
      throw new RoutingError(
        'network',
        'Could not reach the routing service. Check your connection and try again.',
        err instanceof Error ? err.message : String(err),
      );
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
}

export const MAX_SNAP_M = 250;

export function assertSnappedNear(route: RawRoute, origin: LatLng, destination: LatLng): void {
  const g = route.geometry;
  if (g.length < 2) throw new RoutingError('empty-geometry', 'Routing service returned an empty route.');
  const dStart = haversineM(g[0], origin);
  const dEnd = haversineM(g[g.length - 1], destination);
  if (dStart > MAX_SNAP_M || dEnd > MAX_SNAP_M) {
    const which = dStart > MAX_SNAP_M ? 'start point' : 'destination';
    const d = Math.round(Math.max(dStart, dEnd));
    throw new RoutingError(
      'snapped-too-far',
      `The nearest walkable path to your ${which} is about ${d >= 1000 ? (d / 1000).toFixed(1) + ' km' : d + ' m'} away. Move the marker closer to a street or path.`,
    );
  }
}

function normaliseSidewalk(s: string | undefined): SidewalkFlag {
  return s === 'left' || s === 'right' || s === 'both' ? s : 'none';
}

let provider: RoutingProvider | null = null;

export function getRoutingProvider(): RoutingProvider {
  if (!provider) provider = new ValhallaProvider();
  return provider;
}

export function setRoutingProvider(p: RoutingProvider) {
  provider = p;
}

