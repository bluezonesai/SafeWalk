import type { RouteOptions, RoutePreset, SafetyPreference } from '../types';

/**
 * Valhalla pedestrian costing options derived from the safety-vs-time slider.
 * Documented in docs/ARCHITECTURE.md. Values < 1 for *_factor make that edge type
 * cheaper (preferred); penalties are in seconds.
 */
export interface PedestrianCosting {
  walking_speed: number;
  walkway_factor: number;
  sidewalk_factor: number;
  alley_factor: number;
  driveway_factor: number;
  step_penalty: number;
  use_lit: number;
  use_living_streets: number;
  use_tracks: number;
  use_hills: number;
  shortest?: boolean;
}

const FASTEST: PedestrianCosting = {
  walking_speed: 5.1,
  walkway_factor: 1.0,
  sidewalk_factor: 1.0,
  alley_factor: 1.0,
  driveway_factor: 2.0,
  step_penalty: 0,
  use_lit: 0,
  use_living_streets: 0.5,
  use_tracks: 0.5,
  use_hills: 0.5,
};

const SAFEST: PedestrianCosting = {
  walking_speed: 5.1,
  walkway_factor: 0.4,
  sidewalk_factor: 0.4,
  alley_factor: 5.0,
  driveway_factor: 8.0,
  step_penalty: 90,
  use_lit: 1.0,
  use_living_streets: 0.8,
  use_tracks: 0.2,
  use_hills: 0.3,
};

export function clampPreference(p: SafetyPreference): number {
  if (!Number.isFinite(p)) return 0.5;
  return Math.min(1, Math.max(0, p));
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function costingForPreference(opts: RouteOptions): PedestrianCosting {
  const t = clampPreference(opts.preference);
  const c: PedestrianCosting = {
    walking_speed: FASTEST.walking_speed,
    walkway_factor: round(lerp(FASTEST.walkway_factor, SAFEST.walkway_factor, t)),
    sidewalk_factor: round(lerp(FASTEST.sidewalk_factor, SAFEST.sidewalk_factor, t)),
    alley_factor: round(lerp(FASTEST.alley_factor, SAFEST.alley_factor, t)),
    driveway_factor: round(lerp(FASTEST.driveway_factor, SAFEST.driveway_factor, t)),
    step_penalty: Math.round(lerp(FASTEST.step_penalty, SAFEST.step_penalty, t)),
    use_lit: round(lerp(FASTEST.use_lit, SAFEST.use_lit, t)),
    use_living_streets: round(lerp(FASTEST.use_living_streets, SAFEST.use_living_streets, t)),
    use_tracks: round(lerp(FASTEST.use_tracks, SAFEST.use_tracks, t)),
    use_hills: round(lerp(FASTEST.use_hills, SAFEST.use_hills, t)),
  };
  if (t === 0) c.shortest = true;
  if (opts.avoidSteps) c.step_penalty = 1000;
  return c;
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

export function presetForPreference(p: SafetyPreference): RoutePreset {
  const t = clampPreference(p);
  if (t < 0.25) return 'fastest';
  if (t > 0.75) return 'safety';
  return 'balanced';
}

export const PRESET_VALUES: Record<RoutePreset, number> = { fastest: 0, balanced: 0.5, safety: 1 };
