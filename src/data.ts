// External data: Overpass (OSM tags, photo spots) and Nominatim.
import { CONFIG } from './config';
import type { LatLng, GeocodeResult } from './types';
import type { RoadWay } from './geo';
import { haversineM } from './geo';

/** Tiny localStorage map with an entry cap; silently no-ops when storage is unavailable. */
function lsStore<T>(key: string, max: number) {
  const read = (): Record<string, T> => {
    try {
      const raw = globalThis.localStorage?.getItem(key);
      return raw ? (JSON.parse(raw) as Record<string, T>) : {};
    } catch {
      return {};
    }
  };
  return {
    get: (k: string): T | undefined => read()[k],
    set: (k: string, v: T) => {
      try {
        const all = read();
        all[k] = v;
        const keys = Object.keys(all);
        while (keys.length > max) delete all[keys.shift()!];
        globalThis.localStorage?.setItem(key, JSON.stringify(all));
      } catch {
        // ignore
      }
    },
  };
}


export interface OverpassEnrichment {
  tagsByWay: Map<number, Record<string, string>>;
  roads: RoadWay[];
  geometryByWay: Map<number, LatLng[]>;
  endpoint: string;
}

interface OverpassElement {
  type: string;
  id: number;
  tags?: Record<string, string>;
  geometry?: { lat: number; lon: number }[];
}

const ROAD_HIGHWAYS = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service';
const ROAD_SET = new Set(ROAD_HIGHWAYS.split('|'));

export const OVERPASS_RETRY = { rounds: 2, pauseMs: 1500 } as const;

export async function overpassPost<T>(query: string, signal?: AbortSignal): Promise<{ json: T; endpoint: string } | null> {
  for (let round = 0; round < OVERPASS_RETRY.rounds; round++) {
    if (round > 0) await new Promise((r) => setTimeout(r, OVERPASS_RETRY.pauseMs));
    for (const endpoint of CONFIG.overpassUrls) {
      if (signal?.aborted) return null;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), CONFIG.overpassTimeoutMs + 2000);
      const onAbort = () => controller.abort();
      signal?.addEventListener('abort', onAbort);
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `data=${encodeURIComponent(query)}`,
          signal: controller.signal,
        });
        if (!res.ok) continue;
        const json = (await res.json()) as T;
        return { json, endpoint };
      } catch {
        // try the next endpoint
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      }
    }
  }
  return null;
}

const cache = new Map<string, OverpassEnrichment>();
const enrichStore = lsStore<StoredEnrichment>('safewalk.overpass.v1', 40);

interface StoredEnrichment {
  tags: [number, Record<string, string>][];
  geom: [number, LatLng[]][];
  roads: RoadWay[];
  endpoint: string;
  savedAt: number;
}

function serialise(e: OverpassEnrichment): StoredEnrichment {
  return { tags: [...e.tagsByWay], geom: [...e.geometryByWay], roads: e.roads, endpoint: e.endpoint, savedAt: Date.now() };
}
function deserialise(s: StoredEnrichment): OverpassEnrichment {
  return { tagsByWay: new Map(s.tags), geometryByWay: new Map(s.geom), roads: s.roads, endpoint: `${s.endpoint} (cached ${new Date(s.savedAt).toLocaleDateString()})` };
}
export function cacheKeyFor(ids: number[], bboxStr: string): string {
  return `${ids.join(',')}|${bboxStr}`;
}

export async function fetchOverpassEnrichment(
  wayIds: number[],
  bbox: { south: number; west: number; north: number; east: number } | null,
  signal?: AbortSignal,
): Promise<OverpassEnrichment | null> {
  // Valhalla reports way_id 0 for synthetic edges; Overpass rejects id 0.
  const ids = Array.from(new Set(wayIds.filter((id) => Number.isInteger(id) && id > 0))).sort((a, b) => a - b);
  if (ids.length === 0) return null;
  const bboxStr = bbox ? `${bbox.south.toFixed(5)},${bbox.west.toFixed(5)},${bbox.north.toFixed(5)},${bbox.east.toFixed(5)}` : '';
  const key = cacheKeyFor(ids, bboxStr);
  const cached = cache.get(key);
  if (cached) return cached;
  const stored = enrichStore.get(key);
  if (stored) {
    const e = deserialise(stored);
    cache.set(key, e);
    return e;
  }

  const parts = [`[out:json][timeout:${Math.floor(CONFIG.overpassTimeoutMs / 1000)}];`, `way(id:${ids.join(',')});out tags geom;`];
  if (bbox) parts.push(`way[highway~"^(${ROAD_HIGHWAYS})$"](${bboxStr});out tags geom;`);
  const query = parts.join('\n');

  const got = await overpassPost<{ elements?: OverpassElement[] }>(query, signal);
  if (!got) return null;
  const result = parseElements(got.json.elements ?? [], got.endpoint);
  cache.set(key, result);
  enrichStore.set(key, serialise(result));
  return result;
}

