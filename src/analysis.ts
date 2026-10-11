// Route analysis: scoring, instructions, comparison.
import type { EdgeQuality, RouteEdge, ScoreBreakdown, SegmentCategory, InstructionKind, Maneuver, PedestrianInstruction, RawRoute, SideDetermination, AnalyzedRoute, RouteComparison, SafetyPreference, RouteOptions, SegmentSpan } from './types';
import type { RoadWay } from './geo';
import { determineSideFromGeometry, sideFromOsmTagAndDirection } from './geo';
import { axisAngleDeg, makeProjector, projectOntoPolyline, formatDuration } from './geo';
import { clampPreference } from './routing';
import type { OverpassEnrichment } from './data';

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
  const arterial = ARTERIAL.has(edge.roadClass);

  const simple: Record<string, [number, SegmentCategory, string]> = {
    sidewalk: [Q.sidewalk, 'sidewalk', 'Separately mapped sidewalk'],
    footway: [Q.footway, 'footway', 'Mapped footway'],
    pedestrian: [Q.pedestrian, 'footway', 'Pedestrian street/area'],
    path: [Q.path, 'footway', 'Mapped path'],
    bridleway: [Q.path, 'footway', 'Mapped path'],
    living_street: [Q.livingStreet, 'road-sidewalk-both', 'Living street (shared, low speed)'],
    alley: [Q.alley, 'service', 'Alley'],
    driveway: [Q.driveway, 'service', 'Driveway'],
    parking_aisle: [Q.parkingAisle, 'service', 'Parking aisle'],
    service_road: [Q.serviceRoad, 'service', 'Service road'],
    culdesac: [Q.serviceRoad, 'service', 'Service road'],
    cycleway: [Q.cycleway, 'footway', 'Cycleway (shared use)'],
    track: [Q.track, 'other', 'Track'],
  };
  if (edge.use in simple) {
    const [q, cat, note] = simple[edge.use];
    return { edge, quality: q, knowledge: 'known', category: cat, notes: [note] };
  }
  if (edge.use === 'steps') {
    return { edge, quality: avoidSteps ? Q.stepsWhenAvoiding : Q.steps, knowledge: 'known', category: 'steps', notes: [avoidSteps ? 'Steps (you asked to avoid these)' : 'Steps'] };
  }
  if (edge.use === 'pedestrian_crossing') {
    const kind = crossingKindFromTags(tags);
    if (kind === 'signalized') return { edge, quality: Q.crossingSignalized, knowledge: 'known', category: 'crossing-marked', notes: ['Signalized crossing'] };
    if (kind === 'marked') return { edge, quality: Q.crossingMarked, knowledge: 'known', category: 'crossing-marked', notes: ['Marked crossing'] };
    if (kind === 'unmarked') return { edge, quality: Q.crossingUnmarked, knowledge: 'known', category: 'crossing-unmarked', notes: ['Crossing mapped as unmarked'] };
    return { edge, quality: Q.crossingUnknown, knowledge: tags ? 'known' : 'unknown', category: 'crossing-unknown', notes: [tags ? 'Mapped crossing, marking type not tagged' : 'Mapped crossing, marking details unavailable'] };
  }
  if (edge.use === 'road' || edge.use === 'ramp' || edge.use === 'turn_channel') {
    const r = classifyRoad(edge, arterial);
    return { edge, ...r };
  }
  return { edge, quality: Q.other, knowledge: 'unknown', category: 'other', notes: [`Unrecognised segment type: ${edge.use}`] };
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
    notes.push('Engine: sidewalk on one side only');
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

export const ManeuverType = {
  None: 0,
  Start: 1,
  StartRight: 2,
  StartLeft: 3,
  Destination: 4,
  DestinationRight: 5,
  DestinationLeft: 6,
  Becomes: 7,
  Continue: 8,
  SlightRight: 9,
  Right: 10,
  SharpRight: 11,
  UturnRight: 12,
  UturnLeft: 13,
  SharpLeft: 14,
  Left: 15,
  SlightLeft: 16,
  StayStraight: 22,
  StayRight: 23,
  StayLeft: 24,
  ElevatorEnter: 39,
  StepsEnter: 40,
  EscalatorEnter: 41,
} as const;

const START_TYPES = new Set<number>([1, 2, 3]);
const ARRIVE_TYPES = new Set<number>([4, 5, 6]);
const SOFT_TYPES = new Set<number>([7, 8, 9, 16, 22, 23, 24]);

export const INSTRUCTION_CONFIG = {
  mergeBelowM: 20,
  mergeSoftManeuverBelowM: 15,
} as const;

