import type { LatLng } from '../types';
import { haversineM } from './geometry';

export type GeoState = { status: 'off' | 'requesting' | 'on' | 'denied' | 'unavailable'; accuracyM: number | null; message: string | null };

/** Index of the shape point nearest to a position. */
export function nearestShapeIndex(geometry: LatLng[], p: LatLng): { index: number; distanceM: number } {
  let best = 0;
  let bestD = Infinity;
  geometry.forEach((g, i) => {
    const d = haversineM(g, p);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return { index: best, distanceM: bestD };
}
