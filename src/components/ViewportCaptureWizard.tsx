/**
 * 3-click HQ still wizard (B4). User-triggered only — not a per-frame path.
 */
import { VIEWPORT_CAPTURE_STEPS } from './viewportCapture';
import {
  clampCaptureRaySteps,
  nextCaptureWizardStep,
  parseCaptureSeed,
  previousCaptureWizardStep,
  type CaptureWizardStep,
} from './viewportToolbarModel';

export interface ViewportCaptureWizardProps {
  step: CaptureWizardStep;
  seed: number;
  raySteps: number;
  busy: boolean;
  onStepChange: (step: CaptureWizardStep) => void;
  onSeedChange: (seed: number) => void;
  onRayStepsChange: (steps: number) => void;
  onClose: () => void;
  onExport: () => void;
}

export function ViewportCaptureWizard({
  step,
  seed,
  raySteps,
  busy,
  onStepChange,
  onSeedChange,
  onRayStepsChange,
  onClose,
  onExport,
}: ViewportCaptureWizardProps) {
  const previous = previousCaptureWizardStep(step);
  return (
    <form
      className="viewport-capture-wizard"
      aria-label="Capture haute qualité"
      onSubmit={(event) => {
        event.preventDefault();
        if (step === 'export') {
          onExport();
          return;
        }
        onStepChange(nextCaptureWizardStep(step));
      }}
    >
      <p className="viewport-capture-wizard__kicker">
        {step === 'seed' ? '1 / 3 · Seed' : step === 'steps' ? '2 / 3 · Pas' : '3 / 3 · PNG'}
      </p>
      {step === 'seed' && (
        <label className="viewport-capture-wizard__field">
          <span>Seed déterministe</span>
          <input
            type="number"
            min={0}
            max={65535}
            value={seed}
            aria-label="Seed de capture"
            onChange={(event) => {
              const next = parseCaptureSeed(event.currentTarget.value);
              if (next === null) return;
              onSeedChange(next);
            }}
          />
        </label>
      )}
      {step === 'steps' && (
        <div className="viewport-capture-wizard__steps" role="group" aria-label="Pas de raymarch">
          {VIEWPORT_CAPTURE_STEPS.map((steps) => (
            <button
              key={steps}
              type="button"
              data-active={raySteps === steps ? 'true' : 'false'}
              aria-pressed={raySteps === steps}
              onClick={() => onRayStepsChange(clampCaptureRaySteps(steps))}
            >
              {steps}
            </button>
          ))}
        </div>
      )}
      {step === 'export' && (
        <p className="viewport-capture-wizard__summary">
          Seed {seed} · {raySteps} pas · PNG canvas. Un rendu extra, pas un readback par frame.
        </p>
      )}
      <div className="viewport-capture-wizard__actions">
        <button
          type="button"
          className="text-button"
          onClick={() => (previous === null ? onClose() : onStepChange(previous))}
        >
          {previous === null ? 'Annuler' : 'Retour'}
        </button>
        <button type="submit" className="secondary-button" disabled={busy}>
          {step === 'export'
            ? (busy ? 'Export…' : 'Exporter PNG')
            : 'Suivant'}
        </button>
      </div>
    </form>
  );
}
