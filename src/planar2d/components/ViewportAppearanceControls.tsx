import { useId, type CSSProperties } from 'react';
import {
  VIEWPORT_BACKGROUND_PATTERNS,
  VIEWPORT_BACKGROUND_PRESETS,
  type ViewportAppearance,
} from '../viewport/viewportAppearance';

interface ViewportAppearanceControlsProps {
  appearance: ViewportAppearance;
  onChange: (appearance: ViewportAppearance) => void;
}

export function ViewportAppearanceControls({
  appearance,
  onChange,
}: ViewportAppearanceControlsProps) {
  const titleId = useId();
  const helpId = useId();
  return (
    <section className="viewport-appearance-controls" aria-labelledby={titleId}>
      <div className="viewport-appearance-controls__heading">
        <div>
          <h3 id={titleId}>Fond du viewport</h3>
          <p id={helpId}>Un fond ardoise détache mieux les fumées sombres. Le motif sert de repère spatial.</p>
        </div>
        <label className="viewport-color-picker">
          <span>Couleur personnalisée</span>
          <input
            type="color"
            value={appearance.color}
            aria-describedby={helpId}
            onChange={(event) => onChange({ ...appearance, color: event.currentTarget.value })}
          />
        </label>
      </div>

      <div className="viewport-background-swatches" role="group" aria-label="Couleurs de fond prédéfinies">
        {VIEWPORT_BACKGROUND_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            aria-label={`${preset.label}, ${preset.color}`}
            aria-pressed={appearance.color === preset.color}
            data-tip={`${preset.label} · ${preset.color}`}
            onClick={() => onChange({ ...appearance, color: preset.color })}
          >
            <span
              className="viewport-background-swatch"
              style={{ '--swatch-color': preset.color } as CSSProperties}
              aria-hidden="true"
            />
            <span>{preset.label}</span>
          </button>
        ))}
      </div>

      <div className="viewport-pattern-options" role="group" aria-label="Motif du fond">
        {VIEWPORT_BACKGROUND_PATTERNS.map((pattern) => (
          <button
            key={pattern.id}
            type="button"
            aria-pressed={appearance.pattern === pattern.id}
            aria-label={pattern.label}
            data-tip={pattern.label}
            onClick={() => onChange({ ...appearance, pattern: pattern.id })}
          >
            <span className="viewport-pattern-preview" data-pattern={pattern.id} aria-hidden="true" />
            <span>{pattern.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
