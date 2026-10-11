import { describe, expect, it } from 'vitest';
import { readUrlState, writeUrlState } from '../urlState';

describe('urlState', () => {
  it('parses valid params and ignores invalid ones', () => {
    const s = readUrlState('?from=37.7222,-122.449&to=garbage&safety=80&steps=avoid&go=1');
    expect(s.origin).toEqual({ lat: 37.7222, lng: -122.449 });
    expect(s.destination).toBeNull();
    expect(s.options).toEqual({ preference: 0.8, avoidSteps: true });
    expect(s.auto).toBe(true);
  });
  it('parses and writes simulated closures', () => {
    const s = readUrlState('?closures=37.7230,-122.4469;bad');
    expect(s.options.closures).toEqual([{ lat: 37.723, lng: -122.4469 }]);
    const url = writeUrlState(null, null, { preference: 0.5, avoidSteps: false, closures: [{ lat: 37.723, lng: -122.4469 }] });
    expect(url).toContain('closures=37.72300%2C-122.44690');
  });
  it('round-trips', () => {
    const url = writeUrlState({ lat: 37.7222, lng: -122.449 }, { lat: 37.73, lng: -122.44 }, { preference: 0.25, avoidSteps: false, closures: [] });
    const s = readUrlState(url);
    expect(s.origin?.lat).toBeCloseTo(37.7222, 4);
    expect(s.options.preference).toBe(0.25);
    expect(s.options.avoidSteps).toBeUndefined();
  });
});
