import type { AnalyzedRoute, EdgeQuality, RawRoute, RouteEdge, RouteOptions, SegmentSpan } from '../types';
import type { OverpassEnrichment } from '../data/overpass';
import { classifyEdge, emptyScore, scoreRoute } from './scoring';
import { buildInstructions } from './instructions';

/** Attach OSM tags from Overpass to edges (returns new edge objects). */
export function enrichEdges(edges: RouteEdge[], enrichment: OverpassEnrichment | null): RouteEdge[] {
  if (!enrichment) return edges;
  return edges.map((e) => {
    const tags = e.wayId !== undefined ? enrichment.tagsByWay.get(e.wayId) : undefined;
    const geom = e.wayId !== undefined ? enrichment.geometryByWay.get(e.wayId) : undefined;
    if (!tags && !geom) return e;
    return { ...e, ...(tags ? { osmTags: tags } : {}), ...(geom ? { osmGeometry: geom } : {}) };
  });
}

export function buildSpans(qualities: EdgeQuality[]): SegmentSpan[] {
  const spans: SegmentSpan[] = [];
  for (const q of qualities) {
    const last = spans[spans.length - 1];
    if (last && last.category === q.category && last.knowledge === q.knowledge && last.endShapeIndex === q.edge.beginShapeIndex) {
      last.endShapeIndex = q.edge.endShapeIndex;
      last.lengthM += q.edge.lengthM;
    } else {
      spans.push({
        category: q.category,
        knowledge: q.knowledge,
        beginShapeIndex: q.edge.beginShapeIndex,
        endShapeIndex: q.edge.endShapeIndex,
        lengthM: q.edge.lengthM,
      });
    }
  }
  return spans;
}

export function analyzeRoute(
  raw: RawRoute,
  edges: RouteEdge[] | null,
  options: RouteOptions,
  enrichment: OverpassEnrichment | null,
): AnalyzedRoute {
  const limitations: string[] = [];
  if (!edges) {
    limitations.push('The routing engine returned a route but no per-segment attributes, so sidewalk, crossing and side-of-street details are unavailable.');
    return {
      raw,
      edges: null,
      qualities: [],
      score: emptyScore(),
      instructions: buildInstructions(raw, null, null),
      spans: [],
      osmEnriched: false,
      limitations,
    };
  }
  const enriched = enrichEdges(edges, enrichment);
  const qualities = enriched.map((e) => classifyEdge(e, options.avoidSteps));
  const score = scoreRoute(qualities, options.avoidSteps);
  const roads = enrichment && enrichment.roads.length > 0 ? enrichment.roads : null;
  const instructions = buildInstructions(raw, qualities, roads);
  const spans = buildSpans(qualities);
  const osmEnriched = enrichment !== null && enriched.some((e) => e.osmTags);

  if (!osmEnriched) {
    limitations.push('OpenStreetMap tag details (crossing markings, explicit "no sidewalk" tags) could not be loaded from Overpass; unknown segments are reported as unknown, not as safe.');
  } else if (!roads) {
    limitations.push('Road centreline geometry was not loaded (route area too large or Overpass partial), so sidewalk side-of-street was derived only from routing-engine flags.');
  }
  if (score.dataConfidence < 50) {
    limitations.push(`Only ${score.dataConfidence}% of this route has sidewalk-level infrastructure data.`);
  }
  if (instructions.some((i) => i.limitation?.startsWith('Side of street'))) {
    limitations.push('Some sidewalk segments could not be assigned a side of street reliably.');
  }
  return { raw, edges: enriched, qualities, score, instructions, spans, osmEnriched, limitations };
}
