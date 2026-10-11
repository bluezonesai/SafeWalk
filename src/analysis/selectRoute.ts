import type { AnalyzedRoute, RouteComparison, SafetyPreference } from '../types';
import { clampPreference } from '../routing/costing';
import { formatDuration } from '../geo/geometry';

/**
 * Selection cost = (1 − w) × (duration / fastestDuration) + w × (1 − score / 100)
 * where w is the slider value (0 = fastest, 1 = safety). Lowest cost wins.
 * A route without a score is treated as score 50 and flagged in the rationale.
 */
export const SELECTION_CONFIG = { unknownScoreValue: 50 } as const;

export function selectionCost(route: AnalyzedRoute, fastestDurationS: number, w: number): number {
  const score = route.score.infrastructureScore ?? SELECTION_CONFIG.unknownScoreValue;
  const timeRatio = fastestDurationS > 0 ? route.raw.durationS / fastestDurationS : 1;
  return (1 - w) * timeRatio + w * (1 - score / 100);
}

export function compareRoutes(routes: AnalyzedRoute[], preference: SafetyPreference, closures = 0): RouteComparison {
  if (routes.length === 0) throw new Error('compareRoutes requires at least one route');
  const w = clampPreference(preference);
  const fastest = routes.reduce((a, b) => (b.raw.durationS < a.raw.durationS ? b : a));
  const scored = routes.map((r) => ({ r, cost: selectionCost(r, fastest.raw.durationS, w) }));
  scored.sort((a, b) => a.cost - b.cost);
  const best = scored[0].r;
  const rationale: string[] = [];
  if (closures > 0) {
    rationale.push(`${closures} simulated closure${closures > 1 ? 's' : ''} (demo marker${closures > 1 ? 's' : ''} you placed) ${closures > 1 ? 'were' : 'was'} excluded from the walking network before routing.`);
  }

  if (routes.length === 1) {
    rationale.push('The routing service returned only one pedestrian route for these points, so no alternatives were compared.');
    rationale.push(
      `This route was computed with ${w === 0 ? 'fastest' : w === 1 ? 'safety-focused' : 'blended'} pedestrian costing (sidewalk and footway preference scaled by the slider).`,
    );
    if (best.score.infrastructureScore === null) rationale.push('No segment attributes were available, so no infrastructure score could be computed.');
    return { routes, recommendedId: best.raw.id, rationale, singleRouteOnly: true };
  }

  const safest = routes.reduce((a, b) => ((b.score.infrastructureScore ?? -1) > (a.score.infrastructureScore ?? -1) ? b : a));
  const bestScore = best.score.infrastructureScore;
  const dt = best.raw.durationS - fastest.raw.durationS;
  if (best === fastest && best === safest) {
    rationale.push('This route is both the fastest and has the highest infrastructure score of the alternatives returned.');
  } else if (best === fastest) {
    rationale.push(`Fastest of ${routes.length} alternatives at ${formatDuration(best.raw.durationS)}.`);
    if (safest.score.infrastructureScore !== null && bestScore !== null) {
      rationale.push(
        `An alternative scores ${safest.score.infrastructureScore} vs ${bestScore} on infrastructure but takes ${formatDuration(safest.raw.durationS - fastest.raw.durationS)} longer; with the slider at ${Math.round(w * 100)}% safety that trade-off was not worth it.`,
      );
    }
  } else {
    rationale.push(
      `Chosen over the fastest route because its infrastructure score is ${bestScore ?? 'n/a'} vs ${fastest.score.infrastructureScore ?? 'n/a'}, ${dt < 30 ? 'with virtually no extra walking time' : `at a cost of ${formatDuration(dt)} extra walking`}.`,
    );
  }
  if (routes.some((r) => r.score.infrastructureScore === null)) {
    rationale.push('At least one alternative has no segment data; it was treated as a neutral 50 score for comparison.');
  }
  const unknownShare = 100 - best.score.dataConfidence;
  if (unknownShare > 50) rationale.push(`Note: ${unknownShare}% of the recommended route lacks sidewalk-level data, so the score has low confidence.`);
  rationale.push(`Formula: (1 − w)·time ratio + w·(1 − score/100), w = ${w.toFixed(2)}.`);
  return { routes, recommendedId: best.raw.id, rationale, singleRouteOnly: false };
}
