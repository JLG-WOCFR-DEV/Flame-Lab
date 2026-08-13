import { useCallback, useState } from 'react';
import {
  CAMERA_BOOKMARK_IDS,
  loadCameraBookmarks,
  planarBookmarkFromRoi,
  saveCameraBookmarks,
  type CameraBookmarkId,
  type CameraBookmarksState,
} from '../workbench/cameraBookmarks';
import type { MutableRefObject } from 'react';
import type { BackendMode, RuntimeStatus } from '../types';
import { VOLUME_CAMERA_SHORTCUTS } from '../volume/volumeCamera';
import {
  DEFAULT_HIGH_QUALITY_CAPTURE_RAY_STEPS,
  MAX_VOLUME_RAY_STEPS,
  MIN_VOLUME_RAY_STEPS,
} from '../volume/renderQualityLimits';
import { sanitizeHighQualityCaptureOptions } from '../volume/highQualityCapture';
import { isPlanarMacDensifyEnabled } from '../simulation/planarDisplayBlit';
import { PLANAR_BASE_RESOLUTION } from '../simulation/planarViewRoi';
import { PanelIcon } from './ControlPrimitives';
import type { FlameViewportHandle } from './FlameViewport';
import type { VolumeFireViewportHandle } from './VolumeFireViewport';

import {
  VIEWPORT_CAPTURE_DEFAULT_SEED,
  VIEWPORT_CAPTURE_STEPS,
} from './viewportCapture';

const PLANAR_SHORTCUTS_CROP = [
  { keys: 'Molette', label: 'Crop UV' },
  { keys: 'Glisser', label: 'Pan' },
  { keys: '2× clic', label: 'Full' },
] as const;

const PLANAR_SHORTCUTS_DENSIFY = [
  { keys: 'Molette', label: 'Crop · MAC au focus' },
  { keys: 'Glisser', label: 'Pan' },
  { keys: '2× clic', label: 'Full' },
] as const;

type CaptureWizardStep = 'seed' | 'steps' | 'export';

export interface ViewportToolbarProps {
  backend: BackendMode;
  volumeRef: MutableRefObject<VolumeFireViewportHandle | null>;
  planarRef: MutableRefObject<FlameViewportHandle | null>;
  followEnabled: boolean;
  onFollowChange?: (enabled: boolean) => void;
  zoom: number;
  resolution?: number;
  onStatus: (status: RuntimeStatus) => void;
}

