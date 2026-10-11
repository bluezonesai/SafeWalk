// React hooks: route planning and photo spots.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CONFIG } from './config';
import { analyzeRoute, compareRoutes } from './analysis';
import { fetchOverpassEnrichment, fetchPhotoSpots, type OverpassEnrichment, type PhotoSpot } from './data';
import { bboxAreaKm2, bboxOf, estimatePaceMps, haversineM, padBbox } from './geo';
import { getRoutingProvider, RoutingError } from './routing';
import type { AnalyzedRoute, LatLng, RawRoute, RouteComparison, RouteEdge, RouteOptions } from './types';

const closuresKey = (c: LatLng[]) => c.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(';');
const optionsChanged = (a: RouteOptions, b: RouteOptions) =>
  a.preference !== b.preference || a.avoidSteps !== b.avoidSteps || closuresKey(a.closures) !== closuresKey(b.closures);

export type PlannerStatus = 'idle' | 'routing' | 'enriching' | 'done' | 'error';

interface Cached {
  raws: RawRoute[];
  edges: (RouteEdge[] | null)[];
  enrichment: OverpassEnrichment | null;
  options: RouteOptions;
}

const analyzeAll = (c: Cached, opts: RouteOptions): RouteComparison =>
  compareRoutes(c.raws.map((raw, i) => analyzeRoute(raw, c.edges[i], opts, c.enrichment)), opts.preference, c.options.closures.length);

/**
 * Routes are fetched once per Calculate; the comparison is re-derived instantly when the
 * slider/options change (cheap, no network) and a debounced recalculation follows because
 * the options also change the engine costing.
 */