interface Chunk {
  mode: 'walk' | 'cross' | 'steps';
  qualities: EdgeQuality[];
}

function stripPeriod(s: string): string {
  return s.replace(/\.\s*$/, '');
}

function kindFor(type: number): InstructionKind {
  if (START_TYPES.has(type)) return 'start';
  if (ARRIVE_TYPES.has(type)) return 'arrive';
  if (SOFT_TYPES.has(type)) return 'continue';
  if (type === ManeuverType.StepsEnter) return 'steps';
  return 'turn';
}

function dominantCategory(qs: EdgeQuality[]): SegmentCategory | null {
  const len: Partial<Record<SegmentCategory, number>> = {};
  for (const q of qs) len[q.category] = (len[q.category] ?? 0) + q.edge.lengthM;
  let best: SegmentCategory | null = null;
  let bestLen = -1;
  for (const [cat, l] of Object.entries(len) as [SegmentCategory, number][]) {
    if (l > bestLen) {
      best = cat;
      bestLen = l;
    }
  }
  return best;
}

function sumLen(qs: EdgeQuality[]): number {
  return qs.reduce((s, q) => s + q.edge.lengthM, 0);
}

function namesOf(qs: EdgeQuality[]): string[] {
  const out: string[] = [];
  for (const q of qs) for (const n of q.edge.names) if (!out.includes(n)) out.push(n);
  return out;
}

function crossingDetail(qs: EdgeQuality[]): string {
  const cats = new Set(qs.map((q) => q.category));
  if (cats.has('crossing-marked')) {
    const signal = qs.some((q) => q.notes.some((n) => n.startsWith('Signalized')));
    return signal ? 'Signalized pedestrian crossing (OSM)' : 'Marked pedestrian crossing (OSM)';
  }
  if (cats.has('crossing-unmarked')) return 'Mapped crossing with no markings (OSM crossing=unmarked)';
  const anyTags = qs.some((q) => q.edge.osmTags);
  return anyTags ? 'Mapped crossing; marking type not tagged in OSM' : 'Mapped crossing; marking details unavailable';
}

export function crossedStreetName(crossingGeometry: RawRoute['geometry'], roads: RoadWay[] | null): string | null {
  if (!roads || crossingGeometry.length < 2) return null;
  const mid = crossingGeometry[Math.floor(crossingGeometry.length / 2)];
  const project = makeProjector(mid);
  const s = project(crossingGeometry[0]);
  const e = project(crossingGeometry[crossingGeometry.length - 1]);
  const dir = { x: e.x - s.x, y: e.y - s.y };
  let best: { name: string; dist: number } | null = null;
  for (const road of roads) {
    if (!road.name || road.geometry.length < 2) continue;
    const line = road.geometry.map(project);
    const proj = projectOntoPolyline(project(mid), line);
    if (!proj || proj.distance > 12) continue;
    const a = line[proj.segmentIndex];
    const b = line[proj.segmentIndex + 1];
    if (axisAngleDeg({ x: b.x - a.x, y: b.y - a.y }, dir) < 45) continue;
    if (!best || proj.distance < best.dist) best = { name: road.name, dist: proj.distance };
  }
  return best?.name ?? null;
}

