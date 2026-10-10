import type { LatLng } from '../types';
import { makeProjector } from './geometry';

/**
 * Offset a polyline sideways by `metres` relative to its direction of travel.
 * Positive = left of travel, negative = right. Vertices use the averaged normal of
 * adjacent segments so corners stay continuous. Used only to *visualise* the
 * approximate sidewalk position next to a street centreline; it is never routing data.
 */
export function offsetPolyline(coords: LatLng[], metres: number): LatLng[] {
  if (coords.length < 2 || metres === 0) return coords.slice();
  const origin = coords[Math.floor(coords.length / 2)];
  const project = makeProjector(origin);
  const kx = 111320 * Math.cos((origin.lat * Math.PI) / 180);
  const ky = 110540;
  const pts = coords.map(project);
  const normals: { x: number; y: number }[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1].x - pts[i].x;
    const dy = pts[i + 1].y - pts[i].y;
    const len = Math.hypot(dx, dy) || 1;
    normals.push({ x: -dy / len, y: dx / len }); // left normal
  }
  const out: LatLng[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = normals[Math.max(0, i - 1)];
    const b = normals[Math.min(normals.length - 1, i)];
    let nx = a.x + b.x;
    let ny = a.y + b.y;
    const len = Math.hypot(nx, ny);
    if (len < 1e-6) {
      nx = b.x;
      ny = b.y;
    } else {
      nx /= len;
      ny /= len;
    }
    const x = pts[i].x + nx * metres;
    const y = pts[i].y + ny * metres;
    out.push({ lat: origin.lat + y / ky, lng: origin.lng + x / kx });
  }
  return out;
}
