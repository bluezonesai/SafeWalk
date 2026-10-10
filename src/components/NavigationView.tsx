import { useEffect, useMemo, useState } from 'react';
import { formatDistance, formatDuration } from '../geo/geometry';
import { nearestShapeIndex, type GeoState } from '../geo/navigation';
import type { AnalyzedRoute, LatLng } from '../types';

interface Props {
  route: AnalyzedRoute;
  onExit: () => void;
  onActiveChange: (range: { begin: number; end: number } | null) => void;
  userPosition: LatLng | null;
  geoState: GeoState;
  onToggleGeo: () => void;
}

export function NavigationView(props: Props) {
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
  const remainingS = (remainingM / route.raw.distanceM) * route.raw.durationS;

  useEffect(() => {
    props.onActiveChange(current ? { begin: current.beginShapeIndex, end: Math.max(current.beginShapeIndex, current.endShapeIndex) } : null);
    return () => props.onActiveChange(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, route]);

  // Auto-advance from GPS: pick the instruction containing the nearest shape point if within 30 m of the route.
  const offRoute = useMemo(() => {
    if (!props.userPosition) return null;
    const { index, distanceM } = nearestShapeIndex(route.raw.geometry, props.userPosition);
    if (distanceM > 30) return distanceM;
    const i = steps.findIndex((s) => index >= s.beginShapeIndex && index < Math.max(s.endShapeIndex, s.beginShapeIndex + 1));
    if (i >= 0 && i !== idx) setIdx(i);
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.userPosition]);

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
