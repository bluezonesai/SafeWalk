import { PRESET_VALUES, presetForPreference } from '../routing/costing';
import type { RoutePreset } from '../types';

interface Props {
  value: number;
  onChange: (v: number) => void;
}

const PRESETS: { key: RoutePreset; label: string; hint: string }[] = [
  { key: 'fastest', label: 'Fastest', hint: 'Shortest walking time; sidewalks not favoured' },
  { key: 'balanced', label: 'Balanced', hint: 'Moderate preference for sidewalks and footways' },
  { key: 'safety', label: 'Safety-focused', hint: 'Strongly favours sidewalks, footways and lit streets; avoids alleys and steps' },
];

export function SafetySlider({ value, onChange }: Props) {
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
