import { useState, type ReactNode } from 'react';
import { formatDistance, formatDuration } from '../geo/geometry';
import { SCORING_CONFIG } from '../analysis/scoring';
import type { AnalyzedRoute, PedestrianInstruction, RouteComparison } from '../types';
import { CATEGORY_COLORS, CATEGORY_LABELS } from './categories';
import { getRoutingProvider } from '../routing';

interface Props {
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

export function RouteResults(props: Props) {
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
