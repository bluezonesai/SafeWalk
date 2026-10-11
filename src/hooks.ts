// React hooks: route planning and photo spots.
import { useCallback, useEffect, useRef, useState } from 'react';
import { CONFIG } from './config';
import { analyzeRoute } from './analysis';
import { compareRoutes } from './analysis';
import { fetchOverpassEnrichment, type OverpassEnrichment } from './data';
import { bboxAreaKm2, bboxOf, haversineM, padBbox } from './geo';
import { getRoutingProvider, RoutingError } from './routing';
import type { AnalyzedRoute, LatLng, RawRoute, RouteComparison, RouteEdge, RouteOptions } from './types';
import { fetchPhotoSpots, type PhotoSpot } from './data';

function closuresKey(c: LatLng[]): string {
  return c.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(';');
}
function optionsChanged(a: RouteOptions, b: RouteOptions): boolean {
  return a.preference !== b.preference || a.avoidSteps !== b.avoidSteps || closuresKey(a.closures) !== closuresKey(b.closures);
}

export type PlannerStatus = 'idle' | 'routing' | 'enriching' | 'done' | 'error';

export interface PlannerState {
  status: PlannerStatus;
  error: string | null;
  comparison: RouteComparison | null;
  selectedId: string | null;
  stale: boolean;
}

interface Cached {
  raws: RawRoute[];
  edges: (RouteEdge[] | null)[];
  enrichment: OverpassEnrichment | null;
  options: RouteOptions;
}

export function useRoutePlanner(origin: LatLng | null, destination: LatLng | null, options: RouteOptions) {
  const [state, setState] = useState<PlannerState>({ status: 'idle', error: null, comparison: null, selectedId: null, stale: false });
  const abortRef = useRef<AbortController | null>(null);
  const cacheRef = useRef<Cached | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const analyzeAll = useCallback((c: Cached, opts: RouteOptions): RouteComparison => {
    const analyzed: AnalyzedRoute[] = c.raws.map((raw, i) => analyzeRoute(raw, c.edges[i], opts, c.enrichment));
    return compareRoutes(analyzed, opts.preference, c.options.closures.length);
  }, []);

  const calculate = useCallback(async () => {
    if (!origin || !destination) {
      setState((s) => ({ ...s, status: 'error', error: 'Choose both a start point and a destination first.' }));
      return;
    }
    if (haversineM(origin, destination) > CONFIG.maxRouteKm * 1000) {
      setState((s) => ({ ...s, status: 'error', error: `That is over ${CONFIG.maxRouteKm} km as the crow flies; pick a closer destination for walking.` }));
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const opts = optionsRef.current;
    setState((s) => ({ ...s, status: 'routing', error: null, stale: false }));
    const provider = getRoutingProvider();
    try {
      const raws = await provider.route({ origin, destination, ...opts, signal: controller.signal });
      const edges = await Promise.all(raws.map((r) => provider.edgeAttributes(r, controller.signal)));
      if (controller.signal.aborted) return;
      const cached: Cached = { raws, edges, enrichment: null, options: opts };
      cacheRef.current = cached;
      const comparison = analyzeAll(cached, opts);
      setState({ status: 'enriching', error: null, comparison, selectedId: comparison.recommendedId, stale: false });

      // Phase 2: best-effort OSM tag enrichment.
      const wayIds = edges.flatMap((es) => (es ?? []).map((e) => e.wayId).filter((id): id is number => typeof id === 'number'));
      let enrichment: OverpassEnrichment | null = null;
      if (wayIds.length > 0) {
        const allPts = raws.flatMap((r) => r.geometry);
        const bbox = padBbox(bboxOf(allPts), 60);
        const geomBbox = bboxAreaKm2(bbox) <= CONFIG.overpassMaxBboxKm2 ? bbox : null;
        enrichment = await fetchOverpassEnrichment(wayIds, geomBbox, controller.signal);
      }
      if (controller.signal.aborted) return;
      const enrichedCache: Cached = { ...cached, enrichment };
      cacheRef.current = enrichedCache;
      const finalComparison = analyzeAll(enrichedCache, optionsRef.current);
      setState((s) => ({
        status: 'done',
        error: null,
        comparison: finalComparison,
        selectedId: s.selectedId && finalComparison.routes.some((r) => r.raw.id === s.selectedId) ? s.selectedId : finalComparison.recommendedId,
        stale: optionsChanged(optionsRef.current, opts),
      }));
    } catch (err) {
      if (controller.signal.aborted) return;
      const message = err instanceof RoutingError ? err.userMessage : err instanceof Error ? err.message : 'Unknown error';
      setState((s) => ({ ...s, status: 'error', error: message }));
    }
  }, [origin, destination, analyzeAll]);

  // When the slider/options change after routes exist: re-compare instantly on cached routes
  // and mark the result stale (costing changed), then auto-recalculate after a pause.
  useEffect(() => {
    const c = cacheRef.current;
    if (!c || !state.comparison) return;
    if (!optionsChanged(c.options, options)) return;
    const comparison = analyzeAll(c, options);
    setState((s) => ({ ...s, comparison, selectedId: comparison.recommendedId, stale: true }));
    const t = setTimeout(() => void calculate(), 900);
    return () => clearTimeout(t);
  }, [options.preference, options.avoidSteps, closuresKey(options.closures)]);

  const selectRoute = useCallback((id: string) => setState((s) => ({ ...s, selectedId: id })), []);
  const clear = useCallback(() => {
    abortRef.current?.abort();
    cacheRef.current = null;
    setState({ status: 'idle', error: null, comparison: null, selectedId: null, stale: false });
  }, []);

  const selected = state.comparison?.routes.find((r) => r.raw.id === state.selectedId) ?? null;
  return { ...state, selected, calculate, selectRoute, clear };
}

export type PhotoSpotsState = { status: 'idle' | 'loading' | 'done' | 'unavailable'; spots: PhotoSpot[]; retry: () => void };

export function usePhotoSpots(route: AnalyzedRoute | null): PhotoSpotsState {
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  const [state, setState] = useState<PhotoSpotsState>({ status: 'idle', spots: [], retry });
  const key = route ? `${route.raw.id}|${route.raw.encodedShape}` : null;
  useEffect(() => {
    if (!route || !key) {
      setState({ status: 'idle', spots: [], retry });
      return;
    }
    const controller = new AbortController();
    setState({ status: 'loading', spots: [], retry });
    void fetchPhotoSpots(key, route.raw.geometry, controller.signal).then((spots) => {
      if (controller.signal.aborted) return;
      setState(spots ? { status: 'done', spots, retry } : { status: 'unavailable', spots: [], retry });
    });
    return () => controller.abort();
  }, [key, attempt]);
  return state;
}
