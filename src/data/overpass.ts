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

const cache = new Map<string, OverpassEnrichment>();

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
  const ids = Array.from(new Set(wayIds)).sort((a, b) => a - b);
  if (ids.length === 0) return null;
  const bboxStr = bbox ? `${bbox.south.toFixed(5)},${bbox.west.toFixed(5)},${bbox.north.toFixed(5)},${bbox.east.toFixed(5)}` : '';
  const key = `${ids.join(',')}|${bboxStr}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const parts = [`[out:json][timeout:${Math.floor(CONFIG.overpassTimeoutMs / 1000)}];`, `way(id:${ids.join(',')});out tags geom;`];
  if (bbox) parts.push(`way[highway~"^(${ROAD_HIGHWAYS})$"](${bboxStr});out tags geom;`);
  const query = parts.join('\n');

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
      const json = (await res.json()) as { elements?: OverpassElement[] };
      const result = parseElements(json.elements ?? [], endpoint);
      cache.set(key, result);
      return result;
    } catch {
      // try next endpoint
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
  return null;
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
