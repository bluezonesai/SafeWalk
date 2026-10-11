// Turn-by-turn navigation view with live GPS guidance.
import { useEffect, useMemo, useRef, useState } from 'react';
import { cumulativeDistances, formatDistance, formatDuration, projectOnRoute } from '../geo';
import { speechCue } from '../analysis';
import type { AnalyzedRoute, LatLng } from '../types';
import type { PhotoSpot } from '../data';
import type { LiveLocation } from '../hooks';
import { LIVE } from '../config';

interface NavProps {
  route: AnalyzedRoute;
  onExit: () => void;
  onActiveChange: (range: { begin: number; end: number } | null) => void;
  onSnapped: (p: LatLng | null) => void;
  onReroute: (from: LatLng) => void;
  live: LiveLocation;
  photoSpots: PhotoSpot[];
  onFocusSpot: (s: PhotoSpot) => void;
}

export function NavigationView(props: NavProps) {
  const { route, live, onActiveChange, onSnapped, onReroute } = props;
  const steps = route.instructions;
  const geometry = route.raw.geometry;
  const cumulative = useMemo(() => cumulativeDistances(geometry), [geometry]);
  const stepStartM = useMemo(() => steps.map((s) => cumulative[Math.min(s.beginShapeIndex, cumulative.length - 1)] ?? 0), [steps, cumulative]);
  const fix = live.status === 'on' ? live.fix : null;
  const proj = useMemo(() => (fix ? projectOnRoute(geometry, cumulative, fix) : null), [fix, geometry, cumulative]);
  const onRoute = !!proj && proj.offRouteM <= LIVE.onRouteM;

  // Step index + off-route streak, adjusted during render when a new fix or route arrives.
  const [track, setTrack] = useState({ routeId: route.raw.id, fixT: 0, idx: 0, streak: 0 });
  let { idx, streak } = track;
  if (track.routeId !== route.raw.id) {
    idx = 0;
    streak = 0;
    setTrack({ routeId: route.raw.id, fixT: fix?.t ?? 0, idx: 0, streak: 0 });
  } else if (fix && fix.t !== track.fixT) {
    if (proj && onRoute) {
      let i = 0;
      for (let k = 0; k < steps.length; k++) if (stepStartM[k] <= proj.alongM + 1 && steps[k].kind !== 'arrive') i = k;
      idx = i;
      streak = 0;
    } else if (proj) streak = track.streak + 1;
    setTrack({ routeId: route.raw.id, fixT: fix.t, idx, streak });
  }
  const current = steps[idx];
  const next = steps[idx + 1] ?? null;

  // Live distances: to the next manoeuvre and to the destination.
  const alongM = onRoute && proj ? proj.alongM : stepStartM[idx] ?? 0;
  const toNextM = next ? Math.max(0, stepStartM[idx + 1] - alongM) : 0;
  const remainingM = Math.max(0, route.raw.distanceM - alongM);
  const remainingS = fix ? remainingM / live.paceMps : (remainingM / route.raw.distanceM) * route.raw.durationS;

  useEffect(() => {
    onActiveChange(current ? { begin: current.beginShapeIndex, end: Math.max(current.beginShapeIndex, current.endShapeIndex) } : null);
    return () => onActiveChange(null);
  }, [current, onActiveChange]);
  useEffect(() => {
    onSnapped(onRoute && proj ? proj.point : null);
    return () => onSnapped(null);
  }, [onRoute, proj, onSnapped]);

  // Auto reroute from the live position after several consecutive off-route fixes.
  const [autoReroute, setAutoReroute] = useState(true);
  const lastRerouteAt = useRef(0);
  const wantReroute = autoReroute && streak >= LIVE.offRouteFixes && !!fix;
  useEffect(() => {
    if (!wantReroute || !fix) return;
    if (Date.now() - lastRerouteAt.current < LIVE.rerouteCooldownMs) return;
    lastRerouteAt.current = Date.now();
    const t = setTimeout(() => onReroute({ lat: fix.lat, lng: fix.lng }), 0);
    return () => clearTimeout(t);
  }, [wantReroute, fix, onReroute]);

  // Voice cues (Web Speech API, on-device). Announce each new step and the next one at 40 m.
  const [voice, setVoice] = useState(false);
  const spoken = useRef({ step: -1, pre: -1 });
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const preAnnounce = !!next && fix !== null && onRoute && toNextM <= LIVE.preAnnounceM;
  useEffect(() => {
    if (!voice || !canSpeak || !current) return;
    const say = (text: string) => {
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
    };
    if (spoken.current.step !== idx) {
      spoken.current.step = idx;
      say(speechCue(current));
    } else if (preAnnounce && next && spoken.current.pre !== idx + 1) {
      spoken.current.pre = idx + 1;
      say(speechCue(next, toNextM));
    }
  }, [voice, canSpeak, current, next, idx, preAnnounce, toNextM]);
  useEffect(() => () => { if (canSpeak) window.speechSynthesis.cancel(); }, [canSpeak]);

  const nearbySpots = useMemo(() => {
    if (!current) return [];
    const lo = current.beginShapeIndex;
    const hi = Math.max(current.endShapeIndex, next?.endShapeIndex ?? current.endShapeIndex);
    return props.photoSpots.filter((s) => s.shapeIndex >= lo && s.shapeIndex <= hi);
  }, [current, next, props.photoSpots]);

  const setIdx = (f: (i: number) => number) => setTrack((t) => ({ ...t, idx: Math.max(0, Math.min(steps.length - 1, f(t.idx))) }));

  return (
    <div className="rr-nav">
      <div className="rr-nav-top">
        <button type="button" className="rr-btn rr-btn-ghost" onClick={props.onExit}>← Back to routes</button>
        <span className="rr-nav-remaining">{formatDistance(remainingM)} · {formatDuration(remainingS)} left</span>
      </div>

      {fix && (
        <div className={`rr-live ${onRoute ? 'is-on' : 'is-off'}`}>
          <span className="rr-live-dot" aria-hidden />
          {onRoute && next ? (
            <span>
              <strong>In {formatDistance(toNextM)}:</strong> {next.text}
            </span>
          ) : onRoute ? (
            <span><strong>On route.</strong> {remainingM < 15 ? 'You have arrived.' : 'Keep going.'}</span>
          ) : (
            <span>
              <strong>{formatDistance(proj?.offRouteM ?? 0)} off route.</strong> {autoReroute ? `Rerouting from your position after ${LIVE.offRouteFixes} fixes…` : 'Auto-reroute is off.'}{' '}
              <button type="button" className="rr-link" onClick={() => onReroute({ lat: fix.lat, lng: fix.lng })}>Reroute now</button>
            </span>
          )}
          <small>GPS ±{Math.round(fix.accuracyM)} m · pace {live.paceMps.toFixed(1)} m/s</small>
        </div>
      )}

      <div className={`rr-nav-current rr-step-${current?.kind ?? 'info'}`}>
        <div className="rr-nav-step-count">Step {idx + 1} of {steps.length}{fix && onRoute ? ' · live' : ''}</div>
        <div className="rr-nav-text">{current?.text}</div>
        {current?.detail && <div className="rr-nav-detail">{current.detail}</div>}
        {current?.limitation && <div className="rr-step-limit">{current.limitation}</div>}
        {current && current.lengthM > 0 && <div className="rr-nav-dist">{fix && onRoute ? `${formatDistance(Math.max(0, (stepStartM[idx + 1] ?? route.raw.distanceM) - alongM))} of ${formatDistance(current.lengthM)} to go` : `for ${formatDistance(current.lengthM)}`}</div>}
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
        <button type="button" className="rr-btn rr-btn-secondary" disabled={idx === 0} onClick={() => setIdx((i) => i - 1)}>Previous</button>
        <button type="button" className="rr-btn rr-btn-primary" disabled={idx >= steps.length - 1} onClick={() => setIdx((i) => i + 1)}>Next</button>
      </div>
      <div className="rr-nav-geo">
        <div className="rr-nav-toggles">
          <button type="button" className={`rr-btn rr-btn-ghost rr-btn-sm ${live.status === 'on' ? 'is-active' : ''}`} onClick={live.toggle}>
            {live.status === 'on' ? '● Live location on' : live.status === 'requesting' ? 'Requesting permission…' : '○ Start live location'}
          </button>
          {canSpeak && (
            <button type="button" className={`rr-btn rr-btn-ghost rr-btn-sm ${voice ? 'is-active' : ''}`} onClick={() => setVoice((v) => !v)}>
              {voice ? '🔊 Voice cues on' : '🔇 Voice cues off'}
            </button>
          )}
          <label className="rr-check rr-check-sm">
            <input type="checkbox" checked={autoReroute} onChange={(e) => setAutoReroute(e.target.checked)} /> Auto-reroute
          </label>
        </div>
        {live.message && <small className="rr-inline-error">{live.message}</small>}
        <small>Your GPS trace stays on this device; only start and end points are sent to the routing service.</small>
      </div>
    </div>
  );
}
