// Turn-by-turn navigation view.
import { useEffect, useMemo, useState } from 'react';
import { formatDistance, formatDuration, nearestShapeIndex, type GeoState } from '../geo';
import type { AnalyzedRoute, LatLng } from '../types';
import type { PhotoSpot } from '../data';

interface NavigationViewProps {
  route: AnalyzedRoute;
  onExit: () => void;
  onActiveChange: (range: { begin: number; end: number } | null) => void;
  userPosition: LatLng | null;
  geoState: GeoState;
  onToggleGeo: () => void;
  photoSpots: PhotoSpot[];
  onFocusSpot: (s: PhotoSpot) => void;
}

export function NavigationView(props: NavigationViewProps) {
  const { route } = props;
  const steps = route.instructions;
  const [idx, setIdx] = useState(0);
  const current = steps[idx];
  const next = steps[idx + 1] ?? null;

  const cumulative = useMemo(() => {
    const arr: number[] = [];
    let acc = 0;
    for (const s of steps) {
      arr.push(acc);
      acc += s.lengthM;
    }
    return arr;
  }, [steps]);
  const remainingM = Math.max(0, route.raw.distanceM - cumulative[idx]);
  const nearbySpots = useMemo(() => {
    if (!current) return [];
    const lo = current.beginShapeIndex;
    const hi = Math.max(current.endShapeIndex, next?.endShapeIndex ?? current.endShapeIndex);
    return props.photoSpots.filter((s) => s.shapeIndex >= lo && s.shapeIndex <= hi);
  }, [current, next, props.photoSpots]);
  const remainingS = (remainingM / route.raw.distanceM) * route.raw.durationS;

  const { onActiveChange } = props;
  useEffect(() => {
    onActiveChange(current ? { begin: current.beginShapeIndex, end: Math.max(current.beginShapeIndex, current.endShapeIndex) } : null);
    return () => onActiveChange(null);
  }, [current, onActiveChange]);

  // Auto-advance from GPS: pick the instruction containing the nearest shape point if within 30 m of the route.
  // GPS: nearest route point, derived during render; auto-advance when a new fix arrives.
  const gps = useMemo(() => (props.userPosition ? nearestShapeIndex(route.raw.geometry, props.userPosition) : null), [props.userPosition, route.raw.geometry]);
  const offRoute = gps && gps.distanceM > 30 ? gps.distanceM : null;
  const [lastFix, setLastFix] = useState(props.userPosition);
  if (props.userPosition !== lastFix) {
    setLastFix(props.userPosition);
    if (gps && gps.distanceM <= 30) {
      const i = steps.findIndex((s) => gps.index >= s.beginShapeIndex && gps.index < Math.max(s.endShapeIndex, s.beginShapeIndex + 1));
      if (i >= 0 && i !== idx) setIdx(i);
    }
  }

  return (
    <div className="rr-nav">
      <div className="rr-nav-top">
        <button type="button" className="rr-btn rr-btn-ghost" onClick={props.onExit}>← Back to routes</button>
        <span className="rr-nav-remaining">{formatDistance(remainingM)} · {formatDuration(remainingS)} left</span>
      </div>
      <div className={`rr-nav-current rr-step-${current?.kind ?? 'info'}`}>
        <div className="rr-nav-step-count">Step {idx + 1} of {steps.length}</div>
        <div className="rr-nav-text">{current?.text}</div>
        {current?.detail && <div className="rr-nav-detail">{current.detail}</div>}
        {current?.limitation && <div className="rr-step-limit">{current.limitation}</div>}
        {current && current.lengthM > 0 && <div className="rr-nav-dist">for {formatDistance(current.lengthM)}</div>}
      </div>
      {next && (
        <div className="rr-nav-next">
          <span className="rr-nav-next-label">Then</span> {next.text}
          {next.kind === 'cross' && next.detail ? ` — ${next.detail}` : ''}
        </div>
      )}
      {nearbySpots.length > 0 && (
        <div className="rr-nav-spot">
          <span aria-hidden>📷</span>
          <div>
            <strong>Photo spot {nearbySpots[0].shapeIndex <= current.endShapeIndex ? 'here' : 'coming up'}:</strong>{' '}
            {nearbySpots.map((s, i) => (
              <button key={s.id} type="button" className="rr-link" onClick={() => props.onFocusSpot(s)}>
                {s.name} ({s.kind.toLowerCase()}, {s.offRouteM} m off route){i < nearbySpots.length - 1 ? ', ' : ''}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="rr-nav-controls">
        <button type="button" className="rr-btn rr-btn-secondary" disabled={idx === 0} onClick={() => setIdx((i) => Math.max(0, i - 1))}>Previous</button>
        <button type="button" className="rr-btn rr-btn-primary" disabled={idx >= steps.length - 1} onClick={() => setIdx((i) => Math.min(steps.length - 1, i + 1))}>Next</button>
      </div>
      <div className="rr-nav-geo">
        <button type="button" className={`rr-btn rr-btn-ghost ${props.geoState.status === 'on' ? 'is-active' : ''}`} onClick={props.onToggleGeo}>
          {props.geoState.status === 'on' ? 'Stop following my location' : props.geoState.status === 'requesting' ? 'Requesting permission…' : 'Follow my location'}
        </button>
        {props.geoState.status === 'on' && props.geoState.accuracyM !== null && <small>GPS accuracy ±{Math.round(props.geoState.accuracyM)} m</small>}
        {props.geoState.message && <small className="rr-inline-error">{props.geoState.message}</small>}
        {offRoute !== null && <small className="rr-inline-error">You appear to be {formatDistance(offRoute)} from the route.</small>}
      </div>
    </div>
  );
}
