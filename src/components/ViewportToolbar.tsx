/** 2D/3D viewport chrome; user-triggered bookmarks and capture delegate to model/wizard. */
import { useCallback, useState, type MutableRefObject,type ReactNode } from 'react';
import {
  saveCameraBookmarks,
  type CameraBookmarkId,
  type CameraBookmarksState,
} from '../workbench/cameraBookmarks';
import type { BackendMode, RuntimeStatus } from '../types';
import { VOLUME_CAMERA_SHORTCUTS } from '../volume/volumeCamera';
import { DEFAULT_HIGH_QUALITY_CAPTURE_RAY_STEPS } from '../volume/renderQualityLimits';
import { isPlanarMacDensifyEnabled } from '../simulation/planarDisplayBlit';
import { PLANAR_BASE_RESOLUTION } from '../simulation/planarViewRoi';
import type { FlameViewportHandle } from './FlameViewport';
import type { VolumeFireViewportHandle } from './VolumeFireViewport';
import { VIEWPORT_CAPTURE_DEFAULT_SEED } from './viewportCapture';
import { ViewportCaptureWizard } from './ViewportCaptureWizard';
import { useViewportExportEntry, ViewportExportMenu } from './ViewportExportMenu';
import {
  ViewportNavCapsule,
  type ViewportSceneHistoryControls,
} from './ViewportNavCapsule';
import { ViewportToolbarTools } from './ViewportToolbarTools';
import { useCameraBookmarkHotkeys } from './useCameraBookmarkHotkeys';
import { useRecipeCameraBookmarks } from './useRecipeCameraBookmarks';
import { useViewportCaptureExport } from './useViewportCaptureExport';
import { exportVolumeConfiguration } from './exportVolumeConfiguration';
import {
  planarShortcutRows,
  storePlanarBookmark,
  storeVolumeBookmark,
  type CaptureExportKind,
  type CaptureWizardStep,
} from './viewportToolbarModel';

export interface ViewportToolbarProps {
  audioControl?:ReactNode;
  backend: BackendMode;
  volumeRef: MutableRefObject<VolumeFireViewportHandle | null>;
  planarRef: MutableRefObject<FlameViewportHandle | null>;
  followEnabled: boolean;
  onFollowChange?: (enabled: boolean) => void;
  zoom: number;
  resolution?: number;
  onStatus: (status: RuntimeStatus) => void;
  sceneHistory?: ViewportSceneHistoryControls;
  /** Volume only. Existing portable scene bundle, not an image. */
  onExportPortableScene?: () => void;
}

