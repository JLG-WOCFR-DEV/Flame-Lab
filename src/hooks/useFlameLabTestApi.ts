import {
  useEffect,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import { sanitizePlanarControls } from '../components/planarControlPersistence';
import { sanitizeVolumeControls } from '../scene/sceneDocument';
import { createPerformanceSnapshot } from '../components/performanceSnapshot';
import type { VolumeFireViewportHandle } from '../components/VolumeFireViewport';
import {
  sanitizeVolumeBrowserBaselineOptions,
} from '../diagnostics/browserBaseline';
import type { AgentDebugSnapshot } from '../diagnostics/agentDebugSnapshot';
import {
  createEnvironmentSnapshot,
  type FlameLabEnvironmentSnapshot,
} from '../diagnostics/environmentSnapshot';
import { analyzePerformance } from '../diagnostics/performanceAdvisor';
import { snapshotFrameIntervalSession } from '../diagnostics/frameIntervalSession';
import type { VolumeDiagnosticsRunners } from './useVolumeDiagnosticsController';
import {
  isVolumeQuality,
  type BackendMode,
  type FlameControls,
  type RuntimeStatus,
  type SimulationMetrics,
  type VolumeApertureCalibrationArtifact,
  type VolumeApertureCalibrationOptions,
  type VolumeBrowserBaselineArtifact,
  type VolumeBrowserBaselineFixture,
  type VolumeBrowserBaselineOptions,
  type VolumeControls,
  type VolumeEmitterSceneInfo,
  type VolumeMetrics,
  type VolumeQuality,
} from '../types';
import type { GeometricApertureReferenceReport } from '../volume/geometricFaceFractions';
import type { VolumeSmallCellStudyReport } from '../volume/smallCellStateRedistribution';
import type { VolumeSmallCellGpuRhsDiagnosticReport } from '../volume/smallCellGpuRhsDiagnostics';
import type { SmallCellOwnershipCsrDiagnosticReport } from '../volume/smallCellOwnershipRhsDiagnostics';
import type { VolumePressureConvergenceDiagnosticReport } from '../volume/pressureConvergenceDiagnostics';
import type { VolumeRigidMotionBoundaryDiagnosticReport } from '../volume/rigidMotionBoundaryDiagnostics';
import type { DeterministicBakeOptions } from '../volume/deterministicBake';
import type { HighQualityCaptureOptions } from '../volume/highQualityCapture';
import type { VolumeOperationCoordinator } from '../operations/volumeOperationCoordinator';
import { compareLookSnapshots, createLookFingerprint, createLookSnapshot } from '../diagnostics/lookSnapshot';
import { comparePngBlobs } from '../diagnostics/lookImagePixelCompare';
import { waitForLookCollision } from '../diagnostics/waitForLookCollision';
import {
  createParameterVariationManifest,
  type ParameterVariationManifestInput,
} from '../volume/variationLab';
import {
  createRigidMotionTrajectoryOptions,
  type RigidMotionTrajectoryPreset,
} from '../volume/rigidMotionTrajectory';
import {
  createRigidMotionCampaignMatrixReport,
  RIGID_MOTION_CAMPAIGN_SMOKE_PRESETS,
  type RigidMotionCampaignArtifact,
  type RigidMotionCampaignMatrixItem,
  type RigidMotionCampaignOptions,
} from '../volume/rigidMotionValidationCampaign';
import { FLAME_LAB_VERSION } from '../version';
import { downloadBlob } from '../utils/downloadBlob';

export interface FlameLabTestApiBusyState {
  sceneBusy: boolean;
  baselineBusy: boolean;
  collisionValidationBusy: boolean;
  apertureCalibrationBusy: boolean;
  geometricApertureBusy: boolean;
  smallCellStudyBusy: boolean;
  smallCellGpuRhsBusy: boolean;
  ownershipCsrBusy: boolean;
  pressureConvergenceBusy: boolean;
  rigidMotionCampaignBusy: boolean;
  rigidMotionDiagnosticBusy: boolean;
}

export interface FlameLabTestApiLiveState {
  backend: BackendMode;
  status: RuntimeStatus;
  quality: VolumeQuality;
  busy: FlameLabTestApiBusyState;
  metrics: VolumeMetrics;
  planarMetrics: SimulationMetrics;
  planarControls: FlameControls;
  emitterScene: VolumeEmitterSceneInfo;
  browserBaselineFixture: VolumeBrowserBaselineFixture;
  browserBaselineArtifact: VolumeBrowserBaselineArtifact | null;
  apertureCalibrationArtifact: VolumeApertureCalibrationArtifact | null;
  geometricApertureReport: GeometricApertureReferenceReport | null;
  smallCellStudyReport: VolumeSmallCellStudyReport | null;
  smallCellGpuRhsReport: VolumeSmallCellGpuRhsDiagnosticReport | null;
  ownershipCsrReport: SmallCellOwnershipCsrDiagnosticReport | null;
  pressureConvergenceReport: VolumePressureConvergenceDiagnosticReport | null;
  rigidMotionCampaignPreset: RigidMotionTrajectoryPreset;
  rigidMotionCampaignArtifact: RigidMotionCampaignArtifact | null;
  rigidMotionCampaignReport: RigidMotionCampaignArtifact['report'] | null;
  rigidMotionDiagnosticReport: VolumeRigidMotionBoundaryDiagnosticReport | null;
}

export interface FlameLabTestApiBridge {
  liveRef: MutableRefObject<FlameLabTestApiLiveState>;
  viewportRef: MutableRefObject<VolumeFireViewportHandle | null>;
  diagnosticRunnersRef: MutableRefObject<VolumeDiagnosticsRunners>;
  changeQualityRef: MutableRefObject<((quality: VolumeQuality) => Promise<void>) | null>;
  waitForVolumeIdleRef: MutableRefObject<((timeoutMs?: number) => Promise<void>) | null>;
  setPlanarControls: Dispatch<SetStateAction<FlameControls>>;
  setVolumeControls: Dispatch<SetStateAction<VolumeControls>>;
  setRigidMotionCampaignPreset: Dispatch<SetStateAction<RigidMotionTrajectoryPreset>>;
  volumeControlsRef: MutableRefObject<VolumeControls>;
  lookComparisonCoordinatorRef: MutableRefObject<VolumeOperationCoordinator | null>;
  createDebugSnapshot(): AgentDebugSnapshot;
}

export type FlameLabTestApi = NonNullable<Window['__FLAME_LAB_TEST_API__']>;

export function downloadRigidMotionCampaignArtifact(
  artifact: RigidMotionCampaignArtifact,
): void {
  const stamp = artifact.report.finishedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
  const stem = `flame-lab-rigid-motion-campaign-${artifact.report.quality}-${artifact.report.options.preset}-${stamp}`;
  downloadBlob(
    new Blob([`${JSON.stringify(artifact.report, null, 2)}\n`], {
      type: 'application/json;charset=utf-8',
    }),
    `${stem}.json`,
  );
  if (artifact.capture) {
    downloadBlob(artifact.capture, artifact.captureFileName ?? `${stem}.png`);
  }
}

export function downloadApertureCalibrationArtifact(
  artifact: VolumeApertureCalibrationArtifact,
): void {
  const stamp = artifact.report.finishedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
  const fileName = `flame-lab-aperture-sweep-${artifact.report.quality}-${artifact.report.fixture}-${stamp}.json`;
  downloadBlob(
    new Blob([`${JSON.stringify(artifact.report, null, 2)}\n`], {
      type: 'application/json;charset=utf-8',
    }),
    fileName,
  );
}

export function downloadBrowserBaselineArtifact(
  artifact: VolumeBrowserBaselineArtifact,
): void {
  const stamp = artifact.report.finishedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
  const stem = `flame-lab-browser-baseline-${artifact.report.quality}-${artifact.report.fixture}-${stamp}`;
  downloadBlob(
    new Blob([`${JSON.stringify(artifact.report, null, 2)}\n`], {
      type: 'application/json;charset=utf-8',
    }),
    `${stem}.json`,
  );
  if (artifact.capture) {
    downloadBlob(artifact.capture, artifact.captureFileName ?? `${stem}.png`);
  }
}

export function createFlameLabTestApi(bridge: FlameLabTestApiBridge): FlameLabTestApi {
  const {
    liveRef: agentDebugLiveRef,
    viewportRef: volumeViewportRef,
    diagnosticRunnersRef: volumeDiagnosticRunnersRef,
    changeQualityRef: changeVolumeQualityRef,
    waitForVolumeIdleRef,
    setPlanarControls,
    setVolumeControls,
    setRigidMotionCampaignPreset,
    volumeControlsRef,
    lookComparisonCoordinatorRef,
    createDebugSnapshot: createLiveAgentDebugSnapshot,
  } = bridge;

  const api: FlameLabTestApi = {
    apiVersion: 10 as const,
    applicationVersion: FLAME_LAB_VERSION,
    getState: () => {
      const live = agentDebugLiveRef.current;
      return {
        backend: live.backend,
        status: live.status,
        quality: live.quality,
        fixture: live.browserBaselineFixture,
        baselineBusy: live.busy.baselineBusy,
        collisionValidationBusy: live.busy.collisionValidationBusy,
        apertureCalibrationBusy: live.busy.apertureCalibrationBusy,
        geometricApertureBusy: live.busy.geometricApertureBusy,
        smallCellStudyBusy: live.busy.smallCellStudyBusy,
        smallCellGpuRhsBusy: live.busy.smallCellGpuRhsBusy,
        ownershipCsrBusy: live.busy.ownershipCsrBusy,
        pressureConvergenceBusy: live.busy.pressureConvergenceBusy,
        rigidMotionCampaignBusy: live.busy.rigidMotionCampaignBusy,
        rigidMotionDiagnosticBusy: live.busy.rigidMotionDiagnosticBusy,
        sceneBusy: live.busy.sceneBusy,
        metrics: live.backend === 'planar2d' ? live.planarMetrics : live.metrics,
        planarControls: live.planarControls,
        emitterScene: live.emitterScene,
        baselineReport: live.browserBaselineArtifact?.report ?? null,
        apertureCalibrationReport: live.apertureCalibrationArtifact?.report ?? null,
        geometricApertureReport: live.geometricApertureReport,
        smallCellStudyReport: live.smallCellStudyReport,
        smallCellGpuRhsReport: live.smallCellGpuRhsReport,
        ownershipCsrReport: live.ownershipCsrReport,
        pressureConvergenceReport: live.pressureConvergenceReport,
        rigidMotionDiagnosticReport: live.rigidMotionDiagnosticReport,
        rigidMotionCampaignReport: live.rigidMotionCampaignReport,
        rigidMotionCampaignPreset: live.rigidMotionCampaignPreset,
      };
    },
    /**
     * Lightweight health probe for soak/automation (no GPU readback).
     * Prefer this between campaigns; use dumpDebugSnapshot for full triage.
     * v3 adds performance advice / bottleneck classification.
     */
    getRuntimeHealth: () => {
      const live = agentDebugLiveRef.current;
      const volume = live.metrics as VolumeMetrics | null;
      const planar = live.planarMetrics as SimulationMetrics | null;
      const isVolume = live.backend === 'volume3d';
      const caps = volume?.capabilities ?? null;
      const busy = live.busy;
      const anyBusy = Object.values(busy).some(Boolean);
      const phase = String(live.status?.phase ?? 'unknown');
      const message = String(live.status?.message ?? '');
      const deviceLost = phase === 'error' && /device lost|GPUDevice|destroyed|out of memory|OOM/i.test(message);
      const secureContext = typeof window !== 'undefined' ? window.isSecureContext : false;
      const webgpu = typeof navigator !== 'undefined' && typeof navigator.gpu !== 'undefined';
      const host = typeof location !== 'undefined' ? location.host : '';
      const protocol = typeof location !== 'undefined' ? location.protocol : '';
      // Remote Tailscale http://100.x / http://hostname:port is usually NOT a
      // secure context → WebGPU unavailable even if the Windows GPU is fine.
      const insecureRemoteHost = !secureContext
        && host.length > 0
        && !/^localhost(:\d+)?$/i.test(host)
        && !/^127\.0\.0\.1(:\d+)?$/.test(host);
      const fps = isVolume ? Number(volume?.fps ?? 0) : Number(planar?.fps ?? 0);
      const frameCpuMs = isVolume
        ? Number(volume?.frameCpuMs ?? 0)
        : Number(planar?.frameCpuMs ?? 0);
      const frameCpuP95Ms = isVolume
        ? Number(volume?.frameCpuP95Ms ?? 0)
        : Number(planar?.frameCpuP95Ms ?? 0);
      const overloadFrames = isVolume
        ? Number(volume?.overloadFrames ?? 0)
        : Number(planar?.overloadFrames ?? 0);
      const advice = analyzePerformance({
        backend: live.backend,
        quality: live.quality as string,
        fps,
        frameCpuMs,
        frameCpuP95Ms,
        frameIntervalMs: isVolume
          ? Number(volume?.frameIntervalMs ?? 0)
          : Number(planar?.frameIntervalMs ?? 0),
        frameIntervalP95Ms: isVolume
          ? Number(volume?.frameIntervalP95Ms ?? 0)
          : Number(planar?.frameIntervalP95Ms ?? 0),
        simulationCpuMs: isVolume
          ? Number(volume?.simulationCpuMs ?? 0)
          : Number(planar?.simulationCpuMs ?? 0),
        renderCpuMs: isVolume
          ? Number(volume?.renderCpuMs ?? 0)
          : Number(planar?.renderCpuMs ?? 0),
        gpuTimingStatus: volume?.gpuTimingStatus ?? (isVolume ? null : 'unavailable'),
        gpuComputeMs: Number(volume?.gpuComputeMs ?? 0),
        gpuComputeP95Ms: Number(volume?.gpuComputeP95Ms ?? 0),
        gpuRenderMs: Number(volume?.gpuRenderMs ?? 0),
        gpuRenderP95Ms: Number(volume?.gpuRenderP95Ms ?? 0),
        overloadFrames,
        droppedSimulationSeconds: isVolume
          ? Number(volume?.droppedSimulationSeconds ?? 0)
          : Number(planar?.droppedSimulationSeconds ?? 0),
        substeps: isVolume
          ? Number(volume?.substeps ?? 0)
          : Number(planar?.substeps ?? 0),
        dispatches: isVolume
          ? Number(volume?.dispatches ?? 0)
          : Number(planar?.dispatchesPerStep ?? 0),
        pressureIterations: Number(volume?.pressureIterations ?? 0),
        raySteps: Number(volume?.raySteps ?? 0),
        renderScale: Number(volume?.renderScale ?? 0),
        emissionEnabled: Boolean(volume?.emissionEnabled ?? true),
        activeEmitterCount: Number(volume?.activeEmitterCount ?? 0),
        emittedSampleWork: Number(volume?.emittedSampleWork ?? 0),
        resolveDispatched: Boolean(volume?.resolveDispatched),
      });
      return {
        method: 'flame-lab-runtime-health-v3' as const,
        generatedAt: new Date().toISOString(),
        backend: live.backend,
        quality: live.quality as string,
        phase,
        message,
        anyBusy,
        busy: { ...busy },
        ready: phase === 'ready' && !anyBusy,
        deviceLost,
        // Client / secure-context probe (critical for remote Tailscale tests).
        page: {
          href: typeof location !== 'undefined' ? location.href : '',
          host,
          protocol,
          secureContext,
          webgpu,
          insecureRemoteHost,
        },
        adapter: {
          vendor: caps?.adapterVendor ?? null,
          architecture: caps?.adapterArchitecture ?? null,
          device: caps?.adapterDevice ?? null,
          description: caps?.adapterDescription ?? null,
          isFallback: caps?.adapterIsFallback ?? null,
        },
        collisionEnabled: Boolean(volume?.collisionEnabled),
        collisionStatus: volume?.collisionStatus ?? null,
        collisionRevision: Number(volume?.collisionRevision ?? 0) || 0,
        collisionMotionActive: Boolean(volume?.collisionMotionActive),
        fps: fps || 0,
        frameCpuMs: frameCpuMs || 0,
        frameCpuP50Ms: isVolume
          ? Number(volume?.frameCpuP50Ms ?? 0) || 0
          : Number(planar?.frameCpuP50Ms ?? 0) || 0,
        frameCpuP95Ms: frameCpuP95Ms || 0,
        frameIntervalMs: isVolume
          ? Number(volume?.frameIntervalMs ?? 0) || 0
          : Number(planar?.frameIntervalMs ?? 0) || 0,
        frameIntervalP50Ms: isVolume
          ? Number(volume?.frameIntervalP50Ms ?? 0) || 0
          : Number(planar?.frameIntervalP50Ms ?? 0) || 0,
        frameIntervalP95Ms: isVolume
          ? Number(volume?.frameIntervalP95Ms ?? 0) || 0
          : Number(planar?.frameIntervalP95Ms ?? 0) || 0,
        simulationCpuP95Ms: isVolume
          ? Number(volume?.simulationCpuP95Ms ?? 0) || 0
          : Number(planar?.simulationCpuP95Ms ?? 0) || 0,
        renderCpuP95Ms: isVolume
          ? Number(volume?.renderCpuP95Ms ?? 0) || 0
          : Number(planar?.renderCpuP95Ms ?? 0) || 0,
        gpuComputeMs: Number(volume?.gpuComputeMs ?? 0) || 0,
        gpuComputeP95Ms: Number(volume?.gpuComputeP95Ms ?? 0) || 0,
        gpuRenderMs: Number(volume?.gpuRenderMs ?? 0) || 0,
        gpuRenderP95Ms: Number(volume?.gpuRenderP95Ms ?? 0) || 0,
        gpuTimingStatus: volume?.gpuTimingStatus ?? (isVolume ? null : 'unavailable'),
        gpuTimingSamples: Number(volume?.gpuTimingSamples ?? 0) || 0,
        substeps: isVolume
          ? Number(volume?.substeps ?? 0) || 0
          : Number(planar?.substeps ?? 0) || 0,
        dispatches: isVolume
          ? Number(volume?.dispatches ?? 0) || 0
          : Number(planar?.dispatchesPerStep ?? 0) || 0,
        pressureIterations: Number(volume?.pressureIterations ?? 0) || 0,
        raySteps: Number(volume?.raySteps ?? 0) || 0,
        renderScale: Number(volume?.renderScale ?? 0) || 0,
        grid: isVolume && volume?.grid ? [...volume.grid] : (isVolume ? null : [768, 768]),
        droppedSimulationSeconds: isVolume
          ? Number(volume?.droppedSimulationSeconds ?? 0) || 0
          : Number(planar?.droppedSimulationSeconds ?? 0) || 0,
        overloadFrames: overloadFrames || 0,
        simulatedSeconds: isVolume
          ? Number(volume?.simulatedSeconds ?? 0) || 0
          : Number(planar?.simulatedSeconds ?? 0) || 0,
        selectedEmitterId: (live.emitterScene as { selectedEmitterId?: string | null } | null)
          ?.selectedEmitterId ?? null,
        emittedSampleWork: Number(volume?.emittedSampleWork ?? 0) || 0,
        activeEmitterSlots: Number(volume?.activeEmitterSlots ?? 0) || 0,
        resolveDispatched: Boolean(volume?.resolveDispatched),
        advice,
        bottleneck: advice.bottleneck,
        hints: [
          ...(insecureRemoteHost
            ? [
              'Page non-secure (http://IP Tailscale) : WebGPU est souvent bloqué. Utiliser localhost sur le PC Windows, ou HTTPS (Tailscale Serve), ou copier dist/ en local.',
            ]
            : []),
          ...(!webgpu
            ? ['navigator.gpu absent — Chrome/Edge + chrome://gpu (Hardware accelerated).']
            : []),
          ...(caps?.adapterIsFallback
            ? ['Adaptateur WebGPU fallback (pas le GPU discret NVIDIA). Vérifier chrome://gpu et power preference.']
            : []),
          ...(deviceLost ? ['GPUDevice lost — rebuild / recharger la page.'] : []),
          advice.headline,
          ...advice.recommendations.slice(0, 3),
          ...(fps > 0 && fps < 25
            ? [`FPS bas (${fps.toFixed(1)}) — profiler dispatches / raySteps / renderScale.`]
            : []),
          ...(frameCpuP95Ms > 22
            ? [`CPU frame p95 ${frameCpuP95Ms.toFixed(1)} ms (budget 60 Hz ≈ 16.7 ms).`]
            : []),
          ...(overloadFrames > 20
            ? [`Surcharge sim (${overloadFrames} frames) — réduire simulationSpeed ou qualité.`]
            : []),
          ...(isVolume && Number(volume?.gpuComputeP95Ms ?? 0) > 20
            ? [`GPU compute p95 ${Number(volume?.gpuComputeP95Ms).toFixed(1)} ms — réduire pression / qualité / émission.`]
            : []),
          ...(isVolume && Number(volume?.gpuRenderP95Ms ?? 0) > 20
            ? [`GPU render p95 ${Number(volume?.gpuRenderP95Ms).toFixed(1)} ms — réduire raySteps / renderScale / denoise.`]
            : []),
        ],
      };
    },
    /** CPU-side interaction counters only; never reads a GPU field. */
    getInteractionState: () => (
      volumeViewportRef.current?.getInteractionCapsuleState() ?? null
    ),
    getVolumeCameraPose: () => volumeViewportRef.current?.getCameraPose() ?? null,
    applyVolumeCameraPose: (pose) => (
      volumeViewportRef.current?.applyCameraPose(pose) ?? false
    ),
    prepareInteractiveMaterials: () => (
      volumeViewportRef.current?.prepareInteractiveMaterials()
        ?? Promise.resolve(null)
    ),
    queueInteractionStroke: (stroke) => (
      volumeViewportRef.current?.queueInteractionStroke(stroke) ?? null
    ),
    releaseInteractionSustain: () => (
      volumeViewportRef.current?.releaseInteractionSustain() ?? null
    ),
    setEmitterWorldTransform: (input) => (
      volumeViewportRef.current?.setEmitterWorldTransform(input) ?? false
    ),
    /**
     * Interactive profiling dump (no GPU readback). Mirrors the on-screen HUD.
     */
    getPerformanceSnapshot: () => {
      const live = agentDebugLiveRef.current;
      return createPerformanceSnapshot({
        backend: live.backend,
        quality: live.quality,
        volumeMetrics: live.backend === 'volume3d' ? live.metrics : null,
        planarMetrics: live.backend === 'planar2d' ? live.planarMetrics : null,
        phase: live.status?.phase,
        message: live.status?.message,
      });
    },
    downloadPerformanceSnapshot: () => {
      const snapshot = window.__FLAME_LAB_TEST_API__?.getPerformanceSnapshot()
        ?? createPerformanceSnapshot({
          backend: agentDebugLiveRef.current.backend,
          quality: agentDebugLiveRef.current.quality,
          volumeMetrics: agentDebugLiveRef.current.backend === 'volume3d'
            ? agentDebugLiveRef.current.metrics
            : null,
          planarMetrics: agentDebugLiveRef.current.backend === 'planar2d'
            ? agentDebugLiveRef.current.planarMetrics
            : null,
          phase: agentDebugLiveRef.current.status?.phase,
          message: agentDebugLiveRef.current.status?.message,
        });
      const stamp = snapshot.generatedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
      downloadBlob(
        new Blob([`${JSON.stringify(snapshot, null, 2)}\n`], {
          type: 'application/json;charset=utf-8',
        }),
        `flame-lab-performance-${stamp}.json`,
      );
      return snapshot;
    },
    getFrameIntervalSession: () => {
      const live = typeof window !== 'undefined'
        ? window.__FLAME_LAB_FRAME_INTERVAL_SESSION__ ?? null
        : null;
      if (live) return live;
      return snapshotFrameIntervalSession();
    },
    /** Update sanitized Planar2D controls without touching GPU resources. */
    setPlanarControls: (patch: Partial<FlameControls>) => {
      const current = agentDebugLiveRef.current.planarControls;
      const next = sanitizePlanarControls({ ...current, ...patch }, current);
      setPlanarControls(next);
      return next;
    },
    /**
     * Update sanitized Volume3D controls (React state; the engine applies the
     * change through the regular applyControls path — no direct GPU access).
     */
    // Experimental CPU-owned uniform patches; never serialized or held in React state.
    setFlameOptions: options => volumeViewportRef.current?.setFlameOptions(options) ?? null,
    setFlameRenderOptions: options => volumeViewportRef.current?.setFlameRenderOptions(options) ?? null,
    getFlameRenderState: () => volumeViewportRef.current?.getFlameRenderState() ?? null,
    setFlameDebugView: view => volumeViewportRef.current?.setFlameDebugView(view) ?? false,
    setFlameDiagnosticRanges: ranges => volumeViewportRef.current?.setFlameDiagnosticRanges(ranges) ?? false,
    setVolumeControls: (patch: Partial<VolumeControls>) => {
      setVolumeControls((current) => sanitizeVolumeControls({ ...current, ...patch }, current));
      return api.getState();
    },
    /**
     * Compact agent-oriented dump (no GPU readback). Prefer this over
     * dumping the full getState() when diagnosing campaign / perf issues.
     * Reads live refs so the dump is not a stale React closure.
     */
    dumpDebugSnapshot: (): AgentDebugSnapshot => {
      return createLiveAgentDebugSnapshot();
    },
    runBaseline: async (options: Partial<VolumeBrowserBaselineOptions> = {}) => {
      return volumeDiagnosticRunnersRef.current.runBrowserBaseline(sanitizeVolumeBrowserBaselineOptions({
        fixture: agentDebugLiveRef.current.browserBaselineFixture,
        ...options,
      }));
    },
    downloadDeterministicFlipbook: async (options: DeterministicBakeOptions = {}) => {
      const viewport = volumeViewportRef.current;
      if (!viewport) throw new Error('Volume3D n’est pas encore prêt pour le bake flipbook.');
      return viewport.downloadDeterministicFlipbook(options);
    },
    captureLookImagePair: async (input: { mode?: 'aa' | 'ab' } = {}) => {
      const mode = input.mode === 'ab' ? 'ab' : 'aa';
      const viewport = volumeViewportRef.current;
      const coordinator = lookComparisonCoordinatorRef.current;
      if (!viewport?.isReady?.()) {
        throw new Error('Volume3D n’est pas encore prêt pour la comparaison A/B.');
      }
      if (!coordinator) {
        throw new Error('Le coordinateur look-comparison n’est pas disponible.');
      }
      setVolumeControls((current) => sanitizeVolumeControls({
        ...current,
        qualityPolicy: 'fixed',
        temporalDenoise: false,
        paused: true,
        debugView: 'beauty',
      }, current));
      const readyDeadline = performance.now() + 8_000;
      while (performance.now() < readyDeadline) {
        const controls = volumeControlsRef.current;
        if (
          controls.qualityPolicy === 'fixed'
          && controls.temporalDenoise === false
          && controls.debugView === 'beauty'
        ) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      const controls = volumeControlsRef.current;
      if (controls.qualityPolicy !== 'fixed' || controls.temporalDenoise || controls.debugView !== 'beauty') {
        throw new Error('Les contrôles live n’ont pas atteint l’admission look-comparison V1.');
      }
      const slotA = createLookSnapshot({ controls, label: 'A' });
      const slotB = createLookSnapshot({
        controls: mode === 'aa'
          ? controls
          : { ...controls, fireIntensity: Math.min(64, Number(controls.fireIntensity) + 8) },
        label: 'B',
      });
      // A preceding capture restores controls and may invalidate the static
      // collision field. HUD metrics can still report its previous ready state.
      // Read the current engine view only during this explicit capture action.
      const view = await waitForLookCollision(
        () => viewport.getLookComparisonView?.(),
        () => volumeViewportRef.current === viewport,
      );
      if (!view) throw new Error('La vue look-comparison n’est pas disponible.');
      const environment = createEnvironmentSnapshot({
        quality: agentDebugLiveRef.current.quality,
        backend: 'volume3d',
        metrics: agentDebugLiveRef.current.metrics,
      });
      const captured = await viewport.captureLookComparisonBlobPair({
        coordinator,
        request: {
          backend: 'volume-3d',
          runtimeReady: agentDebugLiveRef.current.status.phase === 'ready',
          debugView: 'beauty',
          pointerActive: false,
          collisionStatus: view.collisionStatus,
          live: createLookFingerprint(controls),
          slotA,
          slotB,
          qualityProfileRequested: agentDebugLiveRef.current.quality,
          qualityProfileEffective: agentDebugLiveRef.current.quality,
          seed: 0x464c,
          canvas: view.canvas,
          camera: view.camera,
        },
        pairId: `look-pair-${mode}-${Date.now().toString(36)}`,
        build: typeof window !== 'undefined'
          ? window.__FLAME_LAB_BUILD_IDENTITY__ ?? null
          : null,
        environment: {
          os: environment.osHint
            ? { available: true, value: environment.osHint }
            : { available: false, reason: 'os-unavailable' },
          gpu: environment.adapter?.description
            ? { available: true, value: environment.adapter.description }
            : { available: false, reason: 'gpu-unavailable' },
          driver: { available: false, reason: 'driver-unavailable' },
          browser: environment.userAgent
            ? { available: true, value: environment.userAgent }
            : { available: false, reason: 'browser-unavailable' },
        },
      });
      const pixels = await comparePngBlobs(captured.blobA, captured.blobB);
      return {
        mode,
        pairId: captured.sidecar.pairId,
        method: captured.sidecar.method,
        byteLengthA: captured.blobA.size,
        byteLengthB: captured.blobB.size,
        hashA: captured.sidecar.png.a.sha256,
        hashB: captured.sidecar.png.b.sha256,
        identicalLooks: compareLookSnapshots(slotA, slotB).identical,
        pixels,
        phase: agentDebugLiveRef.current.status.phase,
      };
    },
    captureHighQualityStill: async (options: HighQualityCaptureOptions = {}) => {
      const viewport = volumeViewportRef.current;
      if (!viewport) throw new Error('Volume3D n’est pas encore prêt pour la capture HQ.');
      const artifact = await viewport.captureHighQualityFrameBlob(options);
      downloadBlob(artifact.blob, artifact.fileName);
      return {
        fileName: artifact.fileName,
        byteLength: artifact.blob.size,
        method: artifact.options.method,
        stillMethod: artifact.options.still.method,
        seed: artifact.options.seed,
        raySteps: artifact.options.raySteps,
        width: artifact.options.still.width,
        height: artifact.options.still.height,
        framing: artifact.options.still.framing,
        background: artifact.options.still.background,
      };
    },
    createParameterVariations: (input: ParameterVariationManifestInput) => (
      createParameterVariationManifest(input)
    ),
    runApertureCalibration: async (options: Partial<VolumeApertureCalibrationOptions> = {}) => {
      return volumeDiagnosticRunnersRef.current.runApertureCalibration({
        fixture: agentDebugLiveRef.current.browserBaselineFixture,
        ...options,
      });
    },
    runGeometricApertureReference: async () => {
      return volumeDiagnosticRunnersRef.current.runGeometricApertureReference();
    },
    runSmallCellConservationStudy: async (
      options: { grid?: 'collision' | 'fluid-resampled' } = {},
    ) => {
      return volumeDiagnosticRunnersRef.current.runSmallCellConservationStudy(options);
    },
    runSmallCellGpuRhsDiagnostic: async () => {
      return volumeDiagnosticRunnersRef.current.runSmallCellGpuRhsDiagnostic();
    },
    runSmallCellOwnershipCsrDiagnostic: async () => {
      return volumeDiagnosticRunnersRef.current.runSmallCellOwnershipCsrDiagnostic();
    },
    runPressureConvergenceDiagnostic: async (iterationCounts?: readonly number[]) => {
      return volumeDiagnosticRunnersRef.current.runPressureConvergenceDiagnostic(iterationCounts);
    },
    runRigidMotionBoundaryDiagnostic: async () => {
      return volumeDiagnosticRunnersRef.current.runRigidMotionBoundaryDiagnostic();
    },
    runRigidMotionCampaign: async (options: Partial<RigidMotionCampaignOptions> = {}) => {
      return volumeDiagnosticRunnersRef.current.runRigidMotionCampaign(options);
    },
    /**
     * Switch Volume3D quality profile and wait until the remounted runtime is ready.
     * Uses fieldMigrationMode reset by default for agent smoke (fast, no field readback).
     */
    setQuality: async (quality: VolumeQuality) => {
      const allowed = isVolumeQuality(quality);
      if (!allowed) {
        throw new Error(`Profil qualité inconnu: ${String(quality)}`);
      }
      const live = agentDebugLiveRef.current;
      if (live.quality === quality && live.status.phase === 'ready' && !live.busy.sceneBusy) {
        return api.getState();
      }
      const changer = changeVolumeQualityRef.current;
      if (!changer) throw new Error('Le changement de profil Volume3D n’est pas disponible.');
      await changer(quality);
      return api.waitUntilReady(120_000);
    },
    /**
     * Switch shared-face aperture construction mode and force rebuild on the engine.
     * Supersample follows the UI mapping (2 / 8 / 1). Keeps React controls aligned.
     */
    setFaceApertureMode: async (mode: VolumeControls['collisionFaceApertureMode']) => {
      const allowed = mode === 'sdf'
        || mode === 'geometric-supersampled'
        || mode === 'geometric-contour'
        || mode === 'geometric-cutcell';
      if (!allowed) {
        throw new Error(`Mode d’aperture inconnu: ${String(mode)}`);
      }
      const waitForIdle = waitForVolumeIdleRef.current;
      if (!waitForIdle) throw new Error('Le garde d’inactivité Volume3D n’est pas disponible.');
      await waitForIdle(60_000);
      await api.waitUntilReady(120_000);
      setVolumeControls((current) => ({
        ...current,
        collisionsEnabled: true,
        collisionFaceApertureMode: mode,
        collisionFaceApertureSupersample:
          mode === 'geometric-supersampled' ? 2 : mode === 'geometric-contour' ? 8 : 1,
      }));
      const readyDeadline = performance.now() + 60_000;
      let viewport = volumeViewportRef.current;
      while (performance.now() < readyDeadline) {
        viewport = volumeViewportRef.current;
        if (viewport?.isReady()) break;
        await new Promise((resolveWait) => setTimeout(resolveWait, 50));
      }
      if (!viewport?.isReady()) {
        throw new Error('Volume3D n’est pas prêt pour setFaceApertureMode.');
      }
      const result = await viewport.setFaceApertureMode(mode);
      return {
        ...api.getState(),
        ...result,
      };
    },
    /**
     * Enable static collisions, force rebuild, optional simulated-time warmup
     * with emission (for non-trivial pressure/RHS diagnostics).
     */
    getCollisionCacheStatus: () => {
      const viewport = volumeViewportRef.current;
      if (!viewport?.isReady()) {
        throw new Error('Volume3D n’est pas prêt pour getCollisionCacheStatus.');
      }
      return viewport.getCollisionCacheStatus();
    },
    rebuildCollisionForRigidReference: async (options: { reason?: string } = {}) => {
      const viewport = volumeViewportRef.current;
      if (!viewport?.isReady()) {
        throw new Error('Volume3D n’est pas prêt pour rebuildCollisionForRigidReference.');
      }
      const waitForIdle = waitForVolumeIdleRef.current;
      if (!waitForIdle) throw new Error('Le garde d’inactivité Volume3D n’est pas disponible.');
      await waitForIdle(30_000);
      setVolumeControls((current) => ({
        ...current,
        collisionsEnabled: true,
        // Keep caller mode; rebuild recaptures reference if selected-rigid.
      }));
      await new Promise((resolveWait) => setTimeout(resolveWait, 30));
      return viewport.rebuildCollisionForRigidReference(options);
    },
    prepareCollisionDiagnostics: async (options: {
      warmupSeconds?: number;
      enableEmission?: boolean;
    } = {}) => {
      const warmupSeconds = Math.max(0, options.warmupSeconds ?? 3);
      const enableEmission = options.enableEmission !== false;
      setVolumeControls((current) => ({
        ...current,
        collisionsEnabled: true,
        collisionMotionMode: 'static',
        collisionSourceMode: current.collisionSourceMode === 'selected-emitter'
          ? 'selected-emitter'
          : 'all',
        autoRotateEmitter: false,
        // Viewport will pause after simulated warmup; keep unpaused during advance.
        paused: false,
        emissionEnabled: enableEmission ? true : current.emissionEnabled,
        simulationSpeed: Math.max(current.simulationSpeed, 1),
        smokeDensity: Math.max(current.smokeDensity, 4),
        temperature: Math.max(current.temperature, 4),
        surfaceEmissionRate: Math.max(current.surfaceEmissionRate, 0.35),
        windStrength: Math.max(current.windStrength, 6),
        buoyancy: Math.max(current.buoyancy, 5),
      }));
      // Allow React to publish the control patch into the viewport ref.
      await new Promise((resolveWait) => setTimeout(resolveWait, 50));
      const viewport = volumeViewportRef.current;
      if (!viewport?.isReady()) {
        throw new Error('Volume3D n’est pas prêt pour prepareCollisionDiagnostics.');
      }
      const prepared = await viewport.prepareStaticCollisionDiagnostics({
        warmupSeconds,
        enableEmission,
      });
      // Keep React controls aligned with the prepared static diagnostic frame
      // so a later getControls() tick cannot disable collisions before pressure/RHS.
      setVolumeControls((current) => ({
        ...current,
        collisionsEnabled: true,
        collisionMotionMode: 'static',
        emissionEnabled: enableEmission ? true : current.emissionEnabled,
        paused: true,
        autoRotateEmitter: false,
      }));
      // Aligning React state can briefly mark the field dirty; wait until ready.
      const readyDeadline = performance.now() + 60_000;
      while (performance.now() < readyDeadline) {
        const live = agentDebugLiveRef.current;
        const metrics = live.metrics as VolumeMetrics | null;
        if (metrics?.collisionEnabled && metrics.collisionStatus === 'ready') {
          return {
            ...api.getState(),
            preparedCollision: prepared,
          };
        }
        if (live.status.phase === 'error') {
          throw new Error(`Runtime error après prepare: ${live.status.message}`);
        }
        await new Promise((resolveWait) => setTimeout(resolveWait, 100));
      }
      const metrics = agentDebugLiveRef.current.metrics as VolumeMetrics | null;
      throw new Error(
        `Collision non prête après prepare (enabled=${metrics?.collisionEnabled}, status=${metrics?.collisionStatus}).`,
      );
    },
    /**
     * Smoke matrix at the current quality profile. Defaults to
     * translation-slow → rotation-slow → combined, with auto-download.
     * Uses campaign `runtimeProfile: 'lite'` and no peak PNG by default.
     */
    runRigidMotionCampaignSmokeMatrix: async (options: {
      presets?: readonly RigidMotionTrajectoryPreset[];
      autoDownload?: boolean;
      runtimeProfile?: RigidMotionCampaignOptions['runtimeProfile'];
      quality?: VolumeQuality;
      capturePeakFrame?: boolean;
      warmupSeconds?: number;
      sampleCount?: number;
    } = {}) => {
      const runner = volumeDiagnosticRunnersRef.current.runRigidMotionCampaign;
      if (options.quality) {
        await api.setQuality(options.quality);
      }
      const presets = (options.presets && options.presets.length > 0
        ? options.presets
        : RIGID_MOTION_CAMPAIGN_SMOKE_PRESETS) as RigidMotionTrajectoryPreset[];
      const autoDownload = options.autoDownload !== false;
      const runtimeProfile = options.runtimeProfile === 'gate' ? 'gate' : 'lite';
      const capturePeakFrame = options.capturePeakFrame === true;
      const warmupSeconds = typeof options.warmupSeconds === 'number'
        ? options.warmupSeconds
        : 1.5;
      const items: RigidMotionCampaignMatrixItem[] = [];
      for (const preset of presets) {
        setRigidMotionCampaignPreset(preset);
        const trajectory = createRigidMotionTrajectoryOptions(preset);
        const artifact = await runner({
          ...trajectory,
          sampleCount: options.sampleCount ?? trajectory.sampleCount,
          warmupSeconds,
          preserveSceneFields: true,
          resetFieldsBeforeRun: true,
          capturePeakFrame,
          runtimeProfile,
        });
        if (autoDownload) downloadRigidMotionCampaignArtifact(artifact);
        items.push({
          preset,
          outcome: artifact.report.outcome,
          report: artifact.report,
          warnings: artifact.report.warnings,
          errors: artifact.report.errors,
        });
      }
      const matrix = createRigidMotionCampaignMatrixReport({
        quality: agentDebugLiveRef.current.quality as VolumeQuality,
        presets,
        items,
      });
      window.__FLAME_LAB_RIGID_MOTION_CAMPAIGN_MATRIX_RESULT__ = matrix;
      window.dispatchEvent(new CustomEvent('flame-lab:rigid-motion-campaign-matrix-complete', {
        detail: matrix,
      }));
      const stamp = matrix.generatedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
      if (autoDownload) {
        downloadBlob(
          new Blob([`${JSON.stringify(matrix, null, 2)}\n`], {
            type: 'application/json;charset=utf-8',
          }),
          `flame-lab-rigid-motion-campaign-matrix-${matrix.quality}-${stamp}.json`,
        );
      }
      return matrix;
    },
    getEnvironmentSnapshot: (): FlameLabEnvironmentSnapshot => {
      const live = agentDebugLiveRef.current;
      return createEnvironmentSnapshot({
        applicationVersion: FLAME_LAB_VERSION,
        quality: live.quality,
        backend: live.backend,
        metrics: live.metrics,
      });
    },
    downloadEnvironmentSnapshot: () => {
      const environment = api.getEnvironmentSnapshot();
      const stamp = environment.generatedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
      downloadBlob(
        new Blob([`${JSON.stringify(environment, null, 2)}\n`], {
          type: 'application/json;charset=utf-8',
        }),
        `flame-lab-environment-${stamp}.json`,
      );
      return environment;
    },
    downloadDebugSnapshot: () => {
      const snapshot = api.dumpDebugSnapshot();
      const stamp = snapshot.generatedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
      downloadBlob(
        new Blob([`${JSON.stringify(snapshot, null, 2)}\n`], {
          type: 'application/json;charset=utf-8',
        }),
        `flame-lab-agent-debug-${stamp}.json`,
      );
      return snapshot;
    },
    /**
     * Poll until the active backend (Volume3D or Planar2D) reports ready and
     * no long user-triggered operation is busy. Volume-only busy flags are
     * still checked so campaigns that leave diagnostics running do not race.
     */
    waitUntilReady: async (timeoutMs = 60_000) => {
      const startedAt = performance.now();
      while (performance.now() - startedAt < timeoutMs) {
        const current = window.__FLAME_LAB_TEST_API__?.getState();
        const backend = current?.backend;
        const phaseReady = current?.status?.phase === 'ready';
        const idle = phaseReady
          && !current.baselineBusy
          && !current.collisionValidationBusy
          && !current.apertureCalibrationBusy
          && !current.geometricApertureBusy
          && !current.smallCellStudyBusy
          && !current.smallCellGpuRhsBusy
          && !current.ownershipCsrBusy
          && !current.pressureConvergenceBusy
          && !current.rigidMotionCampaignBusy
          && !current.rigidMotionDiagnosticBusy
          && !current.sceneBusy;
        if (idle && backend === 'volume3d') return current;
        // Planar workspace sets phase=ready before the MAC viewport finishes
        // compiling — wait for the first metrics publish (pressureLevels > 0).
        if (idle && backend === 'planar2d') {
          const planarMetrics = current.metrics as { pressureLevels?: number } | null | undefined;
          if (Number(planarMetrics?.pressureLevels ?? 0) > 0) return current;
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error(`Flame Lab n’est pas devenu ready en ${timeoutMs} ms.`);
    },
    downloadLatestBaseline: () => {
      const artifact = agentDebugLiveRef.current.browserBaselineArtifact;
      if (!artifact) {
        throw new Error('Aucune baseline n’est disponible au téléchargement.');
      }
      downloadBrowserBaselineArtifact(artifact);
    },
    downloadLatestApertureCalibration: () => {
      const artifact = agentDebugLiveRef.current.apertureCalibrationArtifact;
      if (!artifact) {
        throw new Error('Aucun sweep des apertures n’est disponible au téléchargement.');
      }
      downloadApertureCalibrationArtifact(artifact);
    },
    downloadLatestGeometricApertureReference: () => {
      const report = agentDebugLiveRef.current.geometricApertureReport;
      if (!report) {
        throw new Error('Aucune référence géométrique n’est disponible au téléchargement.');
      }
      const stamp = report.generatedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
      downloadBlob(
        new Blob([`${JSON.stringify(report, null, 2)}\n`], {
          type: 'application/json;charset=utf-8',
        }),
        `flame-lab-geometric-aperture-reference-${stamp}.json`,
      );
    },
    downloadLatestSmallCellStudy: () => {
      const report = agentDebugLiveRef.current.smallCellStudyReport;
      if (!report) {
        throw new Error('Aucune étude petites cellules n’est disponible au téléchargement.');
      }
      const stamp = report.generatedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
      downloadBlob(
        new Blob([`${JSON.stringify(report, null, 2)}\n`], {
          type: 'application/json;charset=utf-8',
        }),
        `flame-lab-small-cell-study-${stamp}.json`,
      );
    },
    downloadLatestSmallCellGpuRhsDiagnostic: () => {
      const report = agentDebugLiveRef.current.smallCellGpuRhsReport;
      if (!report) {
        throw new Error('Aucune validation RHS GPU n’est disponible au téléchargement.');
      }
      const stamp = report.generatedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
      downloadBlob(
        new Blob([`${JSON.stringify(report, null, 2)}\n`], {
          type: 'application/json;charset=utf-8',
        }),
        `flame-lab-small-cell-gpu-rhs-${stamp}.json`,
      );
    },
    downloadLatestPressureConvergenceDiagnostic: () => {
      const report = agentDebugLiveRef.current.pressureConvergenceReport;
      if (!report) {
        throw new Error('Aucun sweep de convergence de pression n’est disponible au téléchargement.');
      }
      const stamp = report.generatedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
      downloadBlob(
        new Blob([`${JSON.stringify(report, null, 2)}\n`], {
          type: 'application/json;charset=utf-8',
        }),
        `flame-lab-pressure-convergence-${stamp}.json`,
      );
    },
    downloadLatestRigidMotionBoundaryDiagnostic: () => {
      const report = agentDebugLiveRef.current.rigidMotionDiagnosticReport;
      if (!report) {
        throw new Error('Aucun diagnostic de paroi mobile n’est disponible au téléchargement.');
      }
      const stamp = report.generatedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
      downloadBlob(
        new Blob([`${JSON.stringify(report, null, 2)}\n`], {
          type: 'application/json;charset=utf-8',
        }),
        `flame-lab-rigid-motion-diagnostic-${stamp}.json`,
      );
    },
    downloadLatestRigidMotionCampaign: () => {
      const artifact = agentDebugLiveRef.current.rigidMotionCampaignArtifact;
      if (!artifact) {
        throw new Error('Aucune campagne rigide n’est disponible au téléchargement.');
      }
      downloadRigidMotionCampaignArtifact(artifact);
    },

  };

  return api;
}

export function installFlameLabTestApi(
  target: Window,
  api: FlameLabTestApi,
): () => void {
  target.__FLAME_LAB_TEST_API__ = api;
  return () => {
    if (target.__FLAME_LAB_TEST_API__ === api) {
      delete target.__FLAME_LAB_TEST_API__;
    }
  };
}

export function useFlameLabTestApi(bridge: FlameLabTestApiBridge): void {
  useEffect(() => {
    const api = createFlameLabTestApi(bridge);
    return installFlameLabTestApi(window, api);
  }, [bridge]);
}
