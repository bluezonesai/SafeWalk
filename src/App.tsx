import { useCallback, useEffect, useRef, useState } from 'react';
import { CONFIG, LWHS } from './config';
import { MapView } from './components/MapView';
import { LocationInput } from './components/LocationInput';
import { SafetySlider } from './components/SafetySlider';
import { RouteResults } from './components/RouteResults';
import { NavigationView } from './components/NavigationView';
import type { GeoState } from './geo/navigation';
import { useRoutePlanner } from './hooks/useRoutePlanner';
import { usePhotoSpots } from './hooks/usePhotoSpots';
import { PhotoSpots } from './components/PhotoSpots';
import type { PhotoSpot } from './data/photoSpots';
import type { LatLng, PedestrianInstruction, RouteOptions } from './types';
import { readUrlState, writeUrlState } from './urlState';

const initialUrl = typeof window !== 'undefined' ? readUrlState(window.location.search) : { origin: null, destination: null, options: {}, auto: false };

type PickMode = 'origin' | 'destination' | 'closure' | null;

export default function App() {
  const [origin, setOrigin] = useState<LatLng | null>(initialUrl.origin);
  const [originLabel, setOriginLabel] = useState<string | null>(null);
  const [destination, setDestination] = useState<LatLng | null>(initialUrl.destination);
  const [destinationLabel, setDestinationLabel] = useState<string | null>(null);
  const [pickMode, setPickMode] = useState<PickMode>(null);
  const [options, setOptions] = useState<RouteOptions>({ preference: 0.5, avoidSteps: false, closures: [], ...initialUrl.options });
  const [showQuality, setShowQuality] = useState(false);
  const [showSidewalks, setShowSidewalks] = useState(true);
  const [highlight, setHighlight] = useState<{ begin: number; end: number } | null>(null);
  const [navigating, setNavigating] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [geo, setGeo] = useState<GeoState>({ status: 'off', accuracyM: null, message: null });
  const [userPosition, setUserPosition] = useState<LatLng | null>(null);
  const watchRef = useRef<number | null>(null);

  const planner = useRoutePlanner(origin, destination, options);
  const photo = usePhotoSpots(planner.selected);
  const [flyTo, setFlyTo] = useState<{ target: LatLng; nonce: number } | null>(null);
  const focusSpot = (s: PhotoSpot) => setFlyTo({ target: { lat: s.lat, lng: s.lng }, nonce: Date.now() });
  const autoRan = useRef(false);

  // Keep a shareable URL in sync and auto-route when the page was opened with ?go=1.
  useEffect(() => {
    window.history.replaceState(null, '', writeUrlState(origin, destination, options));
  }, [origin, destination, options]);
  useEffect(() => {
    if (initialUrl.auto && !autoRan.current && origin && destination) {
      autoRan.current = true;
      void planner.calculate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onPick = useCallback(
    (p: LatLng) => {
      if (pickMode === 'origin') {
        setOrigin(p);
        setOriginLabel(null);
      } else if (pickMode === 'destination') {
        setDestination(p);
        setDestinationLabel(null);
      } else if (pickMode === 'closure') {
        setOptions((o) => ({ ...o, closures: o.closures.length >= 5 ? o.closures : [...o.closures, p] }));
        return; // stay in closure mode so several can be placed
      }
      setPickMode(null);
    },
    [pickMode],
  );

  const stopGeo = useCallback(() => {
    if (watchRef.current !== null) navigator.geolocation?.clearWatch(watchRef.current);
    watchRef.current = null;
    setGeo({ status: 'off', accuracyM: null, message: null });
    setUserPosition(null);
  }, []);

  const toggleGeo = useCallback(() => {
    if (geo.status === 'on' || geo.status === 'requesting') {
      stopGeo();
      return;
    }
    if (!('geolocation' in navigator)) {
      setGeo({ status: 'unavailable', accuracyM: null, message: 'Geolocation is not available in this browser.' });
      return;
    }
    setGeo({ status: 'requesting', accuracyM: null, message: null });
    watchRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        setUserPosition({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGeo({ status: 'on', accuracyM: pos.coords.accuracy, message: null });
      },
      (err) => {
        const message =
          err.code === err.PERMISSION_DENIED
            ? 'Location permission was denied. You can still step through directions manually.'
            : 'Could not determine your location. You can still step through directions manually.';
        setGeo({ status: err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable', accuracyM: null, message });
        watchRef.current = null;
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    );
  }, [geo.status, stopGeo]);

  useEffect(() => () => { if (watchRef.current !== null) navigator.geolocation?.clearWatch(watchRef.current); }, []);

  const useMyLocationAsOrigin = () => {
    if (!('geolocation' in navigator)) {
      setGeo({ status: 'unavailable', accuracyM: null, message: 'Geolocation is not available in this browser.' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setOrigin({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setOriginLabel('My location');
      },
      () => setGeo({ status: 'denied', accuracyM: null, message: 'Location permission denied; pick a start on the map instead.' }),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const onHoverInstruction = (ins: PedestrianInstruction | null) => {
    setHighlight(ins ? { begin: ins.beginShapeIndex, end: Math.max(ins.beginShapeIndex, ins.endShapeIndex) } : null);
  };

  const canRoute = origin && destination && planner.status !== 'routing';

  return (
    <div className={`rr-app ${panelOpen ? '' : 'panel-collapsed'}`}>
      <header className="rr-header">
        <div className="rr-brand">
          <span className="rr-logo" aria-hidden>⛑</span>
          <div>
            <h1>RouteRescue</h1>
            <p>Pedestrian-first navigation for San Francisco</p>
          </div>
        </div>
        <button type="button" className="rr-btn rr-btn-ghost rr-panel-toggle" onClick={() => setPanelOpen((v) => !v)} aria-expanded={panelOpen}>
          {panelOpen ? 'Hide panel' : 'Show panel'}
        </button>
      </header>
      <main className="rr-main">
        <aside className="rr-panel" aria-label="Route planner">
          {navigating && planner.selected ? (
            <NavigationView
              route={planner.selected}
              onExit={() => setNavigating(false)}
              onActiveChange={setHighlight}
              userPosition={userPosition}
              geoState={geo}
              onToggleGeo={toggleGeo}
              photoSpots={photo.spots}
              onFocusSpot={focusSpot}
            />
          ) : (
            <>
              <LocationInput
                label="Start"
                value={origin}
                valueLabel={originLabel}
                picking={pickMode === 'origin'}
                onPickToggle={() => setPickMode((m) => (m === 'origin' ? null : 'origin'))}
                onSelect={(p, l) => { setOrigin(p); setOriginLabel(l); }}
                onClear={() => { setOrigin(null); setOriginLabel(null); planner.clear(); }}
                extraActions={[
                  { label: 'Lick-Wilmerding', title: LWHS.name, onClick: () => { setOrigin({ lat: LWHS.lat, lng: LWHS.lng }); setOriginLabel(LWHS.name); } },
                  { label: 'My location', onClick: useMyLocationAsOrigin },
                ]}
              />
              <LocationInput
                label="Destination"
                value={destination}
                valueLabel={destinationLabel}
                picking={pickMode === 'destination'}
                onPickToggle={() => setPickMode((m) => (m === 'destination' ? null : 'destination'))}
                onSelect={(p, l) => { setDestination(p); setDestinationLabel(l); }}
                onClear={() => { setDestination(null); setDestinationLabel(null); planner.clear(); }}
                extraActions={[{ label: 'Lick-Wilmerding', title: LWHS.name, onClick: () => { setDestination({ lat: LWHS.lat, lng: LWHS.lng }); setDestinationLabel(LWHS.name); } }]}
              />
              <div className="rr-mode"><span className="rr-badge rr-badge-ok">Walking</span> <small>Pedestrian costing only; no car or bike routing.</small></div>
              <SafetySlider value={options.preference} onChange={(v) => setOptions((o) => ({ ...o, preference: v }))} />
              <label className="rr-check">
                <input type="checkbox" checked={options.avoidSteps} onChange={(e) => setOptions((o) => ({ ...o, avoidSteps: e.target.checked }))} /> Avoid stairs
              </label>
              <div className="rr-closures">
                <div className="rr-closures-head">
                  <span className="rr-label">Simulated closures (demo)</span>
                  <button type="button" className={`rr-btn rr-btn-ghost rr-btn-sm ${pickMode === 'closure' ? 'is-active' : ''}`} onClick={() => setPickMode((m) => (m === 'closure' ? null : 'closure'))}>
                    {pickMode === 'closure' ? 'Done placing' : 'Place on map'}
                  </button>
                </div>
                {options.closures.length === 0 ? (
                  <p className="rr-hint">Click the map to mark a sidewalk or path as closed. These are not real closures; they only demonstrate re-routing.</p>
                ) : (
                  <ul className="rr-closure-list">
                    {options.closures.map((c, i) => (
                      <li key={i}>
                        <span>✕ Closure {i + 1} · {c.lat.toFixed(4)}, {c.lng.toFixed(4)}</span>
                        <button type="button" className="rr-link" onClick={() => setOptions((o) => ({ ...o, closures: o.closures.filter((_, j) => j !== i) }))}>remove</button>
                      </li>
                    ))}
                    <li><button type="button" className="rr-link" onClick={() => setOptions((o) => ({ ...o, closures: [] }))}>Clear all simulated closures</button></li>
                  </ul>
                )}
              </div>
              <button type="button" className="rr-btn rr-btn-primary rr-btn-block" disabled={!canRoute} onClick={() => void planner.calculate()}>
                {planner.status === 'routing' ? 'Calculating…' : planner.comparison ? 'Recalculate route' : 'Calculate walking route'}
              </button>
              {geo.message && !navigating && <p className="rr-inline-error">{geo.message}</p>}
              {planner.status === 'error' && planner.error && (
                <div className="rr-error" role="alert">
                  <strong>Couldn't route.</strong> {planner.error}
                </div>
              )}
              {planner.comparison && (
                <RouteResults
                  comparison={planner.comparison}
                  selected={planner.selected}
                  onSelect={planner.selectRoute}
                  onHoverInstruction={onHoverInstruction}
                  onStartNavigation={() => setNavigating(true)}
                  showQuality={showQuality}
                  onToggleQuality={setShowQuality}
                  showSidewalks={showSidewalks}
                  onToggleSidewalks={setShowSidewalks}
                  stale={planner.stale || planner.status === 'routing'}
                  enriching={planner.status === 'enriching'}
                  photoSection={<PhotoSpots state={photo} onFocus={focusSpot} />}
                />
              )}
              {!planner.comparison && planner.status === 'idle' && (
                <div className="rr-empty">
                  <p>Pick a start and destination anywhere in San Francisco. The map opens at {LWHS.name}.</p>
                  <p>Routes come from a real OpenStreetMap-based pedestrian router. Sidewalk, crossing and side-of-street notes are shown only where the map data supports them.</p>
                </div>
              )}
            </>
          )}
        </aside>
        <section className="rr-map-wrap">
          {pickMode && (
            <div className="rr-pick-banner">
              {pickMode === 'closure' ? 'Click the map to place a simulated closure (max 5)' : `Click the map to set the ${pickMode === 'origin' ? 'start' : 'destination'}`} ·{' '}
              <button type="button" onClick={() => setPickMode(null)}>{pickMode === 'closure' ? 'done' : 'cancel'}</button>
            </div>
          )}
          <MapView
            origin={origin}
            destination={destination}
            pickMode={pickMode}
            onPick={onPick}
            onMoveOrigin={(p) => { setOrigin(p); setOriginLabel(null); }}
            onMoveDestination={(p) => { setDestination(p); setDestinationLabel(null); }}
            comparison={planner.comparison}
            selected={planner.selected}
            onSelectRoute={planner.selectRoute}
            showQuality={showQuality}
            highlight={highlight}
            focusRange={navigating ? highlight : null}
            resizeKey={`${panelOpen}-${navigating}`}
            showSidewalks={showSidewalks}
            userPosition={userPosition}
            followUser={navigating && geo.status === 'on'}
            photoSpots={photo.spots}
            flyTo={flyTo}
            closures={options.closures}
          />
          {!panelOpen && (
            <button type="button" className="rr-btn rr-btn-primary rr-fab" onClick={() => setPanelOpen(true)}>Plan route</button>
          )}
        </section>
      </main>
      <footer className="rr-footer">Map data © OpenStreetMap contributors · Routing: Valhalla public instance ({new URL(CONFIG.valhallaUrl).host}) · No paid APIs, no AI.</footer>
    </div>
  );
}
