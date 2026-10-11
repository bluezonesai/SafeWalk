// React hooks: route planning and photo spots.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CONFIG } from './config';
import { analyzeRoute, compareRoutes } from './analysis';
import { fetchOverpassEnrichment, fetchPhotoSpots, type OverpassEnrichment, type PhotoSpot } from './data';
import { bboxAreaKm2, bboxOf, haversineM, padBbox } from './geo';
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
export function useRoutePlanner(origin: LatLng | null, destination: LatLng | null, options: RouteOptions) {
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

  const calculate = useCallback(async () => {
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
  }, [origin, destination, options]);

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
