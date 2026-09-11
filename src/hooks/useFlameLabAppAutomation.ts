import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import type { VolumeFireViewportHandle } from '../components/VolumeFireViewport';
import {
  createAgentDebugSnapshot,
  type AgentDebugSnapshot,
} from '../diagnostics/agentDebugSnapshot';
import { getRuntimeEvents } from '../diagnostics/runtimeProfiler';
import type { RuntimeMetricsStore } from '../metrics/runtimeMetricsStore';
import type {
  BackendMode,
  FlameControls,
  RuntimeStatus,
  VolumeControls,
  VolumeEmitterSceneInfo,
  VolumeQuality,
} from '../types';
import { FLAME_LAB_VERSION } from '../version';
import type { VolumeOperationBusyState } from './useVolumeOperationController';
import type { VolumeOperationCoordinator } from '../operations/volumeOperationCoordinator';
import type { VolumeDiagnosticsController } from './useVolumeDiagnosticsController';
import {
  useFlameLabTestApi,
  type FlameLabTestApiBridge,
  type FlameLabTestApiLiveState,
} from './useFlameLabTestApi';

export interface FlameLabAppAutomationOptions {
  viewportRef: MutableRefObject<VolumeFireViewportHandle | null>;
  metricsStore: RuntimeMetricsStore;
  backend: BackendMode;
  status: RuntimeStatus;
  volumeQuality: VolumeQuality;
  busy: VolumeOperationBusyState;
  planarControls: FlameControls;
  emitterScene: VolumeEmitterSceneInfo;
  diagnostics: VolumeDiagnosticsController;
  changeVolumeQuality(quality: VolumeQuality): Promise<void>;
  waitForIdleRef: MutableRefObject<((timeoutMs?: number) => Promise<void>) | null>;
  setPlanarControls: Dispatch<SetStateAction<FlameControls>>;
  setVolumeControls: Dispatch<SetStateAction<VolumeControls>>;
  volumeControls: VolumeControls;
  lookComparisonCoordinator: VolumeOperationCoordinator;
}

function toApiBusyState(busy: VolumeOperationBusyState): FlameLabTestApiLiveState['busy'] {
  return {
    sceneBusy: busy.scene,
    baselineBusy: busy.browserBaseline,
    collisionValidationBusy: busy.collisionValidation,
    apertureCalibrationBusy: busy.apertureCalibration,
    geometricApertureBusy: busy.geometricAperture,
    smallCellStudyBusy: busy.smallCellStudy,
    smallCellGpuRhsBusy: busy.smallCellGpuRhs,
    ownershipCsrBusy: busy.ownershipCsr,
    pressureConvergenceBusy: busy.pressureConvergence,
    rigidMotionCampaignBusy: busy.rigidMotionCampaign,
    rigidMotionDiagnosticBusy: busy.rigidMotionDiagnostic,
  };
}

function liveStateFromOptions(options: FlameLabAppAutomationOptions): FlameLabTestApiLiveState {
  const { reports } = options.diagnostics.state;
  const campaignArtifact = reports.rigidMotionCampaignArtifact;
  return {
    backend: options.backend,
    status: options.status,
    quality: options.volumeQuality,
    busy: toApiBusyState(options.busy),
    metrics: options.metricsStore.getVolumeMetrics(),
    planarMetrics: options.metricsStore.getPlanarMetrics(),
    planarControls: options.planarControls,
    emitterScene: options.emitterScene,
    browserBaselineFixture: options.diagnostics.state.browserBaselineFixture,
    browserBaselineArtifact: options.diagnostics.state.browserBaselineArtifact,
    apertureCalibrationArtifact: reports.apertureCalibrationArtifact,
    geometricApertureReport: reports.geometricApertureReport,
    smallCellStudyReport: reports.smallCellStudyReport,
    smallCellGpuRhsReport: reports.smallCellGpuRhsReport,
    ownershipCsrReport: reports.ownershipCsrReport,
    pressureConvergenceReport: reports.pressureConvergenceReport,
    rigidMotionCampaignPreset: options.diagnostics.state.rigidMotionCampaignPreset,
    rigidMotionCampaignArtifact: campaignArtifact,
    rigidMotionCampaignReport: campaignArtifact?.report ?? null,
    rigidMotionDiagnosticReport: reports.rigidMotionDiagnosticReport,
  };
}

