import { overpassPost } from './overpass';
import { haversineM } from '../geo/geometry';
import type { LatLng } from '../types';

/** A photo-worthy place near the route, sourced from OpenStreetMap tags. Never invented. */
export interface PhotoSpot {
  id: string;
  name: string;
  /** Human label derived from the OSM tag, e.g. "Viewpoint", "Mural", "Park". */
  kind: string;
  lat: number;
  lng: number;
  /** Straight-line distance from the closest route point. */
  offRouteM: number;
  /** Distance along the route to the closest route point. */
  alongRouteM: number;
  shapeIndex: number;
  description?: string;
  wikipedia?: string;
  website?: string;
}

export const PHOTO_SPOT_CONFIG = {
  corridorM: 120,
  maxQueryPoints: 60,
  cacheEntries: 30,
} as const;

interface OverpassEl {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

const cap = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** Map OSM tags to a display kind. Returns null when the feature is not photo-relevant. */
export function kindFromTags(t: Record<string, string>): string | null {
  if (t.tourism === 'viewpoint') return 'Viewpoint';
  if (t.tourism === 'artwork') return t.artwork_type ? cap(t.artwork_type) : 'Artwork';
  if (t.tourism === 'attraction') return 'Attraction';
  if (t.tourism === 'museum') return 'Museum';
  if (t.tourism === 'gallery') return 'Gallery';
  if (t.historic && t.name) return `Historic ${cap(t.historic)}`;
  if ((t.leisure === 'park' || t.leisure === 'garden') && t.name) return cap(t.leisure);
  if ((t.natural === 'peak' || t.natural === 'beach') && t.name) return cap(t.natural);
  if (t.amenity === 'fountain' && t.name) return 'Fountain';
  return null;
}

export function cumulativeDistances(geometry: LatLng[]): number[] {
  const out = [0];
  for (let i = 1; i < geometry.length; i++) out.push(out[i - 1] + haversineM(geometry[i - 1], geometry[i]));
  return out;
}

/** Subsample the route so the Overpass query stays small. */
export function simplifyForQuery(geometry: LatLng[], maxPoints = PHOTO_SPOT_CONFIG.maxQueryPoints): LatLng[] {
  if (geometry.length <= maxPoints) return geometry;
  const step = Math.ceil(geometry.length / maxPoints);
  const out = geometry.filter((_, i) => i % step === 0);
  if (out[out.length - 1] !== geometry[geometry.length - 1]) out.push(geometry[geometry.length - 1]);
  return out;
}

export function buildQuery(geometry: LatLng[]): string {
  const line = simplifyForQuery(geometry)
    .map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`)
    .join(',');
  const r = PHOTO_SPOT_CONFIG.corridorM;
  return `[out:json][timeout:15];
(
  nwr[tourism~"^(viewpoint|attraction|artwork|museum|gallery)$"](around:${r},${line});
  nwr[historic][name](around:${r},${line});
  nwr[leisure~"^(park|garden)$"][name](around:${Math.round(r * 0.7)},${line});
  nwr[natural~"^(peak|beach)$"][name](around:${r * 2},${line});
  nwr[amenity=fountain][name](around:${Math.round(r * 0.7)},${line});
);
out center tags;`;
}

/** Convert Overpass elements to PhotoSpots positioned relative to the route. */
export function parseSpots(elements: OverpassEl[], geometry: LatLng[]): PhotoSpot[] {
  const cum = cumulativeDistances(geometry);
  const spots: PhotoSpot[] = [];
  for (const el of elements) {
    const t = el.tags ?? {};
    const kind = kindFromTags(t);
    if (!kind) continue;
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    if (typeof lat !== 'number' || typeof lng !== 'number') continue;
    let best = 0;
    let bestD = Infinity;
    geometry.forEach((g, i) => {
      const d = haversineM(g, { lat, lng });
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    if (bestD > PHOTO_SPOT_CONFIG.corridorM * 2) continue;
    spots.push({
      id: `${el.type}/${el.id}`,
      name: t.name ?? kind,
      kind,
      lat,
      lng,
      offRouteM: Math.round(bestD),
      alongRouteM: Math.round(cum[best]),
      shapeIndex: best,
      description: t.description ?? t.inscription,
      wikipedia: t.wikipedia,
      website: t.website,
    });
  }
  // De-duplicate same name+kind within 50 m (e.g. node + way for the same park).
  const dedup: PhotoSpot[] = [];
  for (const s of spots) {
    const dup = dedup.find((d) => d.name === s.name && d.kind === s.kind && haversineM(d, s) < 50);
    if (!dup) dedup.push(s);
  }
  return dedup.sort((a, b) => a.alongRouteM - b.alongRouteM);
}

const memCache = new Map<string, PhotoSpot[]>();
const LS_KEY = 'routerescue.spots.v1';

function readLs(): Record<string, PhotoSpot[]> {
  try {
    const raw = globalThis.localStorage?.getItem(LS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, PhotoSpot[]>) : {};
  } catch {
    return {};
  }
}
function writeLs(key: string, spots: PhotoSpot[]) {
  try {
    const all = readLs();
    all[key] = spots;
    const keys = Object.keys(all);
    while (keys.length > PHOTO_SPOT_CONFIG.cacheEntries) delete all[keys.shift()!];
    globalThis.localStorage?.setItem(LS_KEY, JSON.stringify(all));
  } catch {
    // ignore
  }
}

/**
 * Fetch photo spots along a route. Returns null when every Overpass mirror fails;
 * callers must show that as "unavailable", never as "no spots".
 */
export async function fetchPhotoSpots(routeKey: string, geometry: LatLng[], signal?: AbortSignal): Promise<PhotoSpot[] | null> {
  if (geometry.length < 2) return [];
  const cached = memCache.get(routeKey) ?? readLs()[routeKey];
  if (cached) {
    memCache.set(routeKey, cached);
    return cached;
  }
  const query = buildQuery(geometry);
  const got = await overpassPost<{ elements?: OverpassEl[] }>(query, signal);
  if (!got) return null;
  const spots = parseSpots(got.json.elements ?? [], geometry);
  memCache.set(routeKey, spots);
  writeLs(routeKey, spots);
  return spots;
}
