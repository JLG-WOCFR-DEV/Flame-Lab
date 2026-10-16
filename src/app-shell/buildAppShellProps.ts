import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { FlameViewportHandle } from '../components/FlameViewport';
import type { PlanarLabMode } from '../components/LiquidLab';
import type { VolumeFireViewportHandle } from '../components/VolumeFireViewport';
import type { AgentDebugSnapshot } from '../diagnostics/agentDebugSnapshot';
import type { VolumeDiagnosticsController } from '../hooks/useVolumeDiagnosticsController';
import type { VolumeOperationBusyState } from '../hooks/useVolumeOperationController';
import type { PerformanceScenarioIdentity } from '../hooks/usePerformanceScenario';
import type { VolumeSceneWorkspace } from '../hooks/useVolumeSceneWorkspace';
import type { VolumeWelcomeController } from '../hooks/useVolumeWelcome';
import type { RuntimeMetricsStore } from '../metrics/runtimeMetricsStore';
import type { VolumeOperationToken } from '../operations/volumeOperationCoordinator';
import type {
  BackendMode,
  FlameControls,
  RuntimeStatus,
  VolumeControls,
  VolumeFieldMigrationMode,
  VolumeQuality,
} from '../types';
import type { ViewportAppearance } from '../viewport/viewportAppearance';
import { applySixtyHzLookPreset } from '../workbench/budgetTriad';
import {
  PLANAR_PERFORMANCE_KEYS,
  PLANAR_PERFORMANCE_VALUES,
} from '../components/planarControlPresets';
import type { LookImageComparisonController } from '../hooks/useLookImageComparison';
import type { AppShellProps } from './AppShell';
import { currentWorkshop, type WorkshopId } from './workshopTransition';

export interface BuildAppShellPropsInput {
  backend: BackendMode;
  isVolume: boolean;
  busyAny: boolean;
  status: RuntimeStatus;
  metricsStore: RuntimeMetricsStore;
  planarControls: FlameControls;
  planarResetToken: number;
  planarLabMode: PlanarLabMode;
  liquidResetToken: number;
  setLiquidResetToken: Dispatch<SetStateAction<number>>;
  volumeControls: VolumeControls;
  volumeQuality: VolumeQuality;
  volumeCaptureToken: number;
  volumeViewportRef: MutableRefObject<VolumeFireViewportHandle | null>;
  planarViewportRef: MutableRefObject<FlameViewportHandle | null>;
  volumeWorkspace: VolumeSceneWorkspace;
  volumeDiagnostics: VolumeDiagnosticsController;
  volumeFieldMigrationMode: VolumeFieldMigrationMode;
  operationView: {
    active: VolumeOperationToken | null;
    busy: VolumeOperationBusyState;
  };
  performanceScenario: PerformanceScenarioIdentity;
  viewportAppearance: ViewportAppearance;
  workbench: {
    expertMode: boolean;
    audienceMode: AppShellProps['appBar']['audienceMode'];
    profilerDrawerOpen: boolean;
    commandPaletteOpen: boolean;
    helpOpen: boolean;
    commandPaletteCommands: AppShellProps['commandPalette']['commands'];
    paused: boolean;
    setCommandPaletteOpen: (open: boolean) => void;
    openHelp: () => void;
    closeHelp: () => void;
    replayOnboarding: () => void;
    toggleAudienceMode: () => void;
    toggleProfilerDrawer: () => void;
    setProfilerDrawerOpen: (open: boolean) => void;
    togglePause: () => void;
    onboardingDismissed: boolean;
    dismissOnboarding: () => void;
    density: AppShellProps['appBar']['density'];
    debugLegendVisible: boolean;
    presentationActive: boolean;
    viewportVolumeControls: VolumeControls;
    toggleDensity: () => void;
    setDebugLegendVisible: (visible: boolean) => void;
    togglePresentation: () => void;
    exitPresentation: () => void;
    selectWorkshop: (workshop: WorkshopId) => boolean;
  };
  lookImageComparison: LookImageComparisonController;
  welcome: VolumeWelcomeController;
  createDebugSnapshot: () => AgentDebugSnapshot;
  setStatus: Dispatch<SetStateAction<RuntimeStatus>>;
  setViewportAppearance: Dispatch<SetStateAction<ViewportAppearance>>;
  setPlanarControls: Dispatch<SetStateAction<FlameControls>>;
  setPlanarResetToken: Dispatch<SetStateAction<number>>;
  setVolumeFieldMigrationMode: Dispatch<SetStateAction<VolumeFieldMigrationMode>>;
  setVolumeCaptureToken: Dispatch<SetStateAction<number>>;
  updatePlanarControl: <Key extends keyof FlameControls>(key: Key, value: FlameControls[Key]) => void;
  updateVolumeControl: <Key extends keyof VolumeControls>(key: Key, value: VolumeControls[Key]) => void;
  onPreferLowQuality?: () => void;
  autoQualityFallback?: boolean;
  allowFallbackLowQuality?: boolean;
}