function infraDetail(
  qs: EdgeQuality[],
  geometry: RawRoute['geometry'],
  roads: RoadWay[] | null,
  fallbackNames: string[],
): { detail: string; side: SideDetermination | null; limitation: string | null } {
  const cat = dominantCategory(qs);
  const roadQs = qs.filter((q) => q.edge.use === 'road' || q.edge.use === 'ramp' || q.edge.use === 'turn_channel');
  const names = namesOf(qs);
  const streetName = names[0] ?? fallbackNames[0] ?? null;

  if (cat === 'sidewalk') {
    const first = qs[0].edge.beginShapeIndex;
    const last = qs[qs.length - 1].edge.endShapeIndex;
    const slice = geometry.slice(first, last + 1);
    const side = roads ? determineSideFromGeometry(slice, names.length ? names : fallbackNames, roads) : null;
    if (side) {
      const of = side.streetName ? ` of ${side.streetName}` : '';
      return { detail: `Follow the ${side.side}-hand sidewalk${of} (derived from map geometry).`, side, limitation: null };
    }
    return {
      detail: 'Follow the mapped sidewalk.',
      side: null,
      limitation: roads ? 'Side of street could not be determined reliably from map geometry.' : 'Side of street unavailable (road geometry not loaded).',
    };
  }
  if (cat === 'footway') {
    return { detail: 'Dedicated pedestrian path.', side: null, limitation: null };
  }
  if (cat === 'service') {
    return { detail: `Shared service way (${qs[0].notes[0]?.toLowerCase() ?? 'service road'}); no sidewalk mapped.`, side: null, limitation: null };
  }
  if (roadQs.length > 0) {
    const flags = new Set(roadQs.map((q) => q.category));
    if (flags.size === 1 && flags.has('road-sidewalk-both')) {
      return { detail: 'Sidewalks are mapped on both sides of this street.', side: null, limitation: null };
    }
    if (flags.size === 1 && flags.has('road-sidewalk-one-side')) {
      // Determine side per edge from OSM tag + way direction; require agreement across the chunk.
      const sides = new Set<string>();
      let det: SideDetermination | null = null;
      for (const q of roadQs) {
        const slice = geometry.slice(q.edge.beginShapeIndex, q.edge.endShapeIndex + 1);
        const d = sideFromOsmTagAndDirection(slice, q.edge.osmTags, q.edge.osmGeometry, streetName);
        if (!d) {
          sides.add('?');
          continue;
        }
        sides.add(d.side);
        det = det ?? d;
      }
      if (det && sides.size === 1) {
        return { detail: `Sidewalk is mapped on your ${det.side} side only; walk on that side (from OSM tags and way direction).`, side: det, limitation: null };
      }
      return {
        detail: 'A sidewalk is mapped on one side of this street only; which side relative to you could not be determined.',
        side: null,
        limitation: roadQs.some((q) => q.edge.osmGeometry) ? 'Mixed or ambiguous one-sided sidewalk tags along this stretch.' : 'Side of street unavailable (OSM way direction not loaded).',
      };
    }
    if (flags.size === 1 && flags.has('road-no-sidewalk')) {
      return { detail: 'No sidewalk is mapped on this street; take extra care.', side: null, limitation: null };
    }
    if (flags.has('road-unknown') && flags.size === 1) {
      return { detail: 'Sidewalk-side information is unavailable for this segment.', side: null, limitation: 'Neither the routing engine nor loaded OSM tags record a sidewalk for this street.' };
    }
    return { detail: 'Sidewalk coverage varies along this stretch.', side: null, limitation: 'Mixed sidewalk data along this stretch.' };
  }
  return { detail: '', side: null, limitation: null };
}

export function buildInstructions(
  route: RawRoute,
  qualities: EdgeQuality[] | null,
  roads: RoadWay[] | null,
): PedestrianInstruction[] {
  if (!qualities || qualities.length === 0) {
    return route.maneuvers.map((m, i) => ({
      id: `m${i}`,
      kind: kindFor(m.type),
      text: stripPeriod(m.instruction),
      detail: null,
      lengthM: m.lengthM,
      beginShapeIndex: m.beginShapeIndex,
      endShapeIndex: m.endShapeIndex,
      category: null,
      side: null,
      maneuverType: m.type,
      limitation: 'Sidewalk-level detail unavailable for this route; showing road-level directions only.',
    }));
  }

  const out: PedestrianInstruction[] = [];
  let counter = 0;
  const nextId = () => `i${counter++}`;

  for (const m of route.maneuvers) {
    const kind = kindFor(m.type);
    if (kind === 'arrive') {
      out.push({
        id: nextId(),
        kind,
        text: stripPeriod(m.instruction),
        detail: null,
        lengthM: 0,
        beginShapeIndex: m.beginShapeIndex,
        endShapeIndex: m.endShapeIndex,
        category: null,
        side: null,
        maneuverType: m.type,
        limitation: null,
      });
      continue;
    }
    const inRange = qualities.filter(
      (q) => q.edge.beginShapeIndex >= m.beginShapeIndex && q.edge.endShapeIndex <= m.endShapeIndex && q.edge.lengthM > 0,
    );
    const chunks = chunkEdges(inRange);
    if (chunks.length === 0) {
      out.push(plainInstruction(nextId(), m, kind));
      continue;
    }
    chunks.forEach((chunk, idx) => {
      const begin = chunk.qualities[0].edge.beginShapeIndex;
      const end = chunk.qualities[chunk.qualities.length - 1].edge.endShapeIndex;
      const lengthM = sumLen(chunk.qualities);
      if (chunk.mode === 'cross') {
        const crossed = crossedStreetName(route.geometry.slice(begin, end + 1), roads);
        out.push({
          id: nextId(),
          kind: 'cross',
          text: crossed ? `Cross ${crossed} at the mapped pedestrian crossing` : 'Cross at the mapped pedestrian crossing',
          detail: crossingDetail(chunk.qualities),
          lengthM,
          beginShapeIndex: begin,
          endShapeIndex: end,
          category: dominantCategory(chunk.qualities),
          side: null,
          maneuverType: idx === 0 ? m.type : null,
          limitation: null,
        });
        return;
      }
      if (chunk.mode === 'steps') {
        const count = chunk.qualities.find((q) => q.edge.osmTags?.step_count)?.edge.osmTags?.step_count;
        out.push({
          id: nextId(),
          kind: 'steps',
          text: idx === 0 && kind === 'turn' ? `${stripPeriod(m.instruction)} (steps)` : 'Take the steps',
          detail: count ? `${count} steps mapped in OSM` : 'Mapped as steps',
          lengthM,
          beginShapeIndex: begin,
          endShapeIndex: end,
          category: 'steps',
          side: null,
          maneuverType: idx === 0 ? m.type : null,
          limitation: null,
        });
        return;
      }
      const info = infraDetail(chunk.qualities, route.geometry, roads, m.streetNames);
      let text: string;
      let k: InstructionKind;
      if (idx === 0) {
        text = stripPeriod(m.instruction);
        k = kind;
      } else {
        const cat = dominantCategory(chunk.qualities);
        const name = namesOf(chunk.qualities)[0] ?? m.streetNames[0];
        if (cat === 'sidewalk') text = name ? `Continue along the sidewalk on ${name}` : 'Continue along the mapped sidewalk';
        else if (cat === 'footway') text = 'Continue on the pedestrian path';
        else text = name ? `Continue on ${name}` : 'Continue straight';
        k = 'continue';
      }
      out.push({
        id: nextId(),
        kind: k,
        text,
        detail: info.detail || null,
        lengthM,
        beginShapeIndex: begin,
        endShapeIndex: end,
        category: dominantCategory(chunk.qualities),
        side: info.side,
        maneuverType: idx === 0 ? m.type : null,
        limitation: info.limitation,
      });
    });
  }
  return mergeTiny(out);
}