export function useRoutePlanner(originIn: LatLng | null, destination: LatLng | null, options: RouteOptions) {
  const [status, setStatus] = useState<PlannerStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [cache, setCache] = useState<Cached | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const comparison = useMemo(() => (cache ? analyzeAll(cache, options) : null), [cache, options]);
  const stale = cache ? optionsChanged(cache.options, options) : false;

  // Selection follows the recommendation whenever the recommendation changes.
  const recommendedId = comparison?.recommendedId ?? null;
  const [sel, setSel] = useState<{ rec: string | null; id: string | null }>({ rec: null, id: null });
  let selectedId = sel.id;
  if (sel.rec !== recommendedId) {
    setSel({ rec: recommendedId, id: recommendedId });
    selectedId = recommendedId;
  }

  const calculate = useCallback(async (fromOverride?: LatLng) => {
    const origin = fromOverride ?? originIn;
    if (!origin || !destination) {
      setStatus('error');
      setError('Choose both a start point and a destination first.');
      return;
    }
    if (haversineM(origin, destination) > CONFIG.maxRouteKm * 1000) {
      setStatus('error');
      setError(`That is over ${CONFIG.maxRouteKm} km as the crow flies; pick a closer destination for walking.`);
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('routing');
    setError(null);
    const provider = getRoutingProvider();
    try {
      const raws = await provider.route({ origin, destination, ...options, signal: controller.signal });
      const edges = await Promise.all(raws.map((r) => provider.edgeAttributes(r, controller.signal)));
      if (controller.signal.aborted) return;
      setCache({ raws, edges, enrichment: null, options });
      setStatus('enriching');
      // Phase 2: best-effort OSM tag enrichment.
      const wayIds = edges.flatMap((es) => (es ?? []).map((e) => e.wayId).filter((id): id is number => typeof id === 'number'));
      let enrichment: OverpassEnrichment | null = null;
      if (wayIds.length > 0) {
        const bbox = padBbox(bboxOf(raws.flatMap((r) => r.geometry)), 60);
        enrichment = await fetchOverpassEnrichment(wayIds, bboxAreaKm2(bbox) <= CONFIG.overpassMaxBboxKm2 ? bbox : null, controller.signal);
      }
      if (controller.signal.aborted) return;
      setCache({ raws, edges, enrichment, options });
      setStatus('done');
    } catch (err) {
      if (controller.signal.aborted) return;
      setStatus('error');
      setError(err instanceof RoutingError ? err.userMessage : err instanceof Error ? err.message : 'Unknown error');
    }
  }, [originIn, destination, options]);

  // Options changed after a route exists: recalculate with the new costing after a pause.
  useEffect(() => {
    if (!stale) return;
    const t = setTimeout(() => void calculate(), 900);
    return () => clearTimeout(t);
  }, [stale, calculate]);

  const selectRoute = useCallback((id: string) => setSel((s) => ({ ...s, id })), []);
  const clear = useCallback(() => {
    abortRef.current?.abort();
    setCache(null);
    setStatus('idle');
    setError(null);
  }, []);

  const selected = comparison?.routes.find((r) => r.raw.id === selectedId) ?? null;
  return { status, error, comparison, selectedId, stale, selected, calculate, selectRoute, clear };
}

export type PhotoSpotsState = { status: 'idle' | 'loading' | 'done' | 'unavailable'; spots: PhotoSpot[]; retry: () => void };

/** Loads photo spots for the selected route; "unavailable" means the lookup failed, not that there are none. */
export function usePhotoSpots(route: AnalyzedRoute | null): PhotoSpotsState {
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  const key = route ? `${route.raw.id}|${route.raw.encodedShape}|${attempt}` : null;
  const geometry = route?.raw.geometry;
  const [result, setResult] = useState<{ key: string; spots: PhotoSpot[] | null } | null>(null);
  useEffect(() => {
    if (!key || !geometry) return;
    const controller = new AbortController();
    void fetchPhotoSpots(key, geometry, controller.signal).then((spots) => {
      if (!controller.signal.aborted) setResult({ key, spots });
    });
    return () => controller.abort();
  }, [key, geometry]);
  if (!key) return { status: 'idle', spots: [], retry };
  if (!result || result.key !== key) return { status: 'loading', spots: [], retry };
  return result.spots ? { status: 'done', spots: result.spots, retry } : { status: 'unavailable', spots: [], retry };
}

export interface LiveFix {
  lat: number;
  lng: number;
  accuracyM: number;
  heading: number | null;
  speedMps: number | null;
  t: number;
}
export type LiveStatus = 'off' | 'requesting' | 'on' | 'denied' | 'unavailable';
export interface LiveLocation {
  status: LiveStatus;
  fix: LiveFix | null;
  message: string | null;
  /** Median recent walking pace in m/s (1.4 until enough fixes). */
  paceMps: number;
  start: () => void;
  stop: () => void;
  toggle: () => void;
  locateOnce: () => Promise<LatLng | null>;
}

const GEO_OPTS: PositionOptions = { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 };
const geoMessage = (err: GeolocationPositionError) =>
  err.code === err.PERMISSION_DENIED
    ? 'Location permission was denied. You can still step through directions manually.'
    : 'Could not determine your location. You can still step through directions manually.';

/** Continuous high-accuracy GPS tracking. All processing stays on the device. */
export function useLiveLocation(): LiveLocation {
  const [status, setStatus] = useState<LiveStatus>('off');
  const [fix, setFix] = useState<LiveFix | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [speeds, setSpeeds] = useState<number[]>([]);
  const watchRef = useRef<number | null>(null);

  const stop = useCallback(() => {
    if (watchRef.current !== null) navigator.geolocation?.clearWatch(watchRef.current);
    watchRef.current = null;
    setStatus('off');
    setFix(null);
    setMessage(null);
    setSpeeds([]);
  }, []);

  const start = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setStatus('unavailable');
      setMessage('Geolocation is not available in this browser.');
      return;
    }
    if (watchRef.current !== null) return;
    setStatus('requesting');
    setMessage(null);
    watchRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const c = pos.coords;
        setFix({ lat: c.latitude, lng: c.longitude, accuracyM: c.accuracy, heading: Number.isFinite(c.heading as number) ? c.heading : null, speedMps: Number.isFinite(c.speed as number) ? c.speed : null, t: pos.timestamp });
        if (typeof c.speed === 'number') setSpeeds((prev) => [...prev.slice(-9), c.speed as number]);
        setStatus('on');
      },
      (err) => {
        setStatus(err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable');
        setMessage(geoMessage(err));
        watchRef.current = null;
      },
      GEO_OPTS,
    );
  }, []);

  const toggle = useCallback(() => (watchRef.current !== null || status === 'requesting' ? stop() : start()), [start, stop, status]);

  const locateOnce = useCallback(
    () =>
      new Promise<LatLng | null>((resolve) => {
        if (!('geolocation' in navigator)) {
          setStatus('unavailable');
          setMessage('Geolocation is not available in this browser.');
          resolve(null);
          return;
        }
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
          (err) => {
            setStatus(err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable');
            setMessage(geoMessage(err));
            resolve(null);
          },
          { enableHighAccuracy: true, timeout: 10000 },
        );
      }),
    [],
  );

  useEffect(() => () => { if (watchRef.current !== null) navigator.geolocation?.clearWatch(watchRef.current); }, []);

  return { status, fix, message, paceMps: estimatePaceMps(speeds), start, stop, toggle, locateOnce };
}
