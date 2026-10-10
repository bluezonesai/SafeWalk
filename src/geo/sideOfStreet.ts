import type { LatLng, SideDetermination, SidewalkFlag } from '../types';
import { axisAngleDeg, makeProjector, projectOntoPolyline, type XY } from './geometry';

/** A road way with geometry, typically fetched from Overpass. */
export interface RoadWay {
  id: number;
  name: string | null;
  highway: string;
  geometry: LatLng[];
}

export const SIDE_CONFIG = {
  /** Sidewalk must be within this many metres of the road centreline. */
  maxDistanceM: 30,
  /** Sidewalk direction must be within this many degrees of the road axis. */
  maxAngleDeg: 25,
  /** Ignore sidewalk edges shorter than this; too short to establish a direction. */
  minEdgeLengthM: 8,
} as const;

/**
 * Determine which side of a street a separately-mapped sidewalk edge is on,
 * relative to the walker's direction of travel.
 *
 * Method (documented in docs/ARCHITECTURE.md):
 * 1. Project everything to a local metre grid around the sidewalk midpoint.
 * 2. For each candidate road, find the closest point on its centreline to the midpoint.
 * 3. Reject roads that are too far or not parallel to the sidewalk's travel direction.
 * 4. Prefer a road whose name matches the sidewalk's name, otherwise the nearest.
 * 5. Orient the road segment to match travel direction, then use the sign of the 2D
 *    cross product (road direction × vector to sidewalk) : positive => sidewalk is LEFT.
 */
export function determineSideFromGeometry(
  sidewalkGeometry: LatLng[],
  sidewalkNames: string[],
  roads: RoadWay[],
): SideDetermination | null {
  if (sidewalkGeometry.length < 2 || roads.length === 0) return null;
  const start = sidewalkGeometry[0];
  const end = sidewalkGeometry[sidewalkGeometry.length - 1];
  const mid = sidewalkGeometry[Math.floor(sidewalkGeometry.length / 2)];
  const project = makeProjector(mid);
  const s = project(start);
  const e = project(end);
  const travel: XY = { x: e.x - s.x, y: e.y - s.y };
  const travelLen = Math.hypot(travel.x, travel.y);
  if (travelLen < SIDE_CONFIG.minEdgeLengthM) return null;
  const m = project(mid);
  const wanted = new Set(sidewalkNames.map((n) => n.toLowerCase()));

  type Cand = { road: RoadWay; dist: number; dir: XY; foot: XY; nameMatch: boolean };
  const cands: Cand[] = [];
  for (const road of roads) {
    if (road.geometry.length < 2) continue;
    const line = road.geometry.map(project);
    const proj = projectOntoPolyline(m, line);
    if (!proj || proj.distance > SIDE_CONFIG.maxDistanceM) continue;
    const a = line[proj.segmentIndex];
    const b = line[proj.segmentIndex + 1];
    const dir: XY = { x: b.x - a.x, y: b.y - a.y };
    if (axisAngleDeg(dir, travel) > SIDE_CONFIG.maxAngleDeg) continue;
    const nameMatch = road.name !== null && wanted.has(road.name.toLowerCase());
    cands.push({ road, dist: proj.distance, dir, foot: proj.point, nameMatch });
  }
  if (cands.length === 0) return null;
  cands.sort((p, q) => Number(q.nameMatch) - Number(p.nameMatch) || p.dist - q.dist);
  const best = cands[0];
  // If the sidewalk is named and no road matches that name, refuse to guess.
  if (wanted.size > 0 && !best.nameMatch) return null;
  // Orient road direction to match travel direction.
  let d = best.dir;
  if (d.x * travel.x + d.y * travel.y < 0) d = { x: -d.x, y: -d.y };
  const v: XY = { x: m.x - best.foot.x, y: m.y - best.foot.y };
  const cross = d.x * v.y - d.y * v.x;
  if (Math.abs(cross) < 1e-6) return null;
  return {
    side: cross > 0 ? 'left' : 'right',
    streetName: best.road.name,
    distanceM: best.dist,
    method: 'parallel-road-geometry',
  };
}

/**
 * Valhalla reports edge.sidewalk relative to the direction the edge is traversed.
 * Only a one-sided flag yields a definite side.
 */
export function sideFromSidewalkFlag(flag: SidewalkFlag, streetName: string | null): SideDetermination | null {
  if (flag === 'left' || flag === 'right') {
    return { side: flag, streetName, distanceM: 0, method: 'valhalla-sidewalk-flag' };
  }
  return null;
}
