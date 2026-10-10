import type { EdgeQuality, LatLng, Maneuver, RawRoute, RouteEdge } from '../types';
import { encodePolyline } from '../geo/polyline';

export function edge(partial: Partial<RouteEdge> & { lengthM: number; use: string }): RouteEdge {
  return {
    names: [],
    sidewalk: 'none',
    roadClass: 'residential',
    beginShapeIndex: 0,
    endShapeIndex: 1,
    ...partial,
  };
}

/** Straight north-south line of n points, 10 m apart, starting near LWHS. */
export function straightLine(n: number, spacingM = 10, start: LatLng = { lat: 37.7222, lng: -122.449 }): LatLng[] {
  const pts: LatLng[] = [];
  for (let i = 0; i < n; i++) pts.push({ lat: start.lat + (i * spacingM) / 110540, lng: start.lng });
  return pts;
}

export function rawRoute(geometry: LatLng[], maneuvers: Maneuver[], id = 'primary', durationS = 300): RawRoute {
  return {
    id,
    provider: 'test',
    encodedShape: encodePolyline(geometry),
    geometry,
    distanceM: maneuvers.reduce((s, m) => s + m.lengthM, 0),
    durationS,
    maneuvers,
  };
}

export function maneuver(type: number, instruction: string, begin: number, end: number, lengthM: number, streetNames: string[] = []): Maneuver {
  return { type, instruction, streetNames, lengthM, timeS: lengthM / 1.4, beginShapeIndex: begin, endShapeIndex: end };
}

export function q(e: RouteEdge, quality: number, category: EdgeQuality['category'], knowledge: EdgeQuality['knowledge'] = 'known'): EdgeQuality {
  return { edge: e, quality, category, knowledge, notes: [] };
}
