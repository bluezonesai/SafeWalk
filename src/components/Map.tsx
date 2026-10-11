// Leaflet map: basemaps, routes, sidewalk guidance, markers.
import type { AnalyzedRoute, LatLng, PedestrianInstruction, RouteComparison } from '../types';
import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { Circle, CircleMarker, MapContainer, Marker, Polyline, Popup, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import type { LiveLocation } from '../hooks';
import type { PhotoSpot } from '../data';
import { CATEGORY_COLORS, CONFIG } from '../config';
import { offsetPolyline } from '../geo';


type PickMode = 'origin' | 'destination' | 'closure' | null;
export type Basemap = 'streets' | 'satellite';

const BASEMAPS: Record<Basemap, { url: string; attribution: string; maxNativeZoom: number; labels?: string }> = {
  streets: { url: CONFIG.tileUrl, attribution: CONFIG.tileAttribution, maxNativeZoom: 19 },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics, GIS User Community &middot; Route data &copy; OpenStreetMap contributors',
    maxNativeZoom: 19,
    labels: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
  },
};
const BASEMAP_KEY = 'safewalk.basemap';
export const SIDEWALK_OFFSET_M = 4.5;
export const MAX_ZOOM = 20;

interface MapViewProps {
  origin: LatLng | null;
  destination: LatLng | null;
  pickMode: PickMode;
  onPick: (p: LatLng) => void;
  onMoveOrigin: (p: LatLng) => void;
  onMoveDestination: (p: LatLng) => void;
  comparison: RouteComparison | null;
  selected: AnalyzedRoute | null;
  onSelectRoute: (id: string) => void;
  showQuality: boolean;
  highlight: { begin: number; end: number } | null;
  focusRange: { begin: number; end: number } | null;
  resizeKey: string | number;
  showSidewalks: boolean;
  live: LiveLocation;
  snapped: LatLng | null;
  followUser: boolean;
  photoSpots: PhotoSpot[];
  flyTo: { target: LatLng; nonce: number } | null;
  closures: LatLng[];
}

const icon = (cls: string, label: string) =>
  L.divIcon({ className: `rr-marker ${cls}`, html: `<span>${label}</span>`, iconSize: [30, 36], iconAnchor: [15, 36] });
const ORIGIN_ICON = icon('rr-marker-origin', 'A');
const DEST_ICON = icon('rr-marker-dest', 'B');
const SPOT_ICON = L.divIcon({ className: 'rr-spot-marker', html: '<span>📷</span>', iconSize: [28, 28], iconAnchor: [14, 14] });
const CLOSURE_ICON = L.divIcon({ className: 'rr-closure-marker', html: '<span>✕</span>', iconSize: [26, 26], iconAnchor: [13, 13] });
const userIcon = (heading: number | null) =>
  L.divIcon({ className: 'rr-user', html: `<span style="--heading:${heading ?? 0}deg" class="${heading === null ? '' : 'has-heading'}"></span>`, iconSize: [22, 22], iconAnchor: [11, 11] });

function ClickHandler({ pickMode, onPick }: { pickMode: PickMode; onPick: (p: LatLng) => void }) {
  const map = useMapEvents({
    click(e) {
      if (!pickMode) return;
      onPick({ lat: e.latlng.lat, lng: e.latlng.lng });
    },
  });
  useEffect(() => {
    const el = map.getContainer();
    el.style.cursor = pickMode ? 'crosshair' : '';
  }, [map, pickMode]);
  return null;
}

function FitRoutes({ comparison }: { comparison: RouteComparison | null }) {
  const map = useMap();
  const latest = useRef(comparison);
  useEffect(() => {
    latest.current = comparison;
  });
  const key = comparison?.routes.map((r) => r.raw.id + r.raw.distanceM).join('|');
  useEffect(() => {
    const c = latest.current;
    if (!c) return;
    const pts = c.routes.flatMap((r) => r.raw.geometry.map((p) => [p.lat, p.lng] as [number, number]));
    if (pts.length > 1) map.fitBounds(L.latLngBounds(pts), { padding: [40, 40] });
  }, [map, key]);
  return null;
}

function FlyTo({ flyTo }: { flyTo: { target: LatLng; nonce: number } | null }) {
  const map = useMap();
  useEffect(() => {
    if (flyTo) map.flyTo([flyTo.target.lat, flyTo.target.lng], Math.max(map.getZoom(), 18), { duration: 0.8 });
  }, [map, flyTo]);
  return null;
}

function Resizer({ resizeKey }: { resizeKey: string | number }) {
  const map = useMap();
  useEffect(() => {
    const t = setTimeout(() => map.invalidateSize(), 60);
    return () => clearTimeout(t);
  }, [map, resizeKey]);
  return null;
}