export function ViewportToolbar({
  audioControl,
  backend,
  volumeRef,
  planarRef,
  followEnabled,
  onFollowChange,
  zoom,
  resolution,
  onStatus,
  sceneHistory,
  onExportPortableScene,
}: ViewportToolbarProps) {
  const isVolume = backend === 'volume3d';
  const [freeFly, setFreeFly] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<CaptureWizardStep>('seed');
  const [captureKind, setCaptureKind] = useState<CaptureExportKind>('still');
  const [seed, setSeed] = useState(VIEWPORT_CAPTURE_DEFAULT_SEED);
  const [raySteps, setRaySteps] = useState(DEFAULT_HIGH_QUALITY_CAPTURE_RAY_STEPS);
  const [busy, setBusy] = useState(false);
  const [bookmarks, setBookmarks] = useRecipeCameraBookmarks();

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

  const commitBookmarks = useCallback((next: CameraBookmarksState) => {
    setBookmarks(next);
    saveCameraBookmarks(next);
  }, [setBookmarks]);

  const hasBookmarkSlot = useCallback((id: CameraBookmarkId) => (
    Boolean(isVolume ? bookmarks.volume[id] : bookmarks.planar[id])
  ), [bookmarks, isVolume]);

  const storeBookmark = useCallback((id: CameraBookmarkId) => {
    if (isVolume) {
      const pose = volumeRef.current?.getCameraPose?.();
      if (!pose) return;
      commitBookmarks(storeVolumeBookmark(bookmarks, id, pose));
      onStatus({ phase: 'ready', message: `Vue ${id.toUpperCase()} mémorisée` });
      return;
    }
    const roi = planarRef.current?.getRoi?.();
    if (!roi) return;
    commitBookmarks(storePlanarBookmark(bookmarks, id, roi));
    onStatus({ phase: 'ready', message: `Vue ${id.toUpperCase()} mémorisée` });
  }, [bookmarks, commitBookmarks, isVolume, onStatus, planarRef, volumeRef]);

  const applyBookmark = useCallback((id: CameraBookmarkId) => {
    if (isVolume) {
      const slot = bookmarks.volume[id];
      if (!slot) return;
      withVolume((api) => {
        api.applyCameraPose?.(slot);
        setFreeFly(slot.freeFly);
      });
      onStatus({ phase: 'ready', message: `Vue ${id.toUpperCase()}` });
      return;
    }
    const slot = bookmarks.planar[id];
    if (!slot) return;
    withPlanar((api) => api.setRoi?.(slot));
    onStatus({ phase: 'ready', message: `Vue ${id.toUpperCase()}` });
  }, [bookmarks, isVolume, onStatus, withPlanar, withVolume]);

  useCameraBookmarkHotkeys({
    hasSlot: hasBookmarkSlot, onApply: applyBookmark, onStore: storeBookmark,
  });

  const exportConfiguration = () => exportVolumeConfiguration({
    api: volumeRef.current, busy, historyBusy: Boolean(sceneHistory?.busy), setBusy, onStatus,
  });

  const toggleFreeFly = () => {
    withVolume((api) => {
      const next = api.toggleCameraFreeFly?.() ?? !freeFly;
      setFreeFly(Boolean(next));
    });
  };

  const closeWizard = () => {
    setWizardOpen(false);
    setCaptureKind('still');
    exportButtonRef.current?.focus();
  };

  const { exportHq, exportFlipbook, cancelExport, canCancelExport } = useViewportCaptureExport({
    volumeRef,
    seed,
    raySteps,
    busy,
    setBusy,
    onStatus,
    onClose: closeWizard,
  });

  const {
    exportMenuOpen, exportButtonRef, openCapture, closeExportMenu, toggleExportMenu,
  } = useViewportExportEntry({
    isVolume, withPlanar, onStatus, setWizardOpen, setWizardStep, setCaptureKind, setSeed, setRaySteps,
  });

  const scale = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const percent = Math.round(scale * 100);
  const mac = resolution && resolution > 0 ? resolution : PLANAR_BASE_RESOLUTION;
  const shortcuts = isVolume
    ? VOLUME_CAMERA_SHORTCUTS
    : planarShortcutRows(isPlanarMacDensifyEnabled());

  return (
    <>
      <div
        className="viewport-camera-overlay"
        role="toolbar"
        aria-label="Outils caméra"
        data-expanded={wizardOpen || exportMenuOpen ? 'true' : 'false'}
      >
        <ViewportToolbarTools
          audioControl={audioControl}
          isVolume={isVolume}
          followEnabled={followEnabled}
          onFollowChange={onFollowChange}
          freeFly={freeFly}
          wizardOpen={wizardOpen}
          mac={mac}
          bookmarks={bookmarks}
          onStoreBookmark={storeBookmark}
          onApplyBookmark={applyBookmark}
          onToggleFreeFly={toggleFreeFly}
          onCapture={() => openCapture('still')}
          exportMenuOpen={exportMenuOpen}
          exportButtonRef={exportButtonRef}
          onExportMenu={toggleExportMenu}
        />
        <ViewportExportMenu
          open={exportMenuOpen && isVolume}
          onExportPortableScene={onExportPortableScene}
          onConfiguration={!busy && !sceneHistory?.busy ? exportConfiguration : undefined}
          onClose={closeExportMenu}
          onStill={() => openCapture('still')}
          onFlipbook={() => openCapture('flipbook')}
        />

        {wizardOpen && isVolume && (
          <ViewportCaptureWizard
            key={captureKind}
            step={wizardStep}
            seed={seed}
            raySteps={raySteps}
            busy={busy}
            initialKind={captureKind}
            onStepChange={setWizardStep}
            onSeedChange={setSeed}
            onRayStepsChange={setRaySteps}
            onClose={closeWizard}
            onCancelExport={canCancelExport ? cancelExport : undefined}
            onExport={(still) => { void exportHq(still); }}
            onExportFlipbook={(options) => { void exportFlipbook(options); }}
          />
        )}
      </div>

      <div className="viewport-nav">
        {showShortcuts && (
          <ul className="viewport-nav-capsule__shortcuts" aria-label="Raccourcis viewport">
            {shortcuts.map((item) => (
              <li key={item.keys}>
                <kbd>{item.keys}</kbd>
                <span>{item.label}</span>
              </li>
            ))}
          </ul>
        )}
        <ViewportNavCapsule
          isVolume={isVolume}
          percent={percent}
          history={sceneHistory}
          onZoomIn={() => withPlanar((api) => api.zoomIn())}
          onZoomOut={() => withPlanar((api) => api.zoomOut())}
          onHome={resetHome}
          showShortcuts={showShortcuts}
          onToggleShortcuts={() => setShowShortcuts((value) => !value)}
        />
      </div>
    </>
  );
}
