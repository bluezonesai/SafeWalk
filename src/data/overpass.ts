import { CONFIG } from '../config';
import type { LatLng } from '../types';
import type { RoadWay } from '../geo/sideOfStreet';

export interface OverpassEnrichment {
  /** OSM tags keyed by way id. */
  tagsByWay: Map<number, Record<string, string>>;
  /** Road centrelines with geometry (for side-of-street), may be empty. */
  roads: RoadWay[];
  /** Node geometry (OSM node order) for every way returned with geometry. */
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

/**
 * POST an Overpass query, trying each configured endpoint in order for up to
 * OVERPASS_RETRY.rounds rounds (public mirrors shed load with intermittent 500s).
 * Returns the parsed JSON and the endpoint that answered, or null if all failed.
 */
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
const LS_KEY = 'routerescue.overpass.v1';
const LS_MAX_ENTRIES = 40;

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
function readStore(): Record<string, StoredEnrichment> {
  try {
    const raw = globalThis.localStorage?.getItem(LS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, StoredEnrichment>) : {};
  } catch {
    return {};
  }
}
function writeStore(key: string, e: OverpassEnrichment) {
  try {
    const all = readStore();
    all[key] = serialise(e);
    const keys = Object.keys(all);
    while (keys.length > LS_MAX_ENTRIES) delete all[keys.shift()!];
    globalThis.localStorage?.setItem(LS_KEY, JSON.stringify(all));
  } catch {
    // quota or unavailable; ignore
  }
}
export function cacheKeyFor(ids: number[], bboxStr: string): string {
  return `${ids.join(',')}|${bboxStr}`;
}

/**
 * Fetch OSM tags for the given way ids and, optionally, road geometry inside a bbox.
 * Best-effort: tries each configured endpoint once, returns null if all fail.
 * Never invents data; callers must handle null.
 */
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
  const stored = readStore()[key];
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
  writeStore(key, result);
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
