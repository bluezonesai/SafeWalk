import { formatDistance } from '../geo/geometry';
import type { PhotoSpot } from '../data/photoSpots';
import type { PhotoSpotsState } from '../hooks/usePhotoSpots';

interface Props {
  state: PhotoSpotsState;
  onFocus: (spot: PhotoSpot) => void;
}

export function PhotoSpots({ state, onFocus }: Props) {
  return (
    <section className="rr-section">
      <h3 className="rr-h3">Photo spots along the way</h3>
      {state.status === 'loading' && <p className="rr-hint">Looking up viewpoints, artwork, parks and landmarks near the route…</p>}
      {state.status === 'unavailable' && (
        <p className="rr-note">
          Photo-spot lookup is unavailable right now (OpenStreetMap's Overpass service did not respond). This does not mean there are none.{' '}
          <button type="button" className="rr-link" onClick={state.retry}>Try again</button>
        </p>
      )}
      {state.status === 'done' && state.spots.length === 0 && <p className="rr-hint">No viewpoints, artwork, parks or landmarks are mapped within 120 m of this route.</p>}
      {state.spots.length > 0 && (
        <ul className="rr-spots">
          {state.spots.map((s) => (
            <li key={s.id}>
              <button type="button" className="rr-spot" onClick={() => onFocus(s)}>
                <span className="rr-spot-icon" aria-hidden>📷</span>
                <span className="rr-spot-body">
                  <strong>{s.name}</strong>
                  <small>
                    {s.kind} · {formatDistance(s.alongRouteM)} along · {s.offRouteM} m off route
                  </small>
                  {s.description && <small className="rr-spot-desc">{s.description}</small>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="rr-hint">Sourced from OpenStreetMap tourism, historic, park and viewpoint tags within 120 m of the route. It is a list of mapped places, not a quality rating.</p>
    </section>
  );
}
