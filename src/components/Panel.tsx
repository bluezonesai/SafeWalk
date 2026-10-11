// Sidebar: inputs, slider, route results, photo spots.
import { useState, type ReactNode } from 'react';
import { geocode } from '../data';
import type { GeocodeResult, LatLng, RoutePreset, AnalyzedRoute, PedestrianInstruction, RouteComparison } from '../types';
import { PRESET_VALUES, presetForPreference, getRoutingProvider } from '../routing';
import { formatDistance, formatDuration } from '../geo';
import type { PhotoSpot } from '../data';
import type { PhotoSpotsState } from '../hooks';
import { SCORING_CONFIG } from '../analysis';
import { CATEGORY_COLORS, CATEGORY_LABELS } from '../config';

interface LocationInputProps {
  label: string;
  value: LatLng | null;
  valueLabel: string | null;
  picking: boolean;
  onPickToggle: () => void;
  onSelect: (p: LatLng, label: string) => void;
  onClear: () => void;
  extraActions?: { label: string; onClick: () => void; title?: string }[];
}

export function LocationInput(props: LocationInputProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const search = async () => {
    if (query.trim().length < 3) {
      setError('Type at least 3 characters.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await geocode(query);
      setResults(r);
      if (r.length === 0) setError('No matches inside San Francisco. Try a street address or place name.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Search failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rr-field">
      <label className="rr-label">{props.label}</label>
      {props.value ? (
        <div className="rr-chip">
          <span className="rr-chip-text" title={`${props.value.lat.toFixed(5)}, ${props.value.lng.toFixed(5)}`}>
            {props.valueLabel ?? `${props.value.lat.toFixed(5)}, ${props.value.lng.toFixed(5)}`}
          </span>
          <button type="button" className="rr-chip-x" onClick={props.onClear} aria-label={`Clear ${props.label}`}>×</button>
        </div>
      ) : (
        <form
          className="rr-search"
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <input
            type="text"
            value={query}
            placeholder="Search an SF address or place"
            onChange={(e) => setQuery(e.target.value)}
            aria-label={`${props.label} search`}
          />
          <button type="submit" disabled={busy} className="rr-btn rr-btn-secondary">{busy ? '…' : 'Search'}</button>
        </form>
      )}
      {!props.value && results.length > 0 && (
        <ul className="rr-results" role="listbox">
          {results.map((r) => (
            <li key={`${r.osmType}${r.osmId}`}>
              <button
                type="button"
                onClick={() => {
                  props.onSelect({ lat: r.lat, lng: r.lng }, r.shortName);
                  setResults([]);
                  setQuery('');
                }}
              >
                <strong>{r.shortName}</strong>
                <small>{r.displayName}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="rr-inline-error">{error}</p>}
      <div className="rr-actions">
        <button type="button" className={`rr-btn rr-btn-ghost ${props.picking ? 'is-active' : ''}`} onClick={props.onPickToggle}>
          {props.picking ? 'Click the map…' : props.value ? 'Move on map' : 'Pick on map'}
        </button>
        {props.extraActions?.map((a) => (
          <button key={a.label} type="button" className="rr-btn rr-btn-ghost" onClick={a.onClick} title={a.title}>
            {a.label}
          </button>
        ))}
      </div>
    </div>
  );
}

interface SafetySliderProps {
  value: number;
  onChange: (v: number) => void;
}

const PRESETS: { key: RoutePreset; label: string; hint: string }[] = [
  { key: 'fastest', label: 'Fastest', hint: 'Shortest walking time; sidewalks not favoured' },
  { key: 'balanced', label: 'Balanced', hint: 'Moderate preference for sidewalks and footways' },
  { key: 'safety', label: 'Safety-focused', hint: 'Strongly favours sidewalks, footways and lit streets; avoids alleys and steps' },
];

export function SafetySlider({ value, onChange }: SafetySliderProps) {
  const preset = presetForPreference(value);
  return (
    <div className="rr-field">
      <div className="rr-slider-head">
        <label className="rr-label" htmlFor="rr-safety">Route priority</label>
        <span className="rr-slider-value">{Math.round(value * 100)}% safety</span>
      </div>
      <input
        id="rr-safety"
        type="range"
        min={0}
        max={100}
        step={5}
        value={Math.round(value * 100)}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        aria-valuetext={`${Math.round(value * 100)} percent safety focus`}
      />
      <div className="rr-presets" role="group" aria-label="Presets">
        {PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            title={p.hint}
            className={`rr-preset ${preset === p.key ? 'is-active' : ''}`}
            onClick={() => onChange(PRESET_VALUES[p.key])}
          >
            {p.label}
          </button>
        ))}
      </div>
      <p className="rr-hint">{PRESETS.find((p) => p.key === preset)?.hint}. Changes the routing engine's pedestrian costing and how alternatives are ranked.</p>
    </div>
  );
}

interface PhotoSpotsProps {
  state: PhotoSpotsState;
  onFocus: (spot: PhotoSpot) => void;
}

export function PhotoSpots({ state, onFocus }: PhotoSpotsProps) {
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

interface RouteResultsProps {
  comparison: RouteComparison;
  selected: AnalyzedRoute | null;
  onSelect: (id: string) => void;
  onHoverInstruction: (ins: PedestrianInstruction | null) => void;
  onStartNavigation: () => void;
  showQuality: boolean;
  onToggleQuality: (v: boolean) => void;
  showSidewalks: boolean;
  onToggleSidewalks: (v: boolean) => void;
  stale: boolean;
  enriching: boolean;
  photoSection?: ReactNode;
}

function routeLabels(r: AnalyzedRoute, c: RouteComparison): string[] {
  const labels: string[] = [];
  if (r.raw.id === c.recommendedId) labels.push('Recommended');
  const fastest = c.routes.reduce((a, b) => (b.raw.durationS < a.raw.durationS ? b : a));
  if (r === fastest) labels.push('Fastest');
  const scored = c.routes.filter((x) => x.score.infrastructureScore !== null);
  if (scored.length > 1) {
    const best = scored.reduce((a, b) => ((b.score.infrastructureScore ?? 0) > (a.score.infrastructureScore ?? 0) ? b : a));
    if (r === best) labels.push('Best infrastructure');
  }
  return labels;
}

const KIND_ICON: Record<PedestrianInstruction['kind'], string> = {
  start: '▶',
  turn: '↱',
  continue: '↑',
  cross: '⇄',
  steps: '≡',
  arrive: '◉',
  info: 'i',
};

export function RouteResults(props: RouteResultsProps) {
  const { comparison, selected } = props;
  const [showFormula, setShowFormula] = useState(false);
  if (!selected) return null;
  const s = selected.score;

  return (
    <div className="rr-results-panel">
      <h2 className="rr-h2">
        Routes {props.stale && <span className="rr-badge rr-badge-warn" title="Slider changed; recalculating with new costing">updating…</span>}
        {props.enriching && !props.stale && <span className="rr-badge rr-badge-muted">loading OSM tags…</span>}
      </h2>
      <div className="rr-route-cards">
        {comparison.routes.map((r) => {
          const labels = routeLabels(r, comparison);
          const active = r.raw.id === selected.raw.id;
          return (
            <button key={r.raw.id} type="button" className={`rr-route-card ${active ? 'is-active' : ''}`} onClick={() => props.onSelect(r.raw.id)}>
              <div className="rr-route-card-top">
                <strong>{formatDuration(r.raw.durationS)}</strong>
                <span>{formatDistance(r.raw.distanceM)}</span>
              </div>
              <div className="rr-route-card-score">
                <span title="Infrastructure score (0–100)">Score {r.score.infrastructureScore ?? '—'}</span>
                <span title="Share of route with sidewalk-level data">Confidence {r.score.dataConfidence}%</span>
              </div>
              <div className="rr-route-card-labels">
                {labels.map((l) => (
                  <span key={l} className={`rr-badge ${l === 'Recommended' ? 'rr-badge-ok' : ''}`}>{l}</span>
                ))}
              </div>
            </button>
          );
        })}
      </div>
      {comparison.singleRouteOnly && <p className="rr-note">Only one route was returned by the routing service for these points, so there is nothing to compare against.</p>}

      <section className="rr-section">
        <h3 className="rr-h3">Why this route</h3>
        <ul className="rr-list">
          {comparison.rationale.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      </section>

      <section className="rr-section">
        <div className="rr-score-row">
          <div className="rr-score-tile">
            <span className="rr-score-num">{s.infrastructureScore ?? '—'}</span>
            <span className="rr-score-cap">Infrastructure score</span>
          </div>
          <div className="rr-score-tile">
            <span className="rr-score-num">{s.dataConfidence}%</span>
            <span className="rr-score-cap">Data confidence</span>
          </div>
        </div>
        <button type="button" className="rr-link" onClick={() => setShowFormula((v) => !v)}>
          {showFormula ? 'Hide' : 'How is this computed?'}
        </button>
        {showFormula && (
          <div className="rr-formula">
            <p>
              <strong>Score</strong> = 100 × Σ(quality × segment length) ÷ total length − penalties, clamped 0–100. It is an estimate of mapped pedestrian
              infrastructure along the route, <em>not</em> a measured probability of safety. Segments with no sidewalk data get a low quality value
              ({SCORING_CONFIG.quality.roadUnknownResidential} residential / {SCORING_CONFIG.quality.roadUnknownArterial} arterial), so unknown never counts as safe.
            </p>
            <p>
              <strong>Confidence</strong> = share of route length whose segments have explicit sidewalk / crossing data from the routing engine or OpenStreetMap tags.
            </p>
            <table className="rr-table">
              <tbody>
                {Object.entries(s.categoryLengthM)
                  .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
                  .map(([cat, len]) => (
                    <tr key={cat}>
                      <td>
                        <span className="rr-swatch" style={{ background: CATEGORY_COLORS[cat as keyof typeof CATEGORY_COLORS] }} />
                        {CATEGORY_LABELS[cat as keyof typeof CATEGORY_LABELS]}
                      </td>
                      <td>{formatDistance(len ?? 0)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <p>
              Crossings: {s.crossings.marked} marked/signalized, {s.crossings.unmarked} unmarked, {s.crossings.unknown} unknown markings. Steps: {s.stepsCount}.
              {s.penalties.length > 0 && <> Penalties: {s.penalties.map((p) => `${p.label} (−${p.points})`).join(', ')}.</>}
            </p>
          </div>
        )}
        <label className="rr-check">
          <input type="checkbox" checked={props.showSidewalks} onChange={(e) => props.onToggleSidewalks(e.target.checked)} /> Show where to walk (sidewalk guidance)
        </label>
        {props.showSidewalks && (
          <ul className="rr-legend rr-legend-walk">
            <li><span className="rr-line rr-line-exact" /> mapped sidewalk / path: walk here (exact)</li>
            <li><span className="rr-line rr-line-side" /> known side of street (position approximate)</li>
            <li><span className="rr-line rr-line-both" /> sidewalks both sides: either</li>
            <li><span className="rr-line rr-line-route" /> blue only: sidewalk position unknown</li>
          </ul>
        )}
        <label className="rr-check">
          <input type="checkbox" checked={props.showQuality} onChange={(e) => props.onToggleQuality(e.target.checked)} /> Colour the route by data quality
        </label>
        {props.showQuality && (
          <ul className="rr-legend">
            {(Object.keys(CATEGORY_LABELS) as (keyof typeof CATEGORY_LABELS)[])
              .filter((k) => (s.categoryLengthM[k] ?? 0) > 0)
              .map((k) => (
                <li key={k}>
                  <span className="rr-swatch" style={{ background: CATEGORY_COLORS[k] }} /> {CATEGORY_LABELS[k]}
                </li>
              ))}
            <li><span className="rr-swatch rr-swatch-dashed" /> dashed = data unknown</li>
          </ul>
        )}
      </section>

      <section className="rr-section">
        <div className="rr-section-head">
          <h3 className="rr-h3">Directions</h3>
          <button type="button" className="rr-btn rr-btn-primary rr-btn-sm" onClick={props.onStartNavigation}>Start navigation</button>
        </div>
        <ol className="rr-steps">
          {selected.instructions.map((ins) => (
            <li
              key={ins.id}
              className={`rr-step rr-step-${ins.kind}`}
              onMouseEnter={() => props.onHoverInstruction(ins)}
              onMouseLeave={() => props.onHoverInstruction(null)}
              onClick={() => props.onHoverInstruction(ins)}
            >
              <span className="rr-step-icon" aria-hidden>{KIND_ICON[ins.kind]}</span>
              <div className="rr-step-body">
                <div className="rr-step-text">{ins.text}</div>
                {ins.detail && <div className="rr-step-detail">{ins.detail}</div>}
                {ins.limitation && <div className="rr-step-limit">{ins.limitation}</div>}
              </div>
              {ins.lengthM > 0 && <span className="rr-step-dist">{formatDistance(ins.lengthM)}</span>}
            </li>
          ))}
        </ol>
      </section>

      {props.photoSection}

      {selected.limitations.length > 0 && (
        <section className="rr-section rr-limits">
          <h3 className="rr-h3">Data limitations</h3>
          <ul className="rr-list">
            {selected.limitations.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        </section>
      )}
      <p className="rr-attribution">{getRoutingProvider().attribution}. Geocoding by Nominatim. No hazard reports are shown: none are sourced.</p>
    </div>
  );
}
