/**
 * 3-click HQ still wizard (B4). User-triggered only — not a per-frame path.
 * Step 3 chooses still size/framing or the existing flipbook bake.
 */
import { useEffect, useRef, useState } from 'react';
import { VIEWPORT_CAPTURE_STEPS } from './viewportCapture';
import {
  clampCaptureRaySteps,
  nextCaptureWizardStep,
  parseCaptureSeed,
  parseFlipbookFps,
  parseFlipbookFrameCount,
  previousCaptureWizardStep,
  type CaptureExportKind,
  type CaptureWizardStep,
} from './viewportToolbarModel';
import {
  STILL_IMAGE_BACKGROUND_CHOICES,
  STILL_IMAGE_SIZE_PRESETS,
  parseStillImageDimension,
  resolveStillImageOutputSize,
  sanitizeStillImageExport,
  stillImagePlacement,
  type StillImageBackgroundChoiceId,
  type StillImageExportRequest,
  type StillImageFraming,
  type StillImageSizePresetId,
} from '../volume/stillImageExport';
import type { DeterministicBakeOptions } from '../volume/deterministicBake';

export interface ViewportCaptureWizardProps {
  step: CaptureWizardStep;
  seed: number;
  raySteps: number;
  busy: boolean;
  onStepChange: (step: CaptureWizardStep) => void;
  onSeedChange: (seed: number) => void;
  onRayStepsChange: (steps: number) => void;
  onClose: () => void;
  onCancelExport?: () => void;
  onExport: (still: StillImageExportRequest) => void;
  initialKind?: CaptureExportKind;
  onExportFlipbook: (options: DeterministicBakeOptions) => void;
}

function stillFromWizard(input: {
  sizePreset: StillImageSizePresetId;
  customWidth: number;
  customHeight: number;
  framing: StillImageFraming;
  backgroundId: StillImageBackgroundChoiceId;
}): StillImageExportRequest {
  const preset = STILL_IMAGE_SIZE_PRESETS.find((item) => item.id === input.sizePreset)
    ?? STILL_IMAGE_SIZE_PRESETS[0];
  const backgroundChoice = STILL_IMAGE_BACKGROUND_CHOICES.find((item) => item.id === input.backgroundId)
    ?? STILL_IMAGE_BACKGROUND_CHOICES[0];
  const canvas = input.sizePreset === 'canvas';
  return {
    width: 'width' in preset ? preset.width : input.customWidth,
    height: 'height' in preset ? preset.height : input.customHeight,
    framing: canvas ? 'canvas' : (input.framing === 'canvas' ? 'contain' : input.framing),
    background: backgroundChoice.id === 'transparent'
      ? 'transparent'
      : backgroundChoice.id === 'viewport'
        ? 'viewport'
        : 'solid',
    backgroundColor: 'color' in backgroundChoice ? backgroundChoice.color : undefined,
  };
}