/**
 * Keeps the v10 browser API mounted once while publishing committed state and
 * metrics through refs, never through App's render-frequency state.
 */
export function useFlameLabAppAutomation(
  options: FlameLabAppAutomationOptions,
): { createDebugSnapshot(): AgentDebugSnapshot } {
  const [liveRef] = useState<MutableRefObject<FlameLabTestApiLiveState>>(() => ({
    current: liveStateFromOptions(options),
  }));
  const changeQualityRef = useRef<((quality: VolumeQuality) => Promise<void>) | null>(
    options.changeVolumeQuality,
  );
  const volumeControlsRef = useRef(options.volumeControls);
  const lookComparisonCoordinatorRef = useRef(options.lookComparisonCoordinator);
  volumeControlsRef.current = options.volumeControls;
  lookComparisonCoordinatorRef.current = options.lookComparisonCoordinator;

  useEffect(() => {
    changeQualityRef.current = options.changeVolumeQuality;
  }, [options.changeVolumeQuality]);

  const createDebugSnapshot = useCallback((): AgentDebugSnapshot => {
    const live = liveRef.current;
    const snapshot = createAgentDebugSnapshot({
      applicationVersion: FLAME_LAB_VERSION,
      apiVersion: 10,
      backend: live.backend,
      quality: live.quality,
      status: live.status,
      busy: live.busy,
      metrics: live.metrics,
      emitterScene: live.emitterScene,
      rigidMotionCampaignReport: live.rigidMotionCampaignReport,
      rigidMotionDiagnosticReport: live.rigidMotionDiagnosticReport,
      smallCellStudyReport: (live.smallCellStudyReport
        ?? window.__FLAME_LAB_SMALL_CELL_STUDY_RESULT__
        ?? null) as Record<string, unknown> | null,
      smallCellGpuRhsReport: (live.smallCellGpuRhsReport
        ?? window.__FLAME_LAB_SMALL_CELL_GPU_RHS_RESULT__
        ?? null) as Record<string, unknown> | null,
      pressureConvergenceReport: (live.pressureConvergenceReport
        ?? window.__FLAME_LAB_PRESSURE_CONVERGENCE_RESULT__
        ?? null) as Record<string, unknown> | null,
      recentRuntimeEvents: getRuntimeEvents({ limit: 40 }),
    });
    window.__FLAME_LAB_AGENT_DEBUG__ = snapshot;
    return snapshot;
  }, [liveRef]);

  useEffect(() => options.metricsStore.subscribe(() => {
    liveRef.current = {
      ...liveRef.current,
      metrics: options.metricsStore.getVolumeMetrics(),
      planarMetrics: options.metricsStore.getPlanarMetrics(),
    };
  }), [liveRef, options.metricsStore]);

  useEffect(() => {
    const next = liveStateFromOptions(options);
    liveRef.current = {
      ...next,
      rigidMotionCampaignReport: next.rigidMotionCampaignReport
        ?? window.__FLAME_LAB_RIGID_MOTION_CAMPAIGN_RESULT__
        ?? null,
      rigidMotionDiagnosticReport: next.rigidMotionDiagnosticReport
        ?? window.__FLAME_LAB_RIGID_MOTION_RESULT__
        ?? null,
    };
  }, [liveRef, options]);

  const bridge = useMemo<FlameLabTestApiBridge>(() => ({
    liveRef,
    viewportRef: options.viewportRef,
    diagnosticRunnersRef: options.diagnostics.runnersRef,
    changeQualityRef,
    waitForVolumeIdleRef: options.waitForIdleRef,
    setPlanarControls: options.setPlanarControls,
    setVolumeControls: options.setVolumeControls,
    setRigidMotionCampaignPreset: options.diagnostics.actions.setRigidMotionCampaignPreset,
    volumeControlsRef,
    lookComparisonCoordinatorRef,
    createDebugSnapshot,
  }), [
    createDebugSnapshot,
    liveRef,
    options.diagnostics.actions.setRigidMotionCampaignPreset,
    options.diagnostics.runnersRef,
    options.setPlanarControls,
    options.setVolumeControls,
    options.viewportRef,
    options.waitForIdleRef,
  ]);
  useFlameLabTestApi(bridge);

  return { createDebugSnapshot };
}