function FocusRange({ route, range }: { route: AnalyzedRoute | null; range: { begin: number; end: number } | null }) {
  const map = useMap();
  useEffect(() => {
    if (!route || !range) return;
    const pts = toPositions(route, range.begin, range.end);
    if (pts.length === 1) map.setView(pts[0], 19);
    else if (pts.length > 1) map.fitBounds(L.latLngBounds(pts), { padding: [60, 60], maxZoom: 19 });
  }, [map, route, range]);
  return null;
}

function SidewalkGuidance({ route }: { route: AnalyzedRoute }) {
  const items = useMemo(() => {
    const out: { key: string; positions: [number, number][]; kind: 'exact' | 'side' | 'both'; label: string }[] = [];
    route.instructions.forEach((ins: PedestrianInstruction, i) => {
      if (ins.endShapeIndex <= ins.beginShapeIndex) return;
      const slice = route.raw.geometry.slice(ins.beginShapeIndex, ins.endShapeIndex + 1);
      if (ins.category === 'sidewalk' || ins.category === 'footway') {
        out.push({ key: `g${i}`, positions: slice.map((p) => [p.lat, p.lng]), kind: 'exact', label: ins.category === 'sidewalk' ? 'Mapped sidewalk: walk here' : 'Mapped pedestrian path: walk here' });
      } else if (ins.side && ins.category === 'road-sidewalk-one-side') {
        const off = offsetPolyline(slice, ins.side.side === 'left' ? SIDEWALK_OFFSET_M : -SIDEWALK_OFFSET_M);
        out.push({ key: `g${i}`, positions: off.map((p) => [p.lat, p.lng]), kind: 'side', label: `Walk on the ${ins.side.side}-hand sidewalk${ins.side.streetName ? ` of ${ins.side.streetName}` : ''} (approximate position, ${SIDEWALK_OFFSET_M} m from centreline)` });
      } else if (ins.category === 'road-sidewalk-both') {
        for (const sign of [1, -1]) {
          const off = offsetPolyline(slice, sign * SIDEWALK_OFFSET_M);
          out.push({ key: `g${i}${sign}`, positions: off.map((p) => [p.lat, p.lng]), kind: 'both', label: 'Sidewalks mapped on both sides: either is fine (approximate positions)' });
        }
      }
    });
    return out;
  }, [route]);
  return (
    <>
      {items.map((it) => (
        <Polyline
          key={it.key}
          positions={it.positions}
          pathOptions={
            it.kind === 'exact'
              ? { color: '#22c55e', weight: 5, opacity: 0.95 }
              : it.kind === 'side'
                ? { color: '#4ade80', weight: 5, opacity: 0.95, dashArray: '10 6' }
                : { color: '#86efac', weight: 3, opacity: 0.8, dashArray: '4 6' }
          }
        >
          <Tooltip sticky>{it.label}</Tooltip>
        </Polyline>
      ))}
    </>
  );
}

function FollowUser({ position, enabled }: { position: LatLng | null; enabled: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (enabled && position) map.panTo([position.lat, position.lng], { animate: true });
  }, [map, position, enabled]);
  return null;
}

function toPositions(route: AnalyzedRoute, begin?: number, end?: number): [number, number][] {
  const g = route.raw.geometry;
  const b = begin ?? 0;
  const e = end ?? g.length - 1;
  return g.slice(b, e + 1).map((p) => [p.lat, p.lng]);
}

