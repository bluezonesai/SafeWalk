import { describe, expect, it } from 'vitest';
import { clampPreference, costingForPreference, presetForPreference } from '../routing/costing';

describe('costingForPreference', () => {
  it('prefers sidewalks and penalises alleys more as the slider moves to safety', () => {
    const fast = costingForPreference({ preference: 0, avoidSteps: false, closures: [] });
    const mid = costingForPreference({ preference: 0.5, avoidSteps: false, closures: [] });
    const safe = costingForPreference({ preference: 1, avoidSteps: false, closures: [] });
    expect(fast.sidewalk_factor).toBeGreaterThan(mid.sidewalk_factor);
    expect(mid.sidewalk_factor).toBeGreaterThan(safe.sidewalk_factor);
    expect(safe.alley_factor).toBeGreaterThan(fast.alley_factor);
    expect(safe.step_penalty).toBeGreaterThan(fast.step_penalty);
    expect(safe.use_lit).toBeGreaterThan(fast.use_lit);
    expect(fast.shortest).toBe(true);
    expect(safe.shortest).toBeUndefined();
  });
  it('applies a very large step penalty when avoiding steps', () => {
    expect(costingForPreference({ preference: 0.3, avoidSteps: true, closures: [] }).step_penalty).toBeGreaterThanOrEqual(1000);
  });
  it('clamps invalid preferences', () => {
    expect(clampPreference(-3)).toBe(0);
    expect(clampPreference(7)).toBe(1);
    expect(clampPreference(Number.NaN)).toBe(0.5);
  });
  it('maps slider ranges to presets', () => {
    expect(presetForPreference(0)).toBe('fastest');
    expect(presetForPreference(0.5)).toBe('balanced');
    expect(presetForPreference(1)).toBe('safety');
  });
});
