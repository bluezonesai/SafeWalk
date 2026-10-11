import { isValidLatLng } from './geo/geometry';
import type { LatLng, RouteOptions } from './types';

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

/** Read ?from=lat,lng&to=lat,lng&safety=0-100&steps=avoid&go=1 */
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