function readViewportSize() {
  if (typeof document === 'undefined') return { width: 16, height: 9 };
  const canvas = document.querySelector('.flame-canvas');
  return canvas instanceof HTMLCanvasElement
    ? { width: Math.max(1, canvas.width), height: Math.max(1, canvas.height) }
    : { width: 16, height: 9 };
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
  initialKind = 'still',
  onExportFlipbook,
  onCancelExport,
}: ViewportCaptureWizardProps) {
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('input:not(:disabled), select:not(:disabled), button:not(:disabled)')?.focus();
  }, [step]);
  const [exportKind, setExportKind] = useState<CaptureExportKind>(initialKind);
  const [frameCount, setFrameCount] = useState(16);
  const [fps, setFps] = useState(24);
  const [animationOutput, setAnimationOutput] = useState<'atlas' | 'sequence'>('atlas');
  const [sizePreset, setSizePreset] = useState<StillImageSizePresetId>('canvas');
  const [customWidth, setCustomWidth] = useState(1920);
  const [customHeight, setCustomHeight] = useState(1080);
  const [widthDraft, setWidthDraft] = useState('1920');
  const [heightDraft, setHeightDraft] = useState('1080');
  const [source, setSource] = useState(readViewportSize);
  const commitWidth = () => {
    const next = parseStillImageDimension(widthDraft) ?? customWidth;
    setCustomWidth(next);
    setWidthDraft(String(next));
    return next;
  };
  const commitHeight = () => {
    const next = parseStillImageDimension(heightDraft) ?? customHeight;
    setCustomHeight(next);
    setHeightDraft(String(next));
    return next;
  };
  const [framing, setFraming] = useState<StillImageFraming>('contain');
  const [backgroundId, setBackgroundId] = useState<StillImageBackgroundChoiceId>('viewport');
  const previous = initialKind === 'flipbook' && step === 'export' && exportKind === 'flipbook'
    ? null
    : previousCaptureWizardStep(step);

  const stillRequest = stillFromWizard({
    sizePreset, customWidth, customHeight, framing, backgroundId,
  });
  const still = sanitizeStillImageExport(stillRequest);
  useEffect(() => {
    const refreshSource = () => {
      const next = readViewportSize();
      setSource((current) => current.width === next.width && current.height === next.height
        ? current
        : next);
    };
    refreshSource();
    const canvas = document.querySelector('.flame-canvas');
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(refreshSource);
    const attributeObserver = typeof MutationObserver === 'undefined'
      ? null
      : new MutationObserver(refreshSource);
    if (canvas) {
      resizeObserver?.observe(canvas);
      attributeObserver?.observe(canvas, { attributes: true, attributeFilter: ['width', 'height'] });
    }
    window.addEventListener('resize', refreshSource);
    return () => {
      resizeObserver?.disconnect();
      attributeObserver?.disconnect();
      window.removeEventListener('resize', refreshSource);
    };
  }, [step, sizePreset]);
  const output = resolveStillImageOutputSize(source.width, source.height, still);
  const placement = stillImagePlacement(
    source.width, source.height, output.width, output.height, still.framing,
  );

  return (
    <form
      ref={formRef}
      className="viewport-capture-wizard"
      aria-label="Capture haute qualité"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || (busy && !onCancelExport)) return;
        event.preventDefault();
        event.stopPropagation();
        if (busy) onCancelExport?.(); else onClose();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        if (step === 'export') {
          if (exportKind === 'flipbook') {
            onExportFlipbook({ frameCount, fps, seed, output: animationOutput });
            return;
          }
          const currentSource = readViewportSize();
          setSource(currentSource);
          const request = stillFromWizard({
            sizePreset,
            customWidth: commitWidth(),
            customHeight: commitHeight(),
            framing,
            backgroundId,
          });
          const currentOutput = resolveStillImageOutputSize(
            currentSource.width, currentSource.height, sanitizeStillImageExport(request),
          );
          onExport({ ...request, ...currentOutput });
          return;
        }
        onStepChange(nextCaptureWizardStep(step));
      }}
    >
      <p className="viewport-capture-wizard__kicker">
        {step === 'seed' ? '1 / 3 · Seed' : step === 'steps' ? '2 / 3 · Pas' : '3 / 3 · Image'}
      </p>
      {step === 'seed' && (
        <label className="viewport-capture-wizard__field">
          <span>Seed déterministe</span>
          <input
            type="number"
            min={0}
            max={65535}
            value={seed}
            aria-label="Seed déterministe de capture"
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
        <>
          <label className="viewport-capture-wizard__field">
            <span>Type</span>
            <select
              aria-label="Type d’export"
              value={exportKind}
              onChange={(event) => setExportKind(event.currentTarget.value as CaptureExportKind)}
            >
              <option value="still">Image unique</option>
              <option value="flipbook">Animation</option>
            </select>
          </label>
          {exportKind === 'flipbook' && (
            <>
              <label className="viewport-capture-wizard__field">
                <span>Seed déterministe</span>
                <input
                  type="number"
                  min={0}
                  max={65535}
                  value={seed}
                  aria-label="Seed déterministe du flipbook"
                  onChange={(event) => {
                    const next = parseCaptureSeed(event.currentTarget.value);
                    if (next === null) return;
                    onSeedChange(next);
                  }}
                />
              </label>
              <div className="viewport-capture-wizard__pair">
                <label className="viewport-capture-wizard__field">
                  <span>Images</span>
                  <input
                    type="number"
                    min={1}
                    max={256}
                    value={frameCount}
                    aria-label="Nombre d’images du flipbook"
                    onChange={(event) => {
                      const next = parseFlipbookFrameCount(event.currentTarget.value);
                      if (next === null) return;
                      setFrameCount(next);
                    }}
                  />
                </label>
                <label className="viewport-capture-wizard__field">
                  <span>Images / s</span>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={fps}
                    aria-label="Images par seconde du flipbook"
                    onChange={(event) => {
                      const next = parseFlipbookFps(event.currentTarget.value);
                      if (next === null) return;
                      setFps(next);
                    }}
                  />
                </label>
              </div>
              <label className="viewport-capture-wizard__field">
                <span>Sortie animée</span>
                <select aria-label="Sortie animée" value={animationOutput}
                  onChange={(event) => setAnimationOutput(event.currentTarget.value === 'sequence' ? 'sequence' : 'atlas')}>
                  <option value="atlas">Atlas PNG + JSON</option>
                  <option value="sequence">Séquence PNG (ZIP)</option>
                </select>
              </label>
              <p className="viewport-capture-wizard__summary">
                {frameCount} images · {fps} i/s · {(frameCount / fps).toFixed(2)} s de lecture.
                {animationOutput === 'sequence'
                  ? ' Un ZIP contient les PNG numérotés et leur cadence. Limite de 256 Mio.'
                  : ' Un atlas PNG et un fichier JSON conservent les images et leur cadence.'}
                {' Fond transparent estimé depuis un rendu sur noir. La scène revient à son état de départ.'}
              </p>
            </>
          )}
          {exportKind === 'still' && (
            <>
          <label className="viewport-capture-wizard__field">
            <span>Format</span>
            <select
              aria-label="Format d’export"
              value={sizePreset}
              onChange={(event) => {
                const next = event.currentTarget.value as StillImageSizePresetId;
                setSizePreset(next);
                if (next !== 'canvas' && framing === 'canvas') setFraming('contain');
              }}
            >
              {STILL_IMAGE_SIZE_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>{preset.label}</option>
              ))}
            </select>
          </label>
          {sizePreset === 'custom' && (
            <div className="viewport-capture-wizard__pair">
              <label className="viewport-capture-wizard__field">
                <span>Largeur</span>
                <input
                  type="number"
                  min={64}
                  max={4096}
                  value={widthDraft}
                  aria-label="Largeur d’export en pixels"
                  onChange={(event) => setWidthDraft(event.currentTarget.value)}
                  onBlur={commitWidth}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                    event.preventDefault();
                    commitWidth();
                  }}
                />
              </label>
              <label className="viewport-capture-wizard__field">
                <span>Hauteur</span>
                <input
                  type="number"
                  min={64}
                  max={4096}
                  value={heightDraft}
                  aria-label="Hauteur d’export en pixels"
                  onChange={(event) => setHeightDraft(event.currentTarget.value)}
                  onBlur={commitHeight}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                    event.preventDefault();
                    commitHeight();
                  }}
                />
              </label>
            </div>
          )}
          <label className="viewport-capture-wizard__field">
            <span>Cadrage</span>
            <select
              aria-label="Cadrage d’export"
              value={sizePreset === 'canvas' ? 'canvas' : framing}
              disabled={sizePreset === 'canvas'}
              onChange={(event) => setFraming(event.currentTarget.value as StillImageFraming)}
            >
              {sizePreset === 'canvas' && <option value="canvas">Pixels du canvas</option>}
              <option value="contain">Contenir (bandes)</option>
              <option value="cover">Couvrir (recadrage)</option>
            </select>
          </label>
          <label className="viewport-capture-wizard__field">
            <span>Fond</span>
            <select
              aria-label="Fond d’export"
              value={backgroundId}
              onChange={(event) => setBackgroundId(event.currentTarget.value as StillImageBackgroundChoiceId)}
            >
              {STILL_IMAGE_BACKGROUND_CHOICES.map((choice) => (
                <option key={choice.id} value={choice.id}>{choice.label}</option>
              ))}
            </select>
          </label>
          <div
            className="viewport-capture-wizard__preview"
            data-alpha={still.background === 'transparent' ? 'true' : 'false'}
            aria-label="Aperçu du cadrage"
            style={{ aspectRatio: `${output.width} / ${output.height}` }}
          >
            <span
              className="viewport-capture-wizard__preview-source"
              style={{
                left: `${(placement.destX / output.width) * 100}%`,
                top: `${(placement.destY / output.height) * 100}%`,
                width: `${(placement.destWidth / output.width) * 100}%`,
                height: `${(placement.destHeight / output.height) * 100}%`,
              }}
            />
          </div>
          <p className="viewport-capture-wizard__summary">
            Seed {seed} · {raySteps} pas · {output.width}×{output.height} · {still.framing}.
            Aperçu du cadrage seulement, pas le still HQ.
            {still.alphaMethod
              ? ' Les décors gardent leur opacité. Le rendu des flammes peut varier sur un fond clair.'
              : ' PNG opaque. La seed ne fige pas toute la scène.'}
          </p>
            </>
          )}
        </>
      )}
      <div className="viewport-capture-wizard__actions">
        <button
          type="button"
          className="text-button"
          disabled={busy && !onCancelExport}
          onClick={() => busy ? onCancelExport?.() : (previous === null ? onClose() : onStepChange(previous))}
        >
          {busy && onCancelExport ? 'Annuler l’export' : previous === null ? 'Annuler' : 'Retour'}
        </button>
        <button type="submit" className="secondary-button" disabled={busy}>
          {step === 'export'
            ? (busy ? 'Export…' : exportKind === 'flipbook' ? (animationOutput === 'sequence' ? 'Exporter séquence PNG' : 'Exporter flipbook') : 'Exporter PNG')
            : 'Suivant'}
        </button>
      </div>
    </form>
  );
}
