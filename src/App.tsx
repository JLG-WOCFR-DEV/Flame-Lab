import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppShell } from './app-shell/AppShell';
import {
  EMPTY_PLANAR_METRICS,
  EMPTY_VOLUME_METRICS,
} from './app-shell/appRuntimeDefaults';
import { buildAppShellProps } from './app-shell/buildAppShellProps';
import { useAnnouncedRuntimeStatus } from './app-shell/workshopTransition';
import {
  loadPlanarControls,
  savePlanarControls,
} from './components/planarControlPersistence';
import { DEFAULT_VOLUME_CONTROLS } from './components/volumeControlConfig';
import type { FlameViewportHandle } from './components/FlameViewport';
import type { PlanarLabMode } from './components/LiquidLab';
import type { VolumeFireViewportHandle } from './components/VolumeFireViewport';
import { parseVolumeBrowserBaselineQuery } from './diagnostics/browserBaseline';
import { recordRuntimeEvent } from './diagnostics/runtimeProfiler';
import {
  DEFAULT_VOLUME_REALISM,
  type VolumeRealismModelId,
} from './interactions/realism';
import { useDiagnosticAutorun } from './hooks/useDiagnosticAutorun';
import { useFlameLabAppAutomation } from './hooks/useFlameLabAppAutomation';
import { usePerformanceScenario } from './hooks/usePerformanceScenario';
import { useVolumeDiagnosticsController } from './hooks/useVolumeDiagnosticsController';
import { useVolumeOperationController } from './hooks/useVolumeOperationController';
import { useVolumeSceneWorkspace } from './hooks/useVolumeSceneWorkspace';
import { useVolumeWelcome } from './hooks/useVolumeWelcome';
import { useLookImageComparison } from './hooks/useLookImageComparison';
import { useWorkbenchChrome } from './hooks/useWorkbenchChrome';
import { controlsForVolumeQuality } from './hooks/volumeSceneWorkspaceModel';
import {
  createRuntimeMetricsStore,
  type RuntimeMetricsStore,
} from './metrics/runtimeMetricsStore';
import {
  isVolumeQuality,
  type BackendMode,
  type FlameControls,
  type VolumeControls,
  type VolumeFieldMigrationMode,
  type VolumeQuality,
} from './types';
import { VOLUME_INTERACTIVE_QUALITY } from './volume/quality';
import { parseRigidMotionCampaignQuery } from './volume/rigidMotionValidationCampaign';
import {
  loadLastVolumeQuality,
  saveLastVolumeQuality,
} from './workbench/volumeQualityPreference';
import {
  loadViewportAppearance,
  saveViewportAppearance,
  type ViewportAppearance,
} from './viewport/viewportAppearance';

const BROWSER_BASELINE_AUTORUN = typeof window !== 'undefined'
  ? parseVolumeBrowserBaselineQuery(window.location.search)
  : null;

const RIGID_MOTION_CAMPAIGN_AUTORUN = typeof window !== 'undefined'
  ? parseRigidMotionCampaignQuery(window.location.search)
  : null;

function initialVolumeQualityFromQuery(): VolumeQuality | null {
  if (typeof window === 'undefined') return null;
  const quality = new URLSearchParams(window.location.search).get('quality');
  return isVolumeQuality(quality) ? quality : null;
}

const QUERY_VOLUME_QUALITY = initialVolumeQualityFromQuery();
const QUALITY_PINNED_BY_QUERY = Boolean(
  BROWSER_BASELINE_AUTORUN?.quality
  || RIGID_MOTION_CAMPAIGN_AUTORUN?.quality
  || QUERY_VOLUME_QUALITY,
);

const INITIAL_VOLUME_QUALITY: VolumeQuality = BROWSER_BASELINE_AUTORUN?.quality
  ?? RIGID_MOTION_CAMPAIGN_AUTORUN?.quality
  ?? QUERY_VOLUME_QUALITY
  ?? loadLastVolumeQuality()
  ?? VOLUME_INTERACTIVE_QUALITY;

const STRUCTURAL_VOLUME_CONTROL_KEYS = new Set<keyof VolumeControls>([
  'qualityPolicy',
  'adaptiveSimulationQuality',
  'simulationQuality',
  'pressureIterations',
  'raySteps',
  'renderScale',
  'denoise',
  'bloom',
  'surfaceSampleCount',
  'collisionsEnabled',
  'collisionSourceMode',
  'collisionFillMode',
  'collisionClosingIterations',
  'collisionMinimumComponentVoxels',
  'collisionFaceApertureMode',
  'collisionSmallCellStabilization',
  'collisionMotionMode',
  'domainWidth',
  'miniatureDomain',
  'domainHeight',
  'domainDepth',
]);

