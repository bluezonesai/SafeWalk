import { describe, expect, it } from 'vitest';
import { offsetPolyline } from '../geo/offset';
import { haversineM } from '../geo/geometry';
import { straightLine } from './fixtures';

describe('offsetPolyline', () => {
  it('shifts a northbound line to the west for a positive (left) offset', () => {
    const line = straightLine(4, 10);
    const left = offsetPolyline(line, 4);
    const right = offsetPolyline(line, -4);
    expect(left[1].lng).toBeLessThan(line[1].lng);
    expect(right[1].lng).toBeGreaterThan(line[1].lng);
    expect(haversineM(left[1], line[1])).toBeCloseTo(4, 0);
    expect(left).toHaveLength(line.length);
  });
  it('is direction-relative: reversing the line flips the side', () => {
    const line = straightLine(4, 10);
    const a = offsetPolyline(line, 4);
    const b = offsetPolyline([...line].reverse(), 4).reverse();
    expect(a[1].lng).toBeLessThan(line[1].lng);
    expect(b[1].lng).toBeGreaterThan(line[1].lng);
  });
  it('returns the input for degenerate cases', () => {
    expect(offsetPolyline([{ lat: 1, lng: 1 }], 3)).toHaveLength(1);
    expect(offsetPolyline(straightLine(3), 0)).toHaveLength(3);
  });
});
