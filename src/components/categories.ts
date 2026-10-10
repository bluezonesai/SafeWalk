import type { SegmentCategory } from '../types';

export const CATEGORY_COLORS: Record<SegmentCategory, string> = {
  sidewalk: '#15803d',
  footway: '#22c55e',
  'crossing-marked': '#2563eb',
  'crossing-unknown': '#7dd3fc',
  'crossing-unmarked': '#f59e0b',
  steps: '#a855f7',
  'road-sidewalk-both': '#86efac',
  'road-sidewalk-one-side': '#bef264',
  'road-no-sidewalk': '#dc2626',
  'road-unknown': '#9ca3af',
  service: '#fb923c',
  other: '#6b7280',
};

export const CATEGORY_LABELS: Record<SegmentCategory, string> = {
  sidewalk: 'Mapped sidewalk',
  footway: 'Footway / path',
  'crossing-marked': 'Marked or signalized crossing',
  'crossing-unknown': 'Crossing (markings unknown)',
  'crossing-unmarked': 'Unmarked crossing',
  steps: 'Steps',
  'road-sidewalk-both': 'Street, sidewalks both sides',
  'road-sidewalk-one-side': 'Street, sidewalk one side',
  'road-no-sidewalk': 'Street, no sidewalk mapped',
  'road-unknown': 'Street, sidewalk data unknown',
  service: 'Service way / alley / driveway',
  other: 'Other',
};
