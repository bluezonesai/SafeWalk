import { isValidLatLng } from './geo';
import type { LatLng, RouteOptions, SegmentCategory } from './types';

export const CONFIG = {
  valhallaUrl: (import.meta.env.VITE_VALHALLA_URL as string | undefined) ?? 'https://valhalla1.openstreetmap.de',
  overpassUrls:
    import.meta.env.DEV || import.meta.env.MODE === 'preview'
      ? ['/api/overpass/kumi', '/api/overpass/coffee', '/api/overpass/de']
      : ((import.meta.env.VITE_OVERPASS_URLS as string | undefined) ??
          'https://overpass.kumi.systems/api/interpreter,https://overpass.private.coffee/api/interpreter,https://overpass-api.de/api/interpreter')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
  nominatimUrl: (import.meta.env.VITE_NOMINATIM_URL as string | undefined) ?? 'https://nominatim.openstreetmap.org',
  tileUrl: (import.meta.env.VITE_TILE_URL as string | undefined) ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  tileAttribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  initialCenter: { lat: 37.7222, lng: -122.449 },
  initialZoom: 16,
  sfBounds: { south: 37.6398, west: -122.5925, north: 37.8324, east: -122.3282 },
  maxRouteKm: 25,
  overpassMaxBboxKm2: 6,
  overpassTimeoutMs: 8000,
  valhallaTimeoutMs: 30000,
} as const;

// Live navigation thresholds.
export const LIVE = { onRouteM: 35, offRouteFixes: 3, rerouteCooldownMs: 30000, preAnnounceM: 40 } as const;

export const LWHS = { name: 'Lick-Wilmerding High School', lat: 37.7222, lng: -122.449 };

// Shareable URL state: ?from=lat,lng&to=lat,lng&safety=0-100&steps=avoid&closures=lat,lng;...&go=1
export interface UrlState {
  origin: LatLng | null;
  destination: LatLng | null;
  options: Partial<RouteOptions>;
  auto: boolean;
}

function parsePoint(s: string | null): LatLng | null {
  if (!s) return null;
  const [a, b] = s.split(',').map((x) => Number(x.trim()));
  const p = { lat: a, lng: b };
  return isValidLatLng(p) ? p : null;
}

export function readUrlState(search: string): UrlState {
  const q = new URLSearchParams(search);
  const options: Partial<RouteOptions> = {};
  const safety = q.get('safety');
  if (safety !== null && Number.isFinite(Number(safety))) options.preference = Math.min(1, Math.max(0, Number(safety) / 100));
  if (q.get('steps') === 'avoid') options.avoidSteps = true;
  const closures = (q.get('closures') ?? '').split(';').map(parsePoint).filter((p): p is LatLng => p !== null);
  if (closures.length > 0) options.closures = closures.slice(0, 5);
  return { origin: parsePoint(q.get('from')), destination: parsePoint(q.get('to')), options, auto: q.get('go') === '1' };
}

export function writeUrlState(origin: LatLng | null, destination: LatLng | null, options: RouteOptions): string {
  const q = new URLSearchParams();
  const f = (p: LatLng) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
  if (origin) q.set('from', f(origin));
  if (destination) q.set('to', f(destination));
  q.set('safety', String(Math.round(options.preference * 100)));
  if (options.avoidSteps) q.set('steps', 'avoid');
  if (options.closures.length > 0) q.set('closures', options.closures.map(f).join(';'));
  return `?${q.toString()}`;
}

// Map/legend colours per segment category.
export const CATEGORY_COLORS: Record<SegmentCategory, string> = {
  sidewalk: '#15803d',
  footway: '#22c55e',
  'crossing-marked': '#2563eb',
  'crossing-unknown': '#7dd3fc',
  'crossing-unmarked': '#f59e0b',
  steps: '#a855f7',
  'road-sidewalk-both': '#86efac',
  'road-sidewalk-one-side': '#bef264',
  'road-no-sidewalk': '#dc2626',
  'road-unknown': '#9ca3af',
  service: '#fb923c',
  other: '#6b7280',
};

export const CATEGORY_LABELS: Record<SegmentCategory, string> = {
  sidewalk: 'Mapped sidewalk',
  footway: 'Footway / path',
  'crossing-marked': 'Marked or signalized crossing',
  'crossing-unknown': 'Crossing (markings unknown)',
  'crossing-unmarked': 'Unmarked crossing',
  steps: 'Steps',
  'road-sidewalk-both': 'Street, sidewalks both sides',
  'road-sidewalk-one-side': 'Street, sidewalk one side',
  'road-no-sidewalk': 'Street, no sidewalk mapped',
  'road-unknown': 'Street, sidewalk data unknown',
  service: 'Service way / alley / driveway',
  other: 'Other',
};
