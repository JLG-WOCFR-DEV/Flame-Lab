import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { FlameViewportHandle } from '../components/FlameViewport';
import type { VolumeFireViewportHandle } from '../components/VolumeFireViewport';
import type { AgentDebugSnapshot } from '../diagnostics/agentDebugSnapshot';
import type { VolumeDiagnosticsController } from '../hooks/useVolumeDiagnosticsController';
import type { VolumeOperationBusyState } from '../hooks/useVolumeOperationController';
import type { PerformanceScenarioIdentity } from '../hooks/usePerformanceScenario';
import type { VolumeSceneWorkspace } from '../hooks/useVolumeSceneWorkspace';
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

export interface BuildAppShellPropsInput {
  backend: BackendMode;
  isVolume: boolean;
  busyAny: boolean;
  status: RuntimeStatus;
  metricsStore: RuntimeMetricsStore;
  planarControls: FlameControls;
  planarResetToken: number;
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
    audienceMode: AppShellProps['appBar']['audienceMode'];
    profilerDrawerOpen: boolean;
    commandPaletteOpen: boolean;
    helpOpen: boolean;
    commandPaletteCommands: AppShellProps['commandPalette']['commands'];
    paused: boolean;
    setCommandPaletteOpen: (open: boolean) => void;
    openHelp: () => void;
    closeHelp: () => void;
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
  };
  lookImageComparison: LookImageComparisonController;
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
    allowFallbackLowQuality,
  } = input;

  return {
    appBar: {
      backend,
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
      profilerDrawerOpen: workbench.profilerDrawerOpen,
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
        } else {
          setPlanarResetToken((token) => token + 1);
        }
      },
      onApplySixtyHzLook: isVolume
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
      onBackendChange: (next) => { void volumeWorkspace.actions.changeBackend(next); },
    },
    commandPalette: {
      open: workbench.commandPaletteOpen,
      commands: workbench.commandPaletteCommands,
      onClose: () => workbench.setCommandPaletteOpen(false),
    },
    help: {
      open: workbench.helpOpen,
      onClose: workbench.closeHelp,
    },
    lookImageComparison,
    profilerDrawer: {
      open: workbench.profilerDrawerOpen,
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
      open: !workbench.onboardingDismissed,
      onDismiss: workbench.dismissOnboarding,
    },
    viewport: {
      backend,
      status,
      metricsStore,
      planarControls,
      planarResetToken,
      volumeControls: workbench.viewportVolumeControls,
      volumeQuality,
      volumeCaptureToken,
      volumeViewportRef,
      planarViewportRef,
      workspace: volumeWorkspace,
      operation: operationView,
      performanceScenario,
      appearance: viewportAppearance,
      profilerDrawerOpen: workbench.profilerDrawerOpen,
      audienceMode: workbench.audienceMode,
      debugLegendVisible: workbench.debugLegendVisible,
      presentationActive: workbench.presentationActive,
      onDebugLegendVisibleChange: workbench.setDebugLegendVisible,
      onExitPresentation: workbench.exitPresentation,
      onCameraFollowChange: (enabled) => updateVolumeControl('cameraFollowEmitter', enabled),
      createDebugSnapshot,
      setStatus,
      onPreferLowQuality,
      allowFallbackLowQuality,
    },
    controls: {
      isVolume,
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