export function parseElements(elements: OverpassElement[], endpoint: string): OverpassEnrichment {
  const tagsByWay = new Map<number, Record<string, string>>();
  const roads: RoadWay[] = [];
  const geometryByWay = new Map<number, LatLng[]>();
  const seenRoad = new Set<number>();
  for (const el of elements) {
    if (el.type !== 'way') continue;
    if (el.tags) tagsByWay.set(el.id, { ...(tagsByWay.get(el.id) ?? {}), ...el.tags });
    if (el.geometry) {
      const geometry: LatLng[] = el.geometry.map((g) => ({ lat: g.lat, lng: g.lon }));
      geometryByWay.set(el.id, geometry);
      if (el.tags?.highway && ROAD_SET.has(el.tags.highway) && !seenRoad.has(el.id)) {
        seenRoad.add(el.id);
        roads.push({ id: el.id, name: el.tags.name ?? null, highway: el.tags.highway, geometry });
      }
    }
  }
  return { tagsByWay, roads, geometryByWay, endpoint };
}

const MIN_INTERVAL_MS = 1100;
let lastRequestAt = 0;
const geoCache = new Map<string, GeocodeResult[]>();
const geoStore = lsStore<GeocodeResult[]>('safewalk.geocode.v1', 200);


interface NominatimItem {
  display_name: string;
  name?: string;
  lat: string;
  lon: string;
  osm_type: string;
  osm_id: number;
}

export async function geocode(query: string, signal?: AbortSignal): Promise<GeocodeResult[]> {
  const q = query.trim().toLowerCase();
  if (q.length < 3) return [];
  const cached = geoCache.get(q) ?? geoStore.get(q);
  if (cached) {
    geoCache.set(q, cached);
    return cached;
  }
  const wait = Math.max(0, lastRequestAt + MIN_INTERVAL_MS - Date.now());
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastRequestAt = Date.now();
  const b = CONFIG.sfBounds;
  const params = new URLSearchParams({
    q: query.trim(),
    format: 'jsonv2',
    limit: '6',
    addressdetails: '0',
    viewbox: `${b.west},${b.north},${b.east},${b.south}`,
    bounded: '1',
    countrycodes: 'us',
  });
  const res = await fetch(`${CONFIG.nominatimUrl}/search?${params.toString()}`, {
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!res.ok) throw new Error(`Geocoding failed (${res.status}). Nominatim may be rate-limiting; try again shortly.`);
  const items = (await res.json()) as NominatimItem[];
  const results: GeocodeResult[] = items.map((it) => ({
    displayName: it.display_name,
    shortName: it.name && it.name.length > 0 ? it.name : it.display_name.split(',')[0],
    lat: parseFloat(it.lat),
    lng: parseFloat(it.lon),
    osmType: it.osm_type,
    osmId: it.osm_id,
  }));
  geoCache.set(q, results);
  geoStore.set(q, results);
  return results;
}

export interface PhotoSpot {
  id: string;
  name: string;
  kind: string;
  lat: number;
  lng: number;
  offRouteM: number;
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

const spotCache = new Map<string, PhotoSpot[]>();
const spotStore = lsStore<PhotoSpot[]>('safewalk.spots.v1', PHOTO_SPOT_CONFIG.cacheEntries);


export async function fetchPhotoSpots(routeKey: string, geometry: LatLng[], signal?: AbortSignal): Promise<PhotoSpot[] | null> {
  if (geometry.length < 2) return [];
  const cached = spotCache.get(routeKey) ?? spotStore.get(routeKey);
  if (cached) {
    spotCache.set(routeKey, cached);
    return cached;
  }
  const query = buildQuery(geometry);
  const got = await overpassPost<{ elements?: OverpassEl[] }>(query, signal);
  if (!got) return null;
  const spots = parseSpots(got.json.elements ?? [], geometry);
  spotCache.set(routeKey, spots);
  spotStore.set(routeKey, spots);
  return spots;
}
