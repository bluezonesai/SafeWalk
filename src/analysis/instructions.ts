import type { EdgeQuality, InstructionKind, Maneuver, PedestrianInstruction, RawRoute, SegmentCategory, SideDetermination } from '../types';
import type { RoadWay } from '../geo/sideOfStreet';
import { determineSideFromGeometry, sideFromOsmTagAndDirection } from '../geo/sideOfStreet';
import { axisAngleDeg, makeProjector, projectOntoPolyline } from '../geo/geometry';

/** Valhalla maneuver type codes we care about. */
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
  /** Merge "continue" chunks shorter than this into the previous instruction. */
  mergeBelowM: 20,
  /** Merge soft engine maneuvers (slight/stay/becomes) shorter than this. */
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

/**
 * Name the street a crossing spans: the nearest road (≤ 12 m from the crossing midpoint)
 * whose axis is at least 45° from the crossing direction. Returns null when unsure.
 */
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

/** Describe sidewalk situation for a walk chunk and try to derive the side of street. */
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

/**
 * Turn routing-engine maneuvers plus per-edge attributes into pedestrian instructions.
 * If `qualities` is null (no edge data), engine maneuvers are returned with an explicit limitation.
 */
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

/** Fold very short continue/soft-maneuver instructions into the previous one so users are not flooded. */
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
