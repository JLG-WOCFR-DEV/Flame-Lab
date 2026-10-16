/**
 * Volume export choices. Reuses the portable scene, the still wizard and the flipbook.
 * Planar keeps the immediate PNG path.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RuntimeStatus } from '../types';
import { DEFAULT_HIGH_QUALITY_CAPTURE_RAY_STEPS } from '../volume/renderQualityLimits';
import { OPEN_FLIPBOOK_WIZARD_EVENT } from '../workbench/flipbookWizard';
import type { FlameViewportHandle } from './FlameViewport';
import { VIEWPORT_CAPTURE_DEFAULT_SEED } from './viewportCapture';
import type { CaptureExportKind, CaptureWizardStep } from './viewportToolbarModel';

export function useViewportExportEntry(input: {
  isVolume: boolean;
  withPlanar: (run: (api: FlameViewportHandle) => void) => void;
  onStatus: (status: RuntimeStatus) => void;
  setWizardOpen: (open: boolean) => void;
  setWizardStep: (step: CaptureWizardStep) => void;
  setCaptureKind: (kind: CaptureExportKind) => void;
  setSeed: (seed: number) => void;
  setRaySteps: (steps: number) => void;
}) {
  const {
    isVolume, withPlanar, onStatus, setWizardOpen, setWizardStep, setCaptureKind, setSeed, setRaySteps,
  } = input;
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportButtonRef = useRef<HTMLButtonElement>(null);
  const closeExportMenu = useCallback((restoreFocus = false) => {
    setExportMenuOpen(false);
    if (restoreFocus) exportButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!exportMenuOpen) return undefined;
    const menu = document.getElementById('viewport-export-menu');
    menu?.querySelector('button')?.focus();
    const outside = (target: EventTarget | null) => target instanceof Node
      && !menu?.contains(target) && !exportButtonRef.current?.contains(target);
    const onPointerDown = (event: PointerEvent) => {
      if (outside(event.target)) closeExportMenu();
    };
    const onFocusIn = (event: FocusEvent) => {
      if (outside(event.target)) closeExportMenu();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeExportMenu(true);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('focusin', onFocusIn);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('focusin', onFocusIn);
    };
  }, [closeExportMenu, exportMenuOpen]);

  const openCapture = useCallback((kind: CaptureExportKind = 'still') => {
    if (!isVolume) {
      withPlanar((api) => {
        void api.capturePng().then((fileName) => {
          onStatus({ phase: 'ready', message: `PNG 2D exporté : ${fileName}` });
        }).catch((error: unknown) => {
          onStatus({
            phase: 'error',
            message: error instanceof Error ? error.message : 'Échec du PNG 2D.',
          });
        });
      });
      return;
    }
    setExportMenuOpen(false);
    setCaptureKind(kind);
    setWizardStep(kind === 'flipbook' ? 'export' : 'seed');
    setSeed(VIEWPORT_CAPTURE_DEFAULT_SEED);
    setRaySteps(DEFAULT_HIGH_QUALITY_CAPTURE_RAY_STEPS);
    setWizardOpen(true);
  }, [
    isVolume, onStatus, setCaptureKind, setRaySteps, setSeed, setWizardOpen, setWizardStep, withPlanar,
  ]);

  useEffect(() => {
    const openFlipbook = () => openCapture('flipbook');
    window.addEventListener(OPEN_FLIPBOOK_WIZARD_EVENT, openFlipbook);
    return () => window.removeEventListener(OPEN_FLIPBOOK_WIZARD_EVENT, openFlipbook);
  }, [openCapture]);

  const toggleExportMenu = () => {
    setWizardOpen(false);
    setExportMenuOpen((open) => !open);
  };

  return { exportMenuOpen, exportButtonRef, openCapture, closeExportMenu, toggleExportMenu };
}

export function ViewportExportMenu({
  open,
  onExportPortableScene,
  onConfiguration,
  onClose,
  onStill,
  onFlipbook,
}: {
  open: boolean;
  onExportPortableScene?: () => void;
  onConfiguration?: () => void;
  onClose: (restoreFocus: boolean) => void;
  onStill: () => void;
  onFlipbook: () => void;
}) {
  if (!open) return null;
  return (
    <div id="viewport-export-menu" className="viewport-export-menu" role="group" aria-label="Sorties à exporter">
      {onExportPortableScene && (
        <button type="button" className="secondary-button" onClick={() => {
          onClose(true);
          onExportPortableScene();
        }}>
          <strong>Scène portable</strong>
          <span>Reprendre le travail · .flame-scene</span>
        </button>
      )}
      {onConfiguration && (
        <button type="button" className="secondary-button" onClick={() => { onClose(true); onConfiguration(); }}>
          <strong>Configuration réutilisable</strong>
          <span>Sources et réglages · deux fichiers · redémarrage en pause</span>
        </button>
      )}
      <button type="button" className="secondary-button" onClick={() => { onClose(false); onStill(); }}>
        <strong>Image PNG</strong>
        <span>Enregistrer une vue de l’effet</span>
      </button>
      <button type="button" className="secondary-button" onClick={() => { onClose(false); onFlipbook(); }}>
        <strong>Flipbook</strong>
        <span>Animation · atlas PNG et JSON</span>
      </button>
      <p>Le fond est transparent et les décors gardent leur opacité. L’aspect des flammes peut varier selon le fond de destination.</p>
      <button type="button" className="text-button" onClick={() => onClose(true)}>
        Annuler
      </button>
    </div>
  );
}
