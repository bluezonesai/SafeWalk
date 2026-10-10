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
  it('round-trips', () => {
    const url = writeUrlState({ lat: 37.7222, lng: -122.449 }, { lat: 37.73, lng: -122.44 }, { preference: 0.25, avoidSteps: false });
    const s = readUrlState(url);
    expect(s.origin?.lat).toBeCloseTo(37.7222, 4);
    expect(s.options.preference).toBe(0.25);
    expect(s.options.avoidSteps).toBeUndefined();
  });
});