export function App() {
  const volumeViewportRef = useRef<VolumeFireViewportHandle | null>(null);
  const planarViewportRef = useRef<FlameViewportHandle | null>(null);
  const operations = useVolumeOperationController();
  const [backend, setBackend] = useState<BackendMode>('volume3d');
  const [planarControls, setPlanarControls] = useState<FlameControls>(loadPlanarControls);
  const [planarLabMode, setPlanarLabMode] = useState<PlanarLabMode>('flame');
  const [liquidResetToken, setLiquidResetToken] = useState(0);
  const [volumeControls, setVolumeControls] = useState<VolumeControls>(() => (
    controlsForVolumeQuality(DEFAULT_VOLUME_CONTROLS, INITIAL_VOLUME_QUALITY)
  ));
  const [volumeQuality, setVolumeQuality] = useState<VolumeQuality>(INITIAL_VOLUME_QUALITY);
  const [autoQualityFallback, setAutoQualityFallback] = useState(false);
  const [allowQualityFallback, setAllowQualityFallback] = useState(true);
  const preferLowQuality = useCallback(() => {
    setAutoQualityFallback(true);
    setVolumeQuality('low');
    setVolumeControls((controls) => controlsForVolumeQuality(controls, 'low'));
  }, []);
  const rememberVolumeQuality = useCallback((quality: VolumeQuality) => {
    setAutoQualityFallback(false);
    setAllowQualityFallback(false);
    if (QUALITY_PINNED_BY_QUERY) return;
    saveLastVolumeQuality(quality);
  }, []);
  const [volumeRequestedRealism, setVolumeRequestedRealism] = useState<VolumeRealismModelId>(
    DEFAULT_VOLUME_REALISM,
  );
  const [volumeFieldMigrationMode, setVolumeFieldMigrationMode] = useState<VolumeFieldMigrationMode>('reset');
  const [planarResetToken, setPlanarResetToken] = useState(0);
  const [volumeCaptureToken, setVolumeCaptureToken] = useState(0);
  const [viewportAppearance, setViewportAppearance] = useState<ViewportAppearance>(loadViewportAppearance);
  const { status, setStatus, holdWorkshopNotice } = useAnnouncedRuntimeStatus();

  useEffect(() => {
    const deviceIssue = /GPUDevice perdu|Erreur WebGPU|out of memory|OOM/i.test(status.message);
    const diagnostic = /collision|voxel|aperture|pression|RHS|diagnostic|validation|campagne/i.test(
      status.message,
    );
    recordRuntimeEvent({
      kind: deviceIssue ? 'device' : diagnostic ? 'diagnostic' : 'status',
      scope: backend,
      message: status.message,
      detail: { phase: status.phase },
    });
  }, [backend, status]);

  useEffect(() => {
    const timer = window.setTimeout(() => savePlanarControls(planarControls), 250);
    return () => window.clearTimeout(timer);
  }, [planarControls]);

  useEffect(() => {
    const timer = window.setTimeout(() => saveViewportAppearance(viewportAppearance), 150);
    return () => window.clearTimeout(timer);
  }, [viewportAppearance]);

  const metricsStoreRef = useRef<RuntimeMetricsStore | null>(null);
  if (metricsStoreRef.current === null) {
    metricsStoreRef.current = createRuntimeMetricsStore({
      planar: EMPTY_PLANAR_METRICS,
      volume: EMPTY_VOLUME_METRICS,
    });
  }
  const metricsStore = metricsStoreRef.current;
  const resetVolumeMetrics = useCallback((): void => {
    metricsStore.publishVolume(EMPTY_VOLUME_METRICS);
  }, [metricsStore]);

  const workspaceOperationAccess = useMemo(() => ({
    coordinator: operations.coordinator,
    require: operations.require,
    finish: operations.finish,
  }), [operations.coordinator, operations.finish, operations.require]);

  const volumeWorkspace = useVolumeSceneWorkspace({
    viewportRef: volumeViewportRef,
    operations: workspaceOperationAccess,
    backend,
    setBackend,
    controls: volumeControls,
    setControls: setVolumeControls,
    quality: volumeQuality,
    setQuality: setVolumeQuality,
    onQualityPreferenceChange: rememberVolumeQuality,
    requestedRealism: volumeRequestedRealism,
    setRequestedRealism: setVolumeRequestedRealism,
    fieldMigrationMode: volumeFieldMigrationMode,
    setFieldMigrationMode: setVolumeFieldMigrationMode,
    setStatus,
    resetVolumeMetrics,
  });

  const volumeDiagnostics = useVolumeDiagnosticsController({
    viewportRef: volumeViewportRef,
    operations: {
      tryBegin: operations.tryBegin,
      require: operations.require,
      finish: operations.finish,
    },
    sceneOperations: volumeWorkspace.sceneOperations,
    waitForVolumeIdle: operations.waitForIdle,
    setStatus,
    initialBrowserBaselineFixture: BROWSER_BASELINE_AUTORUN?.options.fixture ?? 'closed-cube',
    initialRigidMotionCampaignPreset: RIGID_MOTION_CAMPAIGN_AUTORUN?.options.preset ?? 'combined',
    initialRigidMotionCampaignRuntimeProfile:
      RIGID_MOTION_CAMPAIGN_AUTORUN?.options.runtimeProfile ?? 'lite',
  });

  const resetDiagnosticReports = volumeDiagnostics.actions.resetReports;
  useEffect(() => {
    resetDiagnosticReports();
  }, [backend, resetDiagnosticReports, volumeQuality, volumeWorkspace.state.runtimeGeneration]);

  const updatePlanarControl = useCallback(<Key extends keyof FlameControls,>(
    key: Key,
    value: FlameControls[Key],
  ): void => {
    setPlanarControls((current) => ({ ...current, [key]: value }));
  }, []);

  const updateVolumeControl = useCallback(<Key extends keyof VolumeControls,>(
    key: Key,
    value: VolumeControls[Key],
  ): void => {
    volumeWorkspace.history.record(key === 'flowForces' ? 'Modifier les forces' : `Modifier ${String(key)}`, `control:${String(key)}`, 500);
    if (STRUCTURAL_VOLUME_CONTROL_KEYS.has(key) && volumeControls[key] !== value) {
      recordRuntimeEvent({
        kind: 'control',
        scope: 'volume3d',
        message: `Contrôle structurel · ${String(key)}`,
        detail: {
          key: String(key),
          value: typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
            ? value
            : null,
        },
      });
    }
    setVolumeControls((current) => {
      if (key === 'collisionFaceApertureMode') {
        const mode = value as VolumeControls['collisionFaceApertureMode'];
        return {
          ...current,
          collisionFaceApertureMode: mode,
          collisionFaceApertureSupersample:
            mode === 'geometric-supersampled' ? 2 : mode === 'geometric-contour' ? 8 : 1,
        };
      }
      return { ...current, [key]: value };
    });
  }, [volumeControls, volumeWorkspace.history]);

  useDiagnosticAutorun({
    browser: BROWSER_BASELINE_AUTORUN,
    rigidMotion: RIGID_MOTION_CAMPAIGN_AUTORUN,
    backend,
    status,
    operationBusy: operations.busy.any,
    runtimeGeneration: volumeWorkspace.state.runtimeGeneration,
    viewportRef: volumeViewportRef,
    diagnostics: volumeDiagnostics,
    setStatus,
  });

  const { createDebugSnapshot } = useFlameLabAppAutomation({
    viewportRef: volumeViewportRef,
    metricsStore,
    backend,
    status,
    volumeQuality,
    busy: operations.busy,
    planarControls,
    emitterScene: volumeWorkspace.state.emitterScene,
    diagnostics: volumeDiagnostics,
    changeVolumeQuality: volumeWorkspace.actions.changeQuality,
    waitForIdleRef: operations.waitForIdleRef,
    setPlanarControls,
    setVolumeControls,
    volumeControls,
    lookComparisonCoordinator: operations.coordinator,
  });

  const performanceScenario = usePerformanceScenario(
    backend, planarControls, volumeControls, volumeWorkspace.state.emitterScene,
  );
  const isVolume = backend === 'volume3d';
  const lookImageComparison = useLookImageComparison({
    isVolume, status, volumeControls, volumeQuality, metricsStore, operations,
    viewportRef: volumeViewportRef,
  });
  const workbench = useWorkbenchChrome({
    backend, isVolume, busyAny: operations.busy.any, planarControls, volumeControls,
    volumeWorkspace, updatePlanarControl, updateVolumeControl, setVolumeCaptureToken,
    setPlanarResetToken, setLiquidResetToken, onCompareLookImages: lookImageComparison.run, onCompareTakes: lookImageComparison.takes.show,
    planarLabMode, setPlanarLabMode, volumeFieldMigrationMode, setStatus, holdWorkshopNotice,
  });
  const welcome = useVolumeWelcome({
    isVolume, status, busy: operations.busy.any, workspace: volumeWorkspace,
    presentationActive: workbench.presentationActive,
    enterPresentation: workbench.enterPresentation, exitPresentation: workbench.exitPresentation,
    dismissOnboarding: workbench.dismissOnboarding, closeHelp: workbench.closeHelp,
  });
  const operationView = { active: operations.activeOperation, busy: operations.busy };

  return (
    <AppShell
      {...buildAppShellProps({
        backend,
        isVolume,
        busyAny: operations.busy.any,
        status,
        metricsStore,
        planarControls,
        planarResetToken,
        planarLabMode,
        liquidResetToken,
        setLiquidResetToken,
        volumeControls,
        volumeQuality,
        volumeCaptureToken,
        volumeViewportRef,
        planarViewportRef,
        volumeWorkspace,
        volumeDiagnostics,
        volumeFieldMigrationMode,
        operationView,
        performanceScenario,
        viewportAppearance,
        workbench,
        welcome,
        lookImageComparison,
        createDebugSnapshot,
        setStatus,
        setViewportAppearance,
        setPlanarControls,
        setPlanarResetToken,
        setVolumeFieldMigrationMode,
        setVolumeCaptureToken,
        updatePlanarControl,
        updateVolumeControl,
        onPreferLowQuality: preferLowQuality,
        autoQualityFallback,
        allowFallbackLowQuality: !QUALITY_PINNED_BY_QUERY && allowQualityFallback,
      })}
    />
  );
}
