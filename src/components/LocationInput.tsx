import { useState } from 'react';
import { geocode } from '../data/nominatim';
import type { GeocodeResult, LatLng } from '../types';

interface Props {
  label: string;
  value: LatLng | null;
  valueLabel: string | null;
  picking: boolean;
  onPickToggle: () => void;
  onSelect: (p: LatLng, label: string) => void;
  onClear: () => void;
  extraActions?: { label: string; onClick: () => void; title?: string }[];
}

export function LocationInput(props: Props) {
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
