/**
 * Runtime configuration. All services below are free, public, and key-less.
 * Each can be overridden with a VITE_* env var (see .env.example) so the app
 * can point at a self-hosted Valhalla / Overpass / Nominatim later.
 */
export const CONFIG = {
  /** Valhalla routing engine base URL (FOSSGIS public instance by default). */
  valhallaUrl: (import.meta.env.VITE_VALHALLA_URL as string | undefined) ?? 'https://valhalla1.openstreetmap.de',
  /**
   * Overpass API endpoints, tried in order. Used only for optional OSM tag enrichment and
   * photo spots. In dev/preview the Vite proxy paths come first (see vite.config.ts).
   */
  overpassUrls:
    import.meta.env.DEV || import.meta.env.MODE === 'preview'
      ? ['/api/overpass/kumi', '/api/overpass/coffee', '/api/overpass/de']
      : ((import.meta.env.VITE_OVERPASS_URLS as string | undefined) ??
          'https://overpass.kumi.systems/api/interpreter,https://overpass.private.coffee/api/interpreter,https://overpass-api.de/api/interpreter')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
  /** Nominatim geocoder (OSM). Policy: max 1 request/second, no autocomplete, cache results. */
  nominatimUrl: (import.meta.env.VITE_NOMINATIM_URL as string | undefined) ?? 'https://nominatim.openstreetmap.org',
  /** Map tiles. OSM standard tiles: light use with attribution is permitted; never bulk-download. */
  tileUrl: (import.meta.env.VITE_TILE_URL as string | undefined) ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  tileAttribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  /** Initial map focus: Lick-Wilmerding High School, 755 Ocean Ave, San Francisco. */
  initialCenter: { lat: 37.7222, lng: -122.449 },
  initialZoom: 16,
  /** San Francisco bounding box used to bias geocoding and sanity-check inputs. */
  sfBounds: { south: 37.6398, west: -122.5925, north: 37.8324, east: -122.3282 },
  /** Max route length (km) we will ask the public routing service for. */
  maxRouteKm: 25,
  /** Skip the Overpass road-geometry query when the route bbox exceeds this area (km²). */
  overpassMaxBboxKm2: 6,
  overpassTimeoutMs: 8000,
  valhallaTimeoutMs: 30000,
} as const;

export const LWHS = { name: 'Lick-Wilmerding High School', lat: 37.7222, lng: -122.449 };
