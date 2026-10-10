import { useEffect, useMemo } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, Polyline, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { CONFIG } from '../config';
import type { AnalyzedRoute, LatLng, RouteComparison } from '../types';
import { CATEGORY_COLORS } from './categories';

type PickMode = 'origin' | 'destination' | null;

interface Props {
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
  userPosition: LatLng | null;
  followUser: boolean;
}

const icon = (cls: string, label: string) =>
  L.divIcon({ className: `rr-marker ${cls}`, html: `<span>${label}</span>`, iconSize: [30, 36], iconAnchor: [15, 36] });
const ORIGIN_ICON = icon('rr-marker-origin', 'A');
const DEST_ICON = icon('rr-marker-dest', 'B');
const USER_ICON = L.divIcon({ className: 'rr-user', html: '<span></span>', iconSize: [18, 18], iconAnchor: [9, 9] });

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
  const key = comparison?.routes.map((r) => r.raw.id + r.raw.distanceM).join('|');
  useEffect(() => {
    if (!comparison) return;
    const pts = comparison.routes.flatMap((r) => r.raw.geometry.map((p) => [p.lat, p.lng] as [number, number]));
    if (pts.length > 1) map.fitBounds(L.latLngBounds(pts), { padding: [40, 40] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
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

export function MapView(props: Props) {
  const { origin, destination, comparison, selected } = props;
  const alternates = useMemo(() => (comparison ? comparison.routes.filter((r) => r.raw.id !== selected?.raw.id) : []), [comparison, selected]);

  return (
    <MapContainer center={[CONFIG.initialCenter.lat, CONFIG.initialCenter.lng]} zoom={CONFIG.initialZoom} className="rr-map" zoomControl={true}>
      <TileLayer url={CONFIG.tileUrl} attribution={CONFIG.tileAttribution} maxZoom={19} />
      <ClickHandler pickMode={props.pickMode} onPick={props.onPick} />
      <FitRoutes comparison={comparison} />
      <FollowUser position={props.userPosition} enabled={props.followUser} />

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
      {props.userPosition && <Marker position={[props.userPosition.lat, props.userPosition.lng]} icon={USER_ICON} interactive={false} />}
    </MapContainer>
  );
}