function plainInstruction(id: string, m: Maneuver, kind: InstructionKind): PedestrianInstruction {
  return {
    id,
    kind,
    text: stripPeriod(m.instruction),
    detail: null,
    lengthM: m.lengthM,
    beginShapeIndex: m.beginShapeIndex,
    endShapeIndex: m.endShapeIndex,
    category: null,
    side: null,
    maneuverType: m.type,
    limitation: 'No segment attributes matched this maneuver.',
  };
}

function chunkEdges(qs: EdgeQuality[]): Chunk[] {
  const chunks: Chunk[] = [];
  for (const q of qs) {
    const mode: Chunk['mode'] = q.category.startsWith('crossing') ? 'cross' : q.category === 'steps' ? 'steps' : 'walk';
    const last = chunks[chunks.length - 1];
    if (last && last.mode === mode) last.qualities.push(q);
    else chunks.push({ mode, qualities: [q] });
  }
  return chunks;
}

export function mergeTiny(list: PedestrianInstruction[]): PedestrianInstruction[] {
  const out: PedestrianInstruction[] = [];
  for (const ins of list) {
    const prev = out[out.length - 1];
    const softEngine = ins.maneuverType !== null && SOFT_TYPES.has(ins.maneuverType) && ins.lengthM < INSTRUCTION_CONFIG.mergeSoftManeuverBelowM;
    const tinyContinue = ins.kind === 'continue' && ins.maneuverType === null && ins.lengthM < INSTRUCTION_CONFIG.mergeBelowM;
    if (prev && prev.kind !== 'arrive' && prev.kind !== 'cross' && ins.kind !== 'cross' && ins.kind !== 'steps' && ins.kind !== 'arrive' && (softEngine || tinyContinue)) {
      prev.lengthM += ins.lengthM;
      prev.endShapeIndex = ins.endShapeIndex;
      if (!prev.limitation && ins.limitation) prev.limitation = ins.limitation;
      continue;
    }
    out.push({ ...ins });
  }
  return out;
}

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

/** Plain-language spoken cue for an instruction; distance (m) is optional ("In 40 metres, …"). */
export function speechCue(ins: PedestrianInstruction, distanceM?: number): string {
  const lead = distanceM !== undefined && distanceM >= 10 ? `In ${Math.round(distanceM / 5) * 5} metres, ` : '';
  const body = ins.text.replace(/^(Turn|Walk|Continue|Cross|Keep|Take|Head|Make)/, (m) => m.toLowerCase());
  const side = ins.side ? ` Use the ${ins.side.side} sidewalk.` : '';
  const detail = ins.kind === 'cross' && ins.detail ? ` ${ins.detail.replace(/\s*\(OSM\)/, '')}.` : '';
  const text = `${lead}${lead ? body : ins.text}.${detail}${side}`;
  return text.replace(/\.\./g, '.');
}
