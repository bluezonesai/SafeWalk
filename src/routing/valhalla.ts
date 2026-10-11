import { CONFIG } from '../config';
import { decodePolyline } from '../geo/polyline';
import { haversineM, isValidLatLng } from '../geo/geometry';
import type { LatLng, Maneuver, RawRoute, RouteEdge, RouteRequest, SidewalkFlag } from '../types';
import { costingForPreference } from './costing';
import { RoutingError, valhallaErrorMessage } from './errors';
import type { RoutingProvider } from './provider';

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

/** Max distance (m) a start/end may be snapped to the walking network before we refuse. */
export const MAX_SNAP_M = 250;

/**
 * Public Valhalla instances may snap a far-away point (e.g. in the ocean) to the nearest
 * land many km away and still return a "route". Refuse rather than show a misleading result.
 */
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
