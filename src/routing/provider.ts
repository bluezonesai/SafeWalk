import type { RawRoute, RouteEdge, RouteRequest } from '../types';

/**
 * Minimal routing adapter. Swap implementations (hosted Valhalla, local Valhalla,
 * OSRM foot, ...) without touching the UI or the analysis layer.
 */
export interface RoutingProvider {
  readonly name: string;
  readonly attribution: string;
  /** Returns the primary route first, then any alternates. Throws RoutingError on failure. */
  route(req: RouteRequest): Promise<RawRoute[]>;
  /**
   * Returns per-edge map attributes for a route, or null if the provider
   * cannot supply them. Must never fabricate attributes.
   */
  edgeAttributes(route: RawRoute, signal?: AbortSignal): Promise<RouteEdge[] | null>;
}
