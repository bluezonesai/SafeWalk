import type { EdgeQuality, Knowledge, RouteEdge, ScoreBreakdown, SegmentCategory } from '../types';

/**
 * Infrastructure score configuration. Every number here is a *policy choice*,
 * not a measured probability. See docs/ARCHITECTURE.md § Scoring.
 *
 * quality: 0..1 per-metre value for each segment category.
 * Unknown segments get a deliberately low value so that missing data never
 * counts as safe, and they lower the separate data-confidence figure.
 */
export const SCORING_CONFIG = {
  quality: {
    sidewalk: 1.0,
    footway: 0.95,
    pedestrian: 0.95,
    path: 0.8,
    crossingSignalized: 0.95,
    crossingMarked: 0.9,
    crossingUnknown: 0.7,
    crossingUnmarked: 0.5,
    steps: 0.7,
    stepsWhenAvoiding: 0.1,
    roadSidewalkBoth: 0.9,
    roadSidewalkSeparate: 0.85,
    roadSidewalkOneSide: 0.75,
    livingStreet: 0.75,
    roadUnknownResidential: 0.4,
    roadUnknownArterial: 0.25,
    roadNoSidewalkResidential: 0.3,
    roadNoSidewalkArterial: 0.1,
    serviceRoad: 0.5,
    driveway: 0.4,
    parkingAisle: 0.4,
    alley: 0.3,
    cycleway: 0.6,
    track: 0.5,
    other: 0.4,
  },
  /** Points subtracted per occurrence, total capped at maxPenalty. */
  penalties: {
    unmarkedCrossing: 2,
    unknownCrossing: 1,
    stepsWhenAvoiding: 10,
  },
  maxPenalty: 25,
} as const;

const ARTERIAL = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);
const Q = SCORING_CONFIG.quality;

export type CrossingKind = 'signalized' | 'marked' | 'unmarked' | 'unknown';

/** Derive crossing type from OSM tags on the crossing way, if present. */
export function crossingKindFromTags(tags: Record<string, string> | undefined): CrossingKind {
  if (!tags) return 'unknown';
  const crossing = tags.crossing;
  const markings = tags['crossing:markings'];
  if (crossing === 'traffic_signals' || tags['crossing:signals'] === 'yes') return 'signalized';
  if (markings && markings !== 'no') return 'marked';
  if (crossing === 'marked' || crossing === 'zebra') return 'marked';
  if (crossing === 'unmarked' || markings === 'no') return 'unmarked';
  if (crossing === 'uncontrolled') return 'marked'; // legacy tag meaning "marked, no signals"
  return 'unknown';
}