/** Pure props assembly for AppShell — keeps App.tsx under the architecture line budget. */
export function buildAppShellProps(input: BuildAppShellPropsInput): AppShellProps {
  const {
    backend,
    isVolume,
    busyAny,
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
    lookImageComparison,
    welcome,
    createDebugSnapshot,
    setStatus,
    setViewportAppearance,
    setPlanarControls,
    setPlanarResetToken,
    setVolumeFieldMigrationMode,
    setVolumeCaptureToken,
    updatePlanarControl,
    updateVolumeControl,
    onPreferLowQuality,
    autoQualityFallback,
    allowFallbackLowQuality,
  } = input;

  return {
    appBar: {
      workshop: currentWorkshop(backend, planarLabMode),
      isVolume,
      quality: volumeQuality,
      realism: volumeWorkspace.state.realism,
      paused: workbench.paused,
      emissionEnabled: volumeControls.emissionEnabled,
      simulationSpeed: isVolume
        ? volumeControls.simulationSpeed
        : planarControls.simulationSpeed,
      metricsStore,
      busy: busyAny,
      audienceMode: workbench.audienceMode,
      density: workbench.density,
      profilerDrawerOpen: !isVolume && planarLabMode === 'liquid' ? false : workbench.profilerDrawerOpen,
      profilerAvailable: isVolume || planarLabMode === 'flame',
      helpOpen: workbench.helpOpen,
      presentationActive: workbench.presentationActive,
      onToggleDensity: workbench.toggleDensity,
      onOpenCommandPalette: () => {
        workbench.dismissOnboarding();
        workbench.setCommandPaletteOpen(true);
      },
      onOpenHelp: workbench.openHelp,
      onToggleAudienceMode: workbench.toggleAudienceMode,
      onToggleProfilerDrawer: () => {
        if (!workbench.profilerDrawerOpen) workbench.dismissOnboarding();
        workbench.toggleProfilerDrawer();
      },
      onTogglePresentation: workbench.togglePresentation,
      onTogglePause: workbench.togglePause,
      onToggleEmission: isVolume
        ? () => updateVolumeControl('emissionEnabled', !volumeControls.emissionEnabled)
        : undefined,
      onSimulationSpeedChange: (speed) => {
        if (isVolume) updateVolumeControl('simulationSpeed', speed);
        else updatePlanarControl('simulationSpeed', speed);
      },
      onResetSimulation: () => {
        if (isVolume) {
          volumeWorkspace.actions.resetRuntime();
        } else if (planarLabMode === 'liquid') {
          setLiquidResetToken((token) => token + 1);
        } else {
          setPlanarResetToken((token) => token + 1);
        }
      },
      onApplySixtyHzLook: !isVolume && planarLabMode === 'liquid'
        ? undefined
        : isVolume
        ? () => {
            const patch = applySixtyHzLookPreset();
            for (const [key, value] of Object.entries(patch)) {
              updateVolumeControl(
                key as keyof VolumeControls,
                value as VolumeControls[keyof VolumeControls],
              );
            }
            void volumeWorkspace.actions.changeQuality('safe');
          }
        : () => {
            for (const key of PLANAR_PERFORMANCE_KEYS) {
              updatePlanarControl(key, PLANAR_PERFORMANCE_VALUES[key]);
            }
          },
      onQualityChange: isVolume
        ? (quality) => { void volumeWorkspace.actions.changeQuality(quality); }
        : undefined,
      onRealismChange: isVolume
        ? (realism) => volumeWorkspace.actions.changeRealism(realism)
        : undefined,
      onSelectWorkshop: workbench.selectWorkshop,
    },
    commandPalette: {
      open: workbench.commandPaletteOpen,
      commands: workbench.commandPaletteCommands,
      onClose: () => workbench.setCommandPaletteOpen(false),
    },
    help: {
      open: workbench.helpOpen,
      onClose: workbench.closeHelp,
      onReplayOnboarding: workbench.replayOnboarding,
      onReplayWelcome: isVolume ? welcome.replay : undefined,
    },
    lookImageComparison,
    profilerDrawer: {
      open: workbench.profilerDrawerOpen && (isVolume || planarLabMode === 'flame'),
      onClose: () => workbench.setProfilerDrawerOpen(false),
      audienceMode: workbench.audienceMode,
      backend,
      quality: volumeQuality,
      metricsStore,
      phase: status.phase,
      scenarioKey: performanceScenario.key,
      scenarioLabel: performanceScenario.label,
      createDebugSnapshot,
      captureGpuPassProfile: async (options) => {
        if (isVolume) {
          const viewport = volumeViewportRef.current;
          if (!viewport) throw new Error('Volume3D n’est pas encore prêt pour le profilage GPU.');
          return await viewport.captureGpuPassProfile(options);
        }
        const viewport = planarViewportRef.current;
        if (!viewport) throw new Error('Planar2D n’est pas encore prêt pour le profilage GPU.');
        return await viewport.captureGpuPassProfile(options);
      },
    },
    statusStrip: {
      backend,
      metricsStore,
      simulationQuality: volumeControls.simulationQuality ?? 1,
      phase: status.phase,
      emissionEnabled: volumeControls.emissionEnabled,
      faceApertureRequested: volumeControls.collisionFaceApertureMode,
      realism: volumeWorkspace.state.realism,
      volumeQuality,
      gpuCostControls: {
        raySteps: volumeControls.raySteps,
        renderScale: volumeControls.renderScale,
        pressureIterations: volumeControls.pressureIterations,
        simulationQuality: volumeControls.simulationQuality,
        temporalDenoise: volumeControls.temporalDenoise,
        denoise: volumeControls.denoise,
        bloom: volumeControls.bloom,
      },
    },
    onboarding: {
      open: !workbench.onboardingDismissed && !welcome.pending && !welcome.active,
      onDismiss: workbench.dismissOnboarding,
    },
    viewport: {
      backend,
      status,
      metricsStore,
      planarControls,
      planarResetToken,
      planarLabMode,
      liquidResetToken,
      liquidPaused: planarControls.paused,
      liquidSimulationSpeed: planarControls.simulationSpeed,
      onLiquidPausedChange: (paused) => updatePlanarControl('paused', paused),
      volumeControls: workbench.viewportVolumeControls,
      volumeQuality,
      volumeCaptureToken,
      volumeViewportRef,
      planarViewportRef,
      workspace: volumeWorkspace,
      operation: operationView,
      performanceScenario,
      appearance: viewportAppearance,
      profilerDrawerOpen: planarLabMode === 'liquid' && !isVolume ? false : workbench.profilerDrawerOpen,
      audienceMode: workbench.audienceMode,
      debugLegendVisible: workbench.debugLegendVisible,
      presentationActive: workbench.presentationActive,
      onDebugLegendVisibleChange: workbench.setDebugLegendVisible,
      onExitPresentation: workbench.exitPresentation,
      onCameraFollowChange: (enabled) => updateVolumeControl('cameraFollowEmitter', enabled),
      createDebugSnapshot,
      setStatus,
      onPreferLowQuality,
      welcome,
      autoQualityFallback,
      allowFallbackLowQuality,
    },
    controls: {
      expertMode: workbench.expertMode,
      isVolume,
      planarLabMode,
      appearance: viewportAppearance,
      onAppearanceChange: setViewportAppearance,
      audienceMode: workbench.audienceMode,
      presentationActive: workbench.presentationActive,
      operation: operationView,
      planar: {
        controls: planarControls,
        metricsStore,
        setControls: setPlanarControls,
        setResetToken: setPlanarResetToken,
        updateControl: updatePlanarControl,
        switchBackend: () => volumeWorkspace.actions.changeBackend('volume3d'),
      },
      volume: {
        controls: volumeControls,
        quality: volumeQuality,
        metricsStore,
        fieldMigrationMode: volumeFieldMigrationMode,
        setFieldMigrationMode: setVolumeFieldMigrationMode,
        setCaptureToken: setVolumeCaptureToken,
        updateControl: updateVolumeControl,
        workspace: volumeWorkspace,
        diagnostics: volumeDiagnostics,
        lookImageComparison,
      },
    },
  };
}
