import { CONFIG } from '../config';
import type { GeocodeResult } from '../types';

/**
 * Nominatim usage policy (https://operations.osmfoundation.org/policies/nominatim/):
 * max 1 request/second, no autocomplete, cache results, identify the app.
 * We only search on explicit submit, throttle to 1 rps, and cache in memory + localStorage.
 */
const MIN_INTERVAL_MS = 1100;
let lastRequestAt = 0;
const memCache = new Map<string, GeocodeResult[]>();
const LS_KEY = 'routerescue.geocode.v1';

function loadLs(): Record<string, GeocodeResult[]> {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, GeocodeResult[]>) : {};
  } catch {
    return {};
  }
}
function saveLs(q: string, results: GeocodeResult[]) {
  try {
    const all = loadLs();
    all[q] = results;
    const keys = Object.keys(all);
    if (keys.length > 200) delete all[keys[0]];
    localStorage.setItem(LS_KEY, JSON.stringify(all));
  } catch {
    // storage unavailable; ignore
  }
}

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
  const cached = memCache.get(q) ?? loadLs()[q];
  if (cached) {
    memCache.set(q, cached);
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
  memCache.set(q, results);
  saveLs(q, results);
  return results;
}