export function classifyEdge(edge: RouteEdge, avoidSteps: boolean): EdgeQuality {
  const tags = edge.osmTags;
  const notes: string[] = [];
  const arterial = ARTERIAL.has(edge.roadClass);
  let quality: number;
  let knowledge: Knowledge = 'known';
  let category: SegmentCategory;

  switch (edge.use) {
    case 'sidewalk':
      quality = Q.sidewalk;
      category = 'sidewalk';
      notes.push('Separately mapped sidewalk');
      break;
    case 'footway':
    case 'pedestrian':
      quality = edge.use === 'footway' ? Q.footway : Q.pedestrian;
      category = 'footway';
      notes.push(edge.use === 'footway' ? 'Mapped footway' : 'Pedestrian street/area');
      break;
    case 'path':
    case 'bridleway':
      quality = Q.path;
      category = 'footway';
      notes.push('Mapped path');
      break;
    case 'pedestrian_crossing': {
      const kind = crossingKindFromTags(tags);
      if (kind === 'signalized') {
        quality = Q.crossingSignalized;
        category = 'crossing-marked';
        notes.push('Signalized crossing');
      } else if (kind === 'marked') {
        quality = Q.crossingMarked;
        category = 'crossing-marked';
        notes.push('Marked crossing');
      } else if (kind === 'unmarked') {
        quality = Q.crossingUnmarked;
        category = 'crossing-unmarked';
        notes.push('Crossing mapped as unmarked');
      } else {
        quality = Q.crossingUnknown;
        category = 'crossing-unknown';
        knowledge = tags ? 'known' : 'unknown';
        notes.push(tags ? 'Mapped crossing, marking type not tagged' : 'Mapped crossing, marking details unavailable');
      }
      break;
    }
    case 'steps':
      quality = avoidSteps ? Q.stepsWhenAvoiding : Q.steps;
      category = 'steps';
      notes.push(avoidSteps ? 'Steps (you asked to avoid these)' : 'Steps');
      break;
    case 'living_street':
      quality = Q.livingStreet;
      category = 'road-sidewalk-both';
      notes.push('Living street (shared, low speed)');
      break;
    case 'alley':
      quality = Q.alley;
      category = 'service';
      notes.push('Alley');
      break;
    case 'driveway':
      quality = Q.driveway;
      category = 'service';
      notes.push('Driveway');
      break;
    case 'parking_aisle':
      quality = Q.parkingAisle;
      category = 'service';
      notes.push('Parking aisle');
      break;
    case 'service_road':
    case 'culdesac':
      quality = Q.serviceRoad;
      category = 'service';
      notes.push('Service road');
      break;
    case 'cycleway':
      quality = Q.cycleway;
      category = 'footway';
      notes.push('Cycleway (shared use)');
      break;
    case 'track':
      quality = Q.track;
      category = 'other';
      notes.push('Track');
      break;
    case 'road':
    case 'ramp':
    case 'turn_channel': {
      const r = classifyRoad(edge, arterial);
      quality = r.quality;
      category = r.category;
      knowledge = r.knowledge;
      notes.push(...r.notes);
      break;
    }
    default:
      quality = Q.other;
      category = 'other';
      knowledge = 'unknown';
      notes.push(`Unrecognised segment type: ${edge.use}`);
  }
  return { edge, quality, knowledge, category, notes };
}

function classifyRoad(edge: RouteEdge, arterial: boolean) {
  const tags = edge.osmTags;
  const osmSidewalk = tags?.sidewalk ?? tags?.['sidewalk:both'];
  const left = tags?.['sidewalk:left'];
  const right = tags?.['sidewalk:right'];
  const notes: string[] = [];
  if (osmSidewalk === 'both' || (left === 'yes' && right === 'yes')) {
    notes.push('OSM: sidewalks on both sides');
    return { quality: Q.roadSidewalkBoth, category: 'road-sidewalk-both' as const, knowledge: 'known' as const, notes };
  }
  if (osmSidewalk === 'separate' || (left === 'separate' && right === 'separate')) {
    notes.push('OSM: sidewalk mapped as a separate way');
    return { quality: Q.roadSidewalkSeparate, category: 'road-sidewalk-both' as const, knowledge: 'known' as const, notes };
  }
  if (osmSidewalk === 'left' || osmSidewalk === 'right' || left === 'yes' || right === 'yes') {
    notes.push('OSM: sidewalk on one side only');
    return { quality: Q.roadSidewalkOneSide, category: 'road-sidewalk-one-side' as const, knowledge: 'known' as const, notes };
  }
  if (osmSidewalk === 'no' || osmSidewalk === 'none' || (left === 'no' && right === 'no')) {
    notes.push('OSM: no sidewalk');
    return {
      quality: arterial ? Q.roadNoSidewalkArterial : Q.roadNoSidewalkResidential,
      category: 'road-no-sidewalk' as const,
      knowledge: 'known' as const,
      notes,
    };
  }
  // Fall back to the routing engine's sidewalk flag.
  if (edge.sidewalk === 'both') {
    notes.push('Engine: sidewalks on both sides');
    return { quality: Q.roadSidewalkBoth, category: 'road-sidewalk-both' as const, knowledge: 'known' as const, notes };
  }
  if (edge.sidewalk === 'left' || edge.sidewalk === 'right') {
    notes.push(`Engine: sidewalk on the ${edge.sidewalk} only`);
    return { quality: Q.roadSidewalkOneSide, category: 'road-sidewalk-one-side' as const, knowledge: 'known' as const, notes };
  }
  notes.push('No sidewalk information mapped for this street');
  return {
    quality: arterial ? Q.roadUnknownArterial : Q.roadUnknownResidential,
    category: 'road-unknown' as const,
    knowledge: 'unknown' as const,
    notes,
  };
}

