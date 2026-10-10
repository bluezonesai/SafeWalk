import type { LatLng, SideDetermination, SideOfStreet } from '../types';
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

/** Which side OSM says the sidewalk is on, relative to the OSM way's node direction. */
export function osmSidewalkSide(tags: Record<string, string> | undefined): SideOfStreet | null {
  if (!tags) return null;
  const sw = tags.sidewalk;
  if (sw === 'left' || sw === 'right') return sw;
  const l = tags['sidewalk:left'];
  const r = tags['sidewalk:right'];
  const yes = (v: string | undefined) => v === 'yes' || v === 'separate';
  const no = (v: string | undefined) => v === undefined || v === 'no' || v === 'none';
  if (yes(l) && no(r)) return 'left';
  if (yes(r) && no(l)) return 'right';
  return null;
}

/**
 * Sidewalk side for a street edge the walker travels along the centreline.
 *
 * The routing engine's sidewalk flag was verified (docs/ARCHITECTURE.md) to be tied to the
 * OSM way direction, NOT to the direction of travel, so it cannot be used alone. We instead:
 * 1. read the OSM sidewalk tag (relative to OSM node order),
 * 2. compare the walker's direction along this edge with the OSM way's direction at the
 *    nearest point, and
 * 3. flip the side when the walker travels against the way's node order.
 */
export function sideFromOsmTagAndDirection(
  edgeGeometry: LatLng[],
  tags: Record<string, string> | undefined,
  wayGeometry: LatLng[] | undefined,
  streetName: string | null,
): SideDetermination | null {
  const osmSide = osmSidewalkSide(tags);
  if (!osmSide || !wayGeometry || wayGeometry.length < 2 || edgeGeometry.length < 2) return null;
  const start = edgeGeometry[0];
  const end = edgeGeometry[edgeGeometry.length - 1];
  const mid = edgeGeometry[Math.floor(edgeGeometry.length / 2)];
  const project = makeProjector(mid);
  const s = project(start);
  const e = project(end);
  const travel: XY = { x: e.x - s.x, y: e.y - s.y };
  if (Math.hypot(travel.x, travel.y) < 2) return null;
  const line = wayGeometry.map(project);
  const proj = projectOntoPolyline(project(mid), line);
  if (!proj || proj.distance > SIDE_CONFIG.maxDistanceM) return null;
  const a = line[proj.segmentIndex];
  const b = line[proj.segmentIndex + 1];
  const wayDir: XY = { x: b.x - a.x, y: b.y - a.y };
  if (axisAngleDeg(wayDir, travel) > SIDE_CONFIG.maxAngleDeg) return null;
  const aligned = wayDir.x * travel.x + wayDir.y * travel.y > 0;
  const side: SideOfStreet = aligned ? osmSide : osmSide === 'left' ? 'right' : 'left';
  return { side, streetName, distanceM: proj.distance, method: 'osm-tag-and-way-direction' };
}