export function ViewportToolbar({
  backend,
  volumeRef,
  planarRef,
  followEnabled,
  onFollowChange,
  zoom,
  resolution,
  onStatus,
}: ViewportToolbarProps) {
  const isVolume = backend === 'volume3d';
  const [freeFly, setFreeFly] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<CaptureWizardStep>('seed');
  const [seed, setSeed] = useState(VIEWPORT_CAPTURE_DEFAULT_SEED);
  const [raySteps, setRaySteps] = useState(DEFAULT_HIGH_QUALITY_CAPTURE_RAY_STEPS);
  const [busy, setBusy] = useState(false);
  const [bookmarks, setBookmarks] = useState(loadCameraBookmarks);

  const withVolume = useCallback((run: (api: VolumeFireViewportHandle) => void) => {
    const api = volumeRef.current;
    if (!api?.isReady?.()) return;
    run(api);
  }, [volumeRef]);

  const withPlanar = useCallback((run: (api: FlameViewportHandle) => void) => {
    const api = planarRef.current;
    if (!api?.isReady?.()) return;
    run(api);
  }, [planarRef]);

  const resetHome = () => {
    if (isVolume) {
      withVolume((api) => {
        api.resetCameraPose?.();
        setFreeFly(false);
      });
      return;
    }
    withPlanar((api) => api.resetView());
  };

  const commitBookmarks = (next: CameraBookmarksState) => {
    setBookmarks(next);
    saveCameraBookmarks(next);
  };

  const storeBookmark = (id: CameraBookmarkId) => {
    if (isVolume) {
      const pose = volumeRef.current?.getCameraPose?.();
      if (!pose) return;
      commitBookmarks({
        ...bookmarks,
        volume: {
          ...bookmarks.volume,
          [id]: { kind: 'volume3d', ...pose },
        },
      });
      return;
    }
    const roi = planarRef.current?.getRoi?.();
    if (!roi) return;
    commitBookmarks({
      ...bookmarks,
      planar: {
        ...bookmarks.planar,
        [id]: planarBookmarkFromRoi(roi),
      },
    });
  };

  const applyBookmark = (id: CameraBookmarkId) => {
    if (isVolume) {
      const slot = bookmarks.volume[id];
      if (!slot) return;
      withVolume((api) => {
        api.applyCameraPose?.(slot);
        setFreeFly(slot.freeFly);
      });
      return;
    }
    const slot = bookmarks.planar[id];
    if (!slot) return;
    withPlanar((api) => api.setRoi?.(slot));
  };

  const toggleFreeFly = () => {
    withVolume((api) => {
      const next = api.toggleCameraFreeFly?.() ?? !freeFly;
      setFreeFly(Boolean(next));
    });
  };

  const openCapture = () => {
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
    setWizardStep('seed');
    setSeed(VIEWPORT_CAPTURE_DEFAULT_SEED);
    setRaySteps(DEFAULT_HIGH_QUALITY_CAPTURE_RAY_STEPS);
    setWizardOpen(true);
  };

  const exportHq = async () => {
    const api = volumeRef.current;
    if (!api?.isReady?.() || busy) return;
    setBusy(true);
    try {
      const options = sanitizeHighQualityCaptureOptions(
        { seed, raySteps },
        {
          raySteps: DEFAULT_HIGH_QUALITY_CAPTURE_RAY_STEPS,
          renderScale: 1,
          denoise: true,
          denoiseStrength: 0.4,
        },
      );
      const fileName = await api.captureHighQualityFrame(options);
      onStatus({ phase: 'ready', message: `Capture HQ exportée : ${fileName}` });
      setWizardOpen(false);
    } catch (error: unknown) {
      onStatus({
        phase: 'error',
        message: error instanceof Error ? error.message : 'Échec de la capture HQ.',
      });
    } finally {
      setBusy(false);
    }
  };

  const scale = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const percent = Math.round(scale * 100);
  const mac = resolution && resolution > 0
    ? resolution
    : PLANAR_BASE_RESOLUTION;
  const shortcuts = isVolume
    ? VOLUME_CAMERA_SHORTCUTS
    : (isPlanarMacDensifyEnabled() ? PLANAR_SHORTCUTS_DENSIFY : PLANAR_SHORTCUTS_CROP);

  return (
    <div className="viewport-camera-overlay" role="toolbar" aria-label="Outils viewport">
      <div className="viewport-camera-overlay__tools">
        {!isVolume && (
          <>
            <button
              type="button"
              data-tip={isPlanarMacDensifyEnabled()
                ? 'Rapprocher. Au focus, MAC 1024² et reset honnête des champs.'
                : 'Rapprocher le crop UV (grille MAC inchangée)'}
              aria-label="Rapprocher"
              onClick={() => withPlanar((api) => api.zoomIn())}
            >
              <span className="viewport-camera-overlay__glyph" aria-hidden="true">+</span>
            </button>
            <button
              type="button"
              data-tip="Élargir le placement"
              aria-label="Élargir"
              onClick={() => withPlanar((api) => api.zoomOut())}
            >
              <span className="viewport-camera-overlay__glyph" aria-hidden="true">−</span>
            </button>
          </>
        )}
        <button
          type="button"
          data-tip={isVolume
            ? 'Home : émetteur sélectionné + domaine (pas de rebuild)'
            : 'Domaine complet (double-clic)'}
          aria-label="Cadrage par défaut"
          onClick={resetHome}
        >
          <PanelIcon name="refresh" size={14} />
        </button>
        {CAMERA_BOOKMARK_IDS.map((id) => {
          const filled = Boolean(isVolume ? bookmarks.volume[id] : bookmarks.planar[id]);
          return (
            <button
              key={id}
              type="button"
              className="viewport-camera-overlay__mark"
              data-active={filled ? 'true' : 'false'}
              data-tip={filled
                ? `Aller au bookmark ${id.toUpperCase()} · ↻ pour écraser`
                : `Mémoriser la vue dans ${id.toUpperCase()}`}
              aria-label={filled
                ? `Bookmark caméra ${id.toUpperCase()}`
                : `Enregistrer bookmark ${id.toUpperCase()}`}
              onClick={(event) => {
                if (!filled || event.shiftKey || event.altKey) storeBookmark(id);
                else applyBookmark(id);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                storeBookmark(id);
              }}
            >
              {id.toUpperCase()}
            </button>
          );
        })}
        {isVolume && onFollowChange && (
          <button
            type="button"
            data-tip="Suivre l’émetteur sélectionné"
            aria-label="Suivre l’émetteur"
            aria-pressed={followEnabled}
            data-active={followEnabled ? 'true' : 'false'}
            onClick={() => onFollowChange(!followEnabled)}
          >
            <PanelIcon name="eye" size={14} />
          </button>
        )}
        {isVolume && (
          <button
            type="button"
            data-tip="Vol libre (V) — Z/W S Q/A · flèches · R/F hauteur"
            aria-label="Vol libre"
            aria-pressed={freeFly}
            data-active={freeFly ? 'true' : 'false'}
            onClick={toggleFreeFly}
          >
            <PanelIcon name="cube" size={14} />
          </button>
        )}
        {!isVolume && (
          <>
            <span
              className="viewport-camera-overlay__zoom tabular-nums"
              data-tip="Échelle de placement (100 % = domaine entier)"
              aria-live="polite"
              aria-label={`Échelle de placement ${percent} pour cent`}
            >
              {percent}%
            </span>
            <span
              className="viewport-camera-overlay__zoom tabular-nums"
              data-tip={isPlanarMacDensifyEnabled()
                ? 'Grille MAC réelle (après rebuild). Densify proto : les champs sont réinitialisés, pas remappés.'
                : 'Grille MAC réelle. Le zoom recadre en UV ; la densify est désactivée.'}
              aria-live="polite"
              aria-label={`Résolution MAC ${mac} par ${mac}`}
            >
              MAC {mac}²
            </span>
          </>
        )}
        <button
          type="button"
          data-tip={isVolume
            ? 'Capture HQ : seed, pas, PNG'
            : 'PNG du canvas affiché (pas de densify)'}
          aria-label={isVolume ? 'Capture haute qualité' : 'Exporter PNG'}
          data-active={wizardOpen ? 'true' : 'false'}
          onClick={openCapture}
        >
          <PanelIcon name="camera" size={14} />
        </button>
        <button
          type="button"
          data-tip="Afficher / masquer les raccourcis"
          aria-label={showShortcuts ? 'Masquer les raccourcis' : 'Afficher les raccourcis'}
          aria-pressed={showShortcuts}
          data-active={showShortcuts ? 'true' : 'false'}
          onClick={() => setShowShortcuts((value) => !value)}
        >
          <span className="viewport-camera-overlay__glyph" aria-hidden="true">?</span>
        </button>
      </div>

      {showShortcuts && (
        <ul className="viewport-camera-overlay__shortcuts" aria-label="Raccourcis viewport">
          {shortcuts.map((item) => (
            <li key={item.keys}>
              <kbd>{item.keys}</kbd>
              <span>{item.label}</span>
            </li>
          ))}
        </ul>
      )}

      {wizardOpen && isVolume && (
        <form
          className="viewport-capture-wizard"
          aria-label="Capture haute qualité"
          onSubmit={(event) => {
            event.preventDefault();
            if (wizardStep === 'seed') setWizardStep('steps');
            else if (wizardStep === 'steps') setWizardStep('export');
            else void exportHq();
          }}
        >
          <p className="viewport-capture-wizard__kicker">
            {wizardStep === 'seed' ? '1 / 3 · Seed' : wizardStep === 'steps' ? '2 / 3 · Pas' : '3 / 3 · PNG'}
          </p>
          {wizardStep === 'seed' && (
            <label className="viewport-capture-wizard__field">
              <span>Seed déterministe</span>
              <input
                type="number"
                min={0}
                max={65535}
                value={seed}
                aria-label="Seed de capture"
                onChange={(event) => {
                  const raw = event.currentTarget.value;
                  if (raw === '') return;
                  const next = Number(raw);
                  if (!Number.isFinite(next)) return;
                  setSeed(Math.max(0, Math.min(65535, Math.round(next))));
                }}
              />
            </label>
          )}
          {wizardStep === 'steps' && (
            <div className="viewport-capture-wizard__steps" role="group" aria-label="Pas de raymarch">
              {VIEWPORT_CAPTURE_STEPS.map((steps) => (
                <button
                  key={steps}
                  type="button"
                  data-active={raySteps === steps ? 'true' : 'false'}
                  aria-pressed={raySteps === steps}
                  onClick={() => setRaySteps(Math.max(
                    MIN_VOLUME_RAY_STEPS,
                    Math.min(MAX_VOLUME_RAY_STEPS, steps),
                  ))}
                >
                  {steps}
                </button>
              ))}
            </div>
          )}
          {wizardStep === 'export' && (
            <p className="viewport-capture-wizard__summary">
              Seed {seed} · {raySteps} pas · PNG canvas. Un rendu extra, pas un readback par frame.
            </p>
          )}
          <div className="viewport-capture-wizard__actions">
            <button
              type="button"
              className="text-button"
              onClick={() => (wizardStep === 'seed'
                ? setWizardOpen(false)
                : setWizardStep(wizardStep === 'export' ? 'steps' : 'seed'))}
            >
              {wizardStep === 'seed' ? 'Annuler' : 'Retour'}
            </button>
            <button type="submit" className="secondary-button" disabled={busy}>
              {wizardStep === 'export'
                ? (busy ? 'Export…' : 'Exporter PNG')
                : 'Suivant'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