/** Group consecutive crossing edges into single crossings (a crossing way is usually split at the centreline). */
export function countCrossings(qualities: EdgeQuality[]) {
  const counts = { marked: 0, unmarked: 0, unknown: 0 };
  let prevWasCrossing = false;
  for (const q of qualities) {
    const isCrossing = q.category.startsWith('crossing');
    if (isCrossing && !prevWasCrossing) {
      if (q.category === 'crossing-marked') counts.marked++;
      else if (q.category === 'crossing-unmarked') counts.unmarked++;
      else counts.unknown++;
    }
    prevWasCrossing = isCrossing;
  }
  return counts;
}

export function countSteps(qualities: EdgeQuality[]): number {
  let n = 0;
  let prev = false;
  for (const q of qualities) {
    const s = q.category === 'steps';
    if (s && !prev) n++;
    prev = s;
  }
  return n;
}

/**
 * Score = 100 × Σ(quality_i × length_i) / Σ length_i − penalties, clamped to 0..100.
 * Confidence = 100 × (length of segments with known infrastructure data) / total length.
 */
export function scoreRoute(qualities: EdgeQuality[], avoidSteps: boolean): ScoreBreakdown {
  const totalLengthM = qualities.reduce((s, q) => s + q.edge.lengthM, 0);
  const categoryLengthM: Partial<Record<SegmentCategory, number>> = {};
  let weighted = 0;
  let knownLengthM = 0;
  for (const q of qualities) {
    weighted += q.quality * q.edge.lengthM;
    if (q.knowledge === 'known') knownLengthM += q.edge.lengthM;
    categoryLengthM[q.category] = (categoryLengthM[q.category] ?? 0) + q.edge.lengthM;
  }
  const crossings = countCrossings(qualities);
  const stepsCount = countSteps(qualities);
  const penalties: { label: string; points: number }[] = [];
  if (crossings.unmarked > 0) {
    penalties.push({ label: `${crossings.unmarked} unmarked crossing${crossings.unmarked > 1 ? 's' : ''}`, points: crossings.unmarked * SCORING_CONFIG.penalties.unmarkedCrossing });
  }
  if (crossings.unknown > 0) {
    penalties.push({ label: `${crossings.unknown} crossing${crossings.unknown > 1 ? 's' : ''} with unknown markings`, points: crossings.unknown * SCORING_CONFIG.penalties.unknownCrossing });
  }
  if (avoidSteps && stepsCount > 0) {
    penalties.push({ label: `${stepsCount} flight${stepsCount > 1 ? 's' : ''} of steps (avoid steps on)`, points: stepsCount * SCORING_CONFIG.penalties.stepsWhenAvoiding });
  }
  const penaltyTotal = Math.min(SCORING_CONFIG.maxPenalty, penalties.reduce((s, p) => s + p.points, 0));
  if (totalLengthM === 0 || qualities.length === 0) {
    return { infrastructureScore: null, dataConfidence: 0, knownLengthM: 0, totalLengthM, categoryLengthM, crossings, stepsCount, penalties };
  }
  const base = (100 * weighted) / totalLengthM;
  const infrastructureScore = Math.round(Math.max(0, Math.min(100, base - penaltyTotal)));
  const dataConfidence = Math.round((100 * knownLengthM) / totalLengthM);
  return { infrastructureScore, dataConfidence, knownLengthM, totalLengthM, categoryLengthM, crossings, stepsCount, penalties };
}

export function emptyScore(): ScoreBreakdown {
  return {
    infrastructureScore: null,
    dataConfidence: 0,
    knownLengthM: 0,
    totalLengthM: 0,
    categoryLengthM: {},
    crossings: { marked: 0, unmarked: 0, unknown: 0 },
    stepsCount: 0,
    penalties: [],
  };
}
