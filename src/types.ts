export interface LatLng {
  lat: number;
  lng: number;
}

export type SafetyPreference = number;
export type RoutePreset = 'fastest' | 'balanced' | 'safety';

export interface RouteOptions {
  preference: SafetyPreference;
  avoidSteps: boolean;
  closures: LatLng[];
}

export interface RouteRequest extends RouteOptions {
  origin: LatLng;
  destination: LatLng;
  signal?: AbortSignal;
}

export interface Maneuver {
  type: number;
  instruction: string;
  streetNames: string[];
  lengthM: number;
  timeS: number;
  beginShapeIndex: number;
  endShapeIndex: number;
}

export interface RawRoute {
  id: string;
  provider: string;
  encodedShape: string;
  geometry: LatLng[];
  distanceM: number;
  durationS: number;
  maneuvers: Maneuver[];
}

export type SidewalkFlag = 'left' | 'right' | 'both' | 'none';

export interface RouteEdge {
  wayId?: number;
  names: string[];
  lengthM: number;
  use: string;
  sidewalk: SidewalkFlag;
  roadClass: string;
  surface?: string;
  lit?: boolean;
  beginShapeIndex: number;
  endShapeIndex: number;
  endNodeType?: string;
  osmTags?: Record<string, string>;
  osmGeometry?: LatLng[];
}

export type Knowledge = 'known' | 'unknown';

export interface EdgeQuality {
  edge: RouteEdge;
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
  infrastructureScore: number | null;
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
  streetName: string | null;
  distanceM: number;
  method: 'osm-tag-and-way-direction' | 'parallel-road-geometry';
}

export type InstructionKind = 'start' | 'turn' | 'continue' | 'cross' | 'steps' | 'arrive' | 'info';

export interface PedestrianInstruction {
  id: string;
  kind: InstructionKind;
  text: string;
  detail: string | null;
  lengthM: number;
  beginShapeIndex: number;
  endShapeIndex: number;
  category: SegmentCategory | null;
  side: SideDetermination | null;
  maneuverType: number | null;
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
  edges: RouteEdge[] | null;
  qualities: EdgeQuality[];
  score: ScoreBreakdown;
  instructions: PedestrianInstruction[];
  spans: SegmentSpan[];
  osmEnriched: boolean;
  limitations: string[];
}

export interface RouteComparison {
  routes: AnalyzedRoute[];
  recommendedId: string;
  rationale: string[];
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