export function MapView(props: MapViewProps) {
  const { origin, destination, comparison, selected } = props;
  const alternates = useMemo(() => (comparison ? comparison.routes.filter((r) => r.raw.id !== selected?.raw.id) : []), [comparison, selected]);
  const [basemap, setBasemap] = useState<Basemap>(() => {
    try {
      const v = localStorage.getItem(BASEMAP_KEY);
      return v === 'satellite' ? 'satellite' : 'streets';
    } catch {
      return 'streets';
    }
  });
  const chooseBasemap = (b: Basemap) => {
    setBasemap(b);
    try {
      localStorage.setItem(BASEMAP_KEY, b);
    } catch {
      // ignore
    }
  };
  const bm = BASEMAPS[basemap];

  return (
    <MapContainer center={[CONFIG.initialCenter.lat, CONFIG.initialCenter.lng]} zoom={CONFIG.initialZoom} className="rr-map" zoomControl={true} maxZoom={MAX_ZOOM}>
      <TileLayer key={basemap} url={bm.url} attribution={bm.attribution} maxNativeZoom={bm.maxNativeZoom} maxZoom={MAX_ZOOM} detectRetina={basemap === 'satellite'} />
      {bm.labels && <TileLayer key={`${basemap}-labels`} url={bm.labels} maxNativeZoom={19} maxZoom={MAX_ZOOM} opacity={0.95} />}
      <div className="rr-basemap leaflet-top leaflet-right">
        <div className="leaflet-control rr-basemap-ctl" role="group" aria-label="Basemap">
          <button type="button" className={basemap === 'streets' ? 'is-active' : ''} onClick={() => chooseBasemap('streets')}>Streets</button>
          <button type="button" className={basemap === 'satellite' ? 'is-active' : ''} onClick={() => chooseBasemap('satellite')}>Satellite</button>
        </div>
      </div>
      <ClickHandler pickMode={props.pickMode} onPick={props.onPick} />
      <FitRoutes comparison={comparison} />
      <FocusRange route={selected} range={props.focusRange} />
      <Resizer resizeKey={props.resizeKey} />
      <FlyTo flyTo={props.flyTo} />
      <FollowUser position={props.live.fix ? { lat: props.live.fix.lat, lng: props.live.fix.lng } : null} enabled={props.followUser} />

      {alternates.map((r) => (
        <Polyline
          key={r.raw.id}
          positions={toPositions(r)}
          pathOptions={{ color: '#64748b', weight: 5, opacity: 0.55, dashArray: '8 8' }}
          eventHandlers={{ click: () => props.onSelectRoute(r.raw.id) }}
        />
      ))}

      {selected && (
        <>
          <Polyline positions={toPositions(selected)} pathOptions={{ color: '#ffffff', weight: 10, opacity: 0.9 }} interactive={false} />
          <Polyline positions={toPositions(selected)} pathOptions={{ color: '#1d4ed8', weight: 6, opacity: 0.95 }} interactive={false} />
          {props.showQuality &&
            selected.spans.map((s, i) => (
              <Polyline
                key={`${selected.raw.id}-span-${i}`}
                positions={toPositions(selected, s.beginShapeIndex, s.endShapeIndex)}
                pathOptions={{ color: CATEGORY_COLORS[s.category], weight: 6, opacity: 1, dashArray: s.knowledge === 'unknown' ? '4 6' : undefined }}
                interactive={false}
              />
            ))}
          {props.showSidewalks && <SidewalkGuidance route={selected} />}
          {props.highlight && (
            <Polyline
              positions={toPositions(selected, props.highlight.begin, props.highlight.end)}
              pathOptions={{ color: '#f97316', weight: 9, opacity: 0.95 }}
              interactive={false}
            />
          )}
        </>
      )}

      {origin && (
        <Marker
          position={[origin.lat, origin.lng]}
          icon={ORIGIN_ICON}
          draggable
          eventHandlers={{ dragend: (e) => { const ll = (e.target as L.Marker).getLatLng(); props.onMoveOrigin({ lat: ll.lat, lng: ll.lng }); } }}
        />
      )}
      {destination && (
        <Marker
          position={[destination.lat, destination.lng]}
          icon={DEST_ICON}
          draggable
          eventHandlers={{ dragend: (e) => { const ll = (e.target as L.Marker).getLatLng(); props.onMoveDestination({ lat: ll.lat, lng: ll.lng }); } }}
        />
      )}
      {props.photoSpots.map((sp) => (
        <Marker key={sp.id} position={[sp.lat, sp.lng]} icon={SPOT_ICON}>
          <Popup>
            <strong>{sp.name}</strong>
            <br />
            {sp.kind} · {sp.offRouteM} m off route
            {sp.description && (
              <>
                <br />
                <em>{sp.description}</em>
              </>
            )}
            <br />
            <small>Source: OpenStreetMap</small>
          </Popup>
        </Marker>
      ))}
      {props.closures.map((c, i) => (
        <Marker key={`closure-${i}`} position={[c.lat, c.lng]} icon={CLOSURE_ICON}>
          <Tooltip direction="top" offset={[0, -10]}>Simulated closure {i + 1} (demo, not a real closure)</Tooltip>
        </Marker>
      ))}
      {props.live.fix && (
        <>
          <Circle center={[props.live.fix.lat, props.live.fix.lng]} radius={Math.min(props.live.fix.accuracyM, 150)} pathOptions={{ color: '#2563eb', weight: 1, opacity: 0.5, fillColor: '#2563eb', fillOpacity: 0.1 }} interactive={false} />
          {props.snapped && <CircleMarker center={[props.snapped.lat, props.snapped.lng]} radius={6} pathOptions={{ color: '#ffffff', weight: 2, fillColor: '#f97316', fillOpacity: 1 }} interactive={false} />}
          <Marker position={[props.live.fix.lat, props.live.fix.lng]} icon={userIcon(props.live.fix.heading)} interactive={false} zIndexOffset={1000} />
        </>
      )}
      <div className="rr-locate leaflet-top leaflet-left">
        <div className="leaflet-control">
          <button type="button" className={`rr-locate-btn ${props.live.status === 'on' ? 'is-active' : ''}`} title="Live location" aria-pressed={props.live.status === 'on'} onClick={props.live.toggle}>
            {props.live.status === 'requesting' ? '…' : '◎'}
          </button>
        </div>
      </div>
    </MapContainer>
  );
}
