// Geometry helpers: polyline codec, distances, side-of-street, offsets.
import type { LatLng, SideDetermination, SideOfStreet } from './types';

export function decodePolyline(str: string, precision = 6): LatLng[] {
  const factor = Math.pow(10, precision);
  const coords: LatLng[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < str.length) {
    let shift = 0;
    let result = 0;
    let byte: number;
    do {
      byte = str.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;
    shift = 0;
    result = 0;
    do {
      byte = str.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;
    coords.push({ lat: lat / factor, lng: lng / factor });
  }
  return coords;
}

export function encodePolyline(coords: LatLng[], precision = 6): string {
  const factor = Math.pow(10, precision);
  let out = '';
  let prevLat = 0;
  let prevLng = 0;
  const encodeNum = (num: number) => {
    let v = num < 0 ? ~(num << 1) : num << 1;
    let s = '';
    while (v >= 0x20) {
      s += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    s += String.fromCharCode(v + 63);
    return s;
  };
  for (const c of coords) {
    const lat = Math.round(c.lat * factor);
    const lng = Math.round(c.lng * factor);
    out += encodeNum(lat - prevLat) + encodeNum(lng - prevLng);
    prevLat = lat;
    prevLng = lng;
  }
  return out;
}

const R = 6371008.8;
const toRad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

export function haversineM(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export function bearingDeg(a: LatLng, b: LatLng): number {
  const φ1 = toRad(a.lat);
  const φ2 = toRad(b.lat);
  const Δλ = toRad(b.lng - a.lng);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function cardinal(bearing: number): string {
  const dirs = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  return dirs[Math.round(((bearing % 360) + 360) % 360 / 45) % 8];
}

export function pathLengthM(coords: LatLng[]): number {
  let d = 0;
  for (let i = 1; i < coords.length; i++) d += haversineM(coords[i - 1], coords[i]);
  return d;
}

export interface XY {
  x: number;
  y: number;
}

export function makeProjector(origin: LatLng) {
  const kx = 111320 * Math.cos(toRad(origin.lat));
  const ky = 110540;
  return (p: LatLng): XY => ({ x: (p.lng - origin.lng) * kx, y: (p.lat - origin.lat) * ky });
}

export interface SegmentProjection {
  point: XY;
  t: number;
  distance: number;
  segmentIndex: number;
}

export function projectOntoPolyline(p: XY, line: XY[]): SegmentProjection | null {
  let best: SegmentProjection | null = null;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i];
    const b = line[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    let t = len2 === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const q = { x: a.x + t * dx, y: a.y + t * dy };
    const dist = Math.hypot(p.x - q.x, p.y - q.y);
    if (!best || dist < best.distance) best = { point: q, t, distance: dist, segmentIndex: i };
  }
  return best;
}

export function axisAngleDeg(a: XY, b: XY): number {
  const dot = a.x * b.x + a.y * b.y;
  const mag = Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y);
  if (mag === 0) return 90;
  const cos = Math.min(1, Math.abs(dot) / mag);
  return toDeg(Math.acos(cos));
}

export function bboxOf(coords: LatLng[]) {
  let south = Infinity;
  let north = -Infinity;
  let west = Infinity;
  let east = -Infinity;
  for (const c of coords) {
    south = Math.min(south, c.lat);
    north = Math.max(north, c.lat);
    west = Math.min(west, c.lng);
    east = Math.max(east, c.lng);
  }
  return { south, west, north, east };
}

export function bboxAreaKm2(b: { south: number; west: number; north: number; east: number }): number {
  const h = haversineM({ lat: b.south, lng: b.west }, { lat: b.north, lng: b.west });
  const w = haversineM({ lat: b.south, lng: b.west }, { lat: b.south, lng: b.east });
  return (h * w) / 1e6;
}

export function padBbox(b: { south: number; west: number; north: number; east: number }, metres: number) {
  const dLat = metres / 110540;
  const dLng = metres / (111320 * Math.cos(toRad((b.south + b.north) / 2)));
  return { south: b.south - dLat, west: b.west - dLng, north: b.north + dLat, east: b.east + dLng };
}

export function isValidLatLng(p: unknown): p is LatLng {
  if (!p || typeof p !== 'object') return false;
  const { lat, lng } = p as Record<string, unknown>;
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 2 : 1)} km`;
}

export function formatDuration(s: number): string {
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return `${h} h ${min % 60} min`;
}

export interface RoadWay {
  id: number;
  name: string | null;
  highway: string;
  geometry: LatLng[];
}

export const SIDE_CONFIG = {
  maxDistanceM: 30,
  maxAngleDeg: 25,
  minEdgeLengthM: 8,
} as const;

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

export type GeoState = { status: 'off' | 'requesting' | 'on' | 'denied' | 'unavailable'; accuracyM: number | null; message: string | null };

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

export interface RouteProjection {
  /** Index of the segment start the walker is on. */
  index: number;
  /** Metres from the walker to the route. */
  offRouteM: number;
  /** Metres along the route from its start to the projected point. */
  alongM: number;
  point: LatLng;
}

/** Project a position onto a route polyline (true segment projection, metres). */
export function projectOnRoute(geometry: LatLng[], cumulative: number[], p: LatLng): RouteProjection | null {
  if (geometry.length < 2) return null;
  const project = makeProjector(p);
  const line = geometry.map(project);
  const hit = projectOntoPolyline({ x: 0, y: 0 }, line);
  if (!hit) return null;
  const i = hit.segmentIndex;
  const segLen = cumulative[i + 1] - cumulative[i];
  const kx = 111320 * Math.cos((p.lat * Math.PI) / 180);
  return {
    index: i,
    offRouteM: hit.distance,
    alongM: cumulative[i] + hit.t * segLen,
    point: { lat: p.lat + hit.point.y / 110540, lng: p.lng + hit.point.x / kx },
  };
}

/** Robust walking pace from recent GPS speeds (m/s); falls back to 1.4 m/s. */
export function estimatePaceMps(speeds: number[], fallback = 1.4): number {
  const ok = speeds.filter((s) => Number.isFinite(s) && s > 0.3 && s < 3);
  if (ok.length < 3) return fallback;
  const sorted = [...ok].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

export function cumulativeDistances(geometry: LatLng[]): number[] {
  const out = [0];
  for (let i = 1; i < geometry.length; i++) out.push(out[i - 1] + haversineM(geometry[i - 1], geometry[i]));
  return out;
}
