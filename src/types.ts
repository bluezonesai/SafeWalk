export interface LatLng {
  lat: number;
  lng: number;
}

/** 0 = fastest, 0.5 = balanced, 1 = safety-focused. */
export type SafetyPreference = number;
export type RoutePreset = 'fastest' | 'balanced' | 'safety';

export interface RouteOptions {
  preference: SafetyPreference;
  avoidSteps: boolean;
  /** User-placed SIMULATED closures (demo feature); the engine avoids edges near these points. */
  closures: LatLng[];
}

export interface RouteRequest extends RouteOptions {
  origin: LatLng;
  destination: LatLng;
  signal?: AbortSignal;
}

/** One routing-engine maneuver (Valhalla "maneuver"), normalised. */
export interface Maneuver {
  type: number;
  instruction: string;
  streetNames: string[];
  lengthM: number;
  timeS: number;
  beginShapeIndex: number;
  endShapeIndex: number;
}

/** A route as returned by the routing provider, before pedestrian analysis. */
export interface RawRoute {
  id: string;
  provider: string;
  encodedShape: string;
  geometry: LatLng[];
  distanceM: number;
  durationS: number;
  maneuvers: Maneuver[];
}

/** Valhalla reports sidewalk presence relative to the direction of travel. */
export type SidewalkFlag = 'left' | 'right' | 'both' | 'none';

/** One graph edge the route traverses, with map attributes from the routing engine. */
export interface RouteEdge {
  wayId?: number;
  names: string[];
  lengthM: number;
  /** Valhalla "use": road, sidewalk, footway, pedestrian_crossing, steps, path, alley, driveway, ... */
  use: string;
  sidewalk: SidewalkFlag;
  roadClass: string;
  surface?: string;
  lit?: boolean;
  beginShapeIndex: number;
  endShapeIndex: number;
  endNodeType?: string;
  /** Raw OSM tags for the way, if Overpass enrichment succeeded. */
  osmTags?: Record<string, string>;
  /** OSM way node geometry (in OSM node order), if Overpass enrichment succeeded. */
  osmGeometry?: LatLng[];
}

export type Knowledge = 'known' | 'unknown';

export interface EdgeQuality {
  edge: RouteEdge;
  /** 0..1 infrastructure quality used in the score formula. */
  quality: number;
  knowledge: Knowledge;
  category: SegmentCategory;
  notes: string[];
}

export type SegmentCategory =
  | 'sidewalk'
  | 'footway'
  | 'crossing-marked'
  | 'crossing-unmarked'
  | 'crossing-unknown'
  | 'steps'
  | 'road-sidewalk-both'
  | 'road-sidewalk-one-side'
  | 'road-no-sidewalk'
  | 'road-unknown'
  | 'service'
  | 'other';

export interface ScoreBreakdown {
  /** 0..100 length-weighted infrastructure score, or null if no edge data. */
  infrastructureScore: number | null;
  /** 0..100 share of route length with sidewalk-level detail. */
  dataConfidence: number;
  knownLengthM: number;
  totalLengthM: number;
  categoryLengthM: Partial<Record<SegmentCategory, number>>;
  crossings: { marked: number; unmarked: number; unknown: number };
  stepsCount: number;
  penalties: { label: string; points: number }[];
}

export type SideOfStreet = 'left' | 'right';

export interface SideDetermination {
  side: SideOfStreet;
  /** Name of the street whose side we determined. */
  streetName: string | null;
  distanceM: number;
  method: 'osm-tag-and-way-direction' | 'parallel-road-geometry';
}

export type InstructionKind = 'start' | 'turn' | 'continue' | 'cross' | 'steps' | 'arrive' | 'info';

export interface PedestrianInstruction {
  id: string;
  kind: InstructionKind;
  text: string;
  /** Secondary line: infrastructure note or limitation. */
  detail: string | null;
  lengthM: number;
  beginShapeIndex: number;
  endShapeIndex: number;
  category: SegmentCategory | null;
  side: SideDetermination | null;
  /** Underlying engine maneuver type, if any. */
  maneuverType: number | null;
  /** Explicit limitation flags for honest display. */
  limitation: string | null;
}

export interface SegmentSpan {
  category: SegmentCategory;
  knowledge: Knowledge;
  beginShapeIndex: number;
  endShapeIndex: number;
  lengthM: number;
}

export interface AnalyzedRoute {
  raw: RawRoute;
  /** Null when the engine could not supply edge attributes (trace failed). */
  edges: RouteEdge[] | null;
  qualities: EdgeQuality[];
  score: ScoreBreakdown;
  instructions: PedestrianInstruction[];
  spans: SegmentSpan[];
  /** Whether OSM tags were merged in from Overpass. */
  osmEnriched: boolean;
  /** Human-readable limitations surfaced to the user. */
  limitations: string[];
}

export interface RouteComparison {
  routes: AnalyzedRoute[];
  recommendedId: string;
  /** Why the recommended route was chosen (plain language). */
  rationale: string[];
  /** True when the provider returned only a single route. */
  singleRouteOnly: boolean;
}

export interface GeocodeResult {
  displayName: string;
  shortName: string;
  lat: number;
  lng: number;
  osmType: string;
  osmId: number;
}
