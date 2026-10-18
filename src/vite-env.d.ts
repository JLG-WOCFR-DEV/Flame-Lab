/// <reference types="vite/client" />
/// <reference types="@webgpu/types" />

declare module '*.wgsl?raw' {
  const source: string;
  export default source;
}

import type { PngSequenceManifest } from './volume/pngSequenceArchive';
import type {
  VolumeApertureCalibrationArtifact,
  VolumeApertureCalibrationOptions,
  VolumeApertureCalibrationReport,
  VolumeBrowserBaselineArtifact,
  VolumeBrowserBaselineOptions,
  VolumeBrowserBaselineReport,
} from './types';
import type { GeometricApertureReferenceReport } from './volume/geometricFaceFractions';
import type { VolumeSmallCellStudyReport } from './volume/smallCellStateRedistribution';
import type { VolumeSmallCellGpuRhsDiagnosticReport } from './volume/smallCellGpuRhsDiagnostics';
import type { VolumePressureConvergenceDiagnosticReport } from './volume/pressureConvergenceDiagnostics';
import type { VolumeRigidMotionBoundaryDiagnosticReport } from './volume/rigidMotionBoundaryDiagnostics';
import type {
  RigidMotionCampaignArtifact,
  RigidMotionCampaignMatrixReport,
  RigidMotionCampaignOptions,
  RigidMotionCampaignReport,
} from './volume/rigidMotionValidationCampaign';
import type { RigidMotionTrajectoryPreset } from './volume/rigidMotionTrajectory';
import type { AgentDebugSnapshot } from './diagnostics/agentDebugSnapshot';
import type {
  DeterministicBakeOptions,
  DeterministicBakeSidecar,
} from './volume/deterministicBake';
import type { HighQualityCaptureOptions } from './volume/highQualityCapture';
import type { StillImageBackgroundMode, StillImageFraming } from './volume/stillImageExport';
import type {
  ParameterVariationManifest,
  ParameterVariationManifestInput,
} from './volume/variationLab';

declare global {
interface Window {
    readonly __FLAME_LAB_BUILD_IDENTITY__?: {
      readonly method: 'flame-lab-build-identity-v1';
      readonly sourceSha256: string;
      readonly recipeSha256: string;
      readonly buildId: string;
      readonly buildNonce: string;
    } | null;
    readonly flameLabDesktop?: {
      readonly isElectron: true;
      readonly platform: string;
      readonly arch: string;
      readonly versions: {
        readonly electron: string;
        readonly chromium: string;
        readonly node: string;
      };
      readonly onCommand: (
        listener: (command: string) => void,
      ) => () => void;
    };
    __FLAME_LAB_TEST_API__?: {
      apiVersion: 10;
      applicationVersion: string;
      getState: () => {
        backend: string;
        status: { phase: string; message: string };
        quality: string;
        fixture: string;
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
        sceneBusy: boolean;
        metrics: unknown;
        planarControls: import('./types').FlameControls;
        emitterScene: unknown;
        baselineReport: VolumeBrowserBaselineReport | null;
        apertureCalibrationReport: VolumeApertureCalibrationReport | null;
        geometricApertureReport: GeometricApertureReferenceReport | null;
        smallCellStudyReport: VolumeSmallCellStudyReport | null;
        smallCellGpuRhsReport: VolumeSmallCellGpuRhsDiagnosticReport | null;
        ownershipCsrReport: import('./volume/smallCellOwnershipRhsDiagnostics').SmallCellOwnershipCsrDiagnosticReport | null;
        pressureConvergenceReport: VolumePressureConvergenceDiagnosticReport | null;
        rigidMotionDiagnosticReport: VolumeRigidMotionBoundaryDiagnosticReport | null;
        rigidMotionCampaignReport: RigidMotionCampaignReport | null;
        rigidMotionCampaignPreset: string;
      };
      getRuntimeHealth: () => {
        method: 'flame-lab-runtime-health-v3';
        generatedAt: string;
        backend: string;
        quality: string;
        phase: string;
        message: string;
        anyBusy: boolean;
        busy: Record<string, boolean>;
        ready: boolean;
        deviceLost: boolean;
        page: {
          href: string;
          host: string;
          protocol: string;
          secureContext: boolean;
          webgpu: boolean;
          insecureRemoteHost: boolean;
        };
        adapter: {
          vendor: string | null;
          architecture: string | null;
          device: string | null;
          description: string | null;
          isFallback: boolean | null;
        };
        collisionEnabled: boolean;
        collisionStatus: string | null;
        collisionRevision: number;
        collisionMotionActive: boolean;
        fps: number;
        frameCpuMs: number;
        frameCpuP50Ms: number;
        frameCpuP95Ms: number;
        frameIntervalMs: number;
        frameIntervalP50Ms: number;
        frameIntervalP95Ms: number;
        simulationCpuP95Ms: number;
        renderCpuP95Ms: number;
        gpuComputeMs: number;
        gpuComputeP95Ms: number;
        gpuRenderMs: number;
        gpuRenderP95Ms: number;
        gpuTimingStatus: string | null;
        gpuTimingSamples: number;
        substeps: number;
        dispatches: number;
        pressureIterations: number;
        raySteps: number;
        renderScale: number;
        grid: number[] | null;
        droppedSimulationSeconds: number;
        overloadFrames: number;
        simulatedSeconds: number;
        selectedEmitterId: string | null;
        emittedSampleWork: number;
        activeEmitterSlots: number;
        resolveDispatched: boolean;
        bottleneck: string;
        advice: import('./diagnostics/performanceAdvisor').PerformanceAdvice;
        hints: string[];
      };
      /** CPU-side interaction counters only; never reads a GPU field. */
      getInteractionState: () => import('./volume/engine/volumeInteractionOps').VolumeInteractionCapsuleState | null;
      getVolumeCameraPose: () => {
        position: readonly [number, number, number];
        target: readonly [number, number, number];
        fov: number;
        freeFly: boolean;
      } | null;
      applyVolumeCameraPose: (pose: {
        position: readonly [number, number, number];
        target: readonly [number, number, number];
        fov: number;
        freeFly: boolean;
      }) => boolean;
      prepareInteractiveMaterials: () => Promise<
        import('./volume/engine/volumeInteractionOps').VolumeInteractionCapsuleState | null
      >;
      queueInteractionStroke: (
        stroke: import('./interactions/interactionStroke').InteractionStrokeV1,
      ) => (import('./volume/engine/volumeInteractionOps').VolumeInteractionCapsuleState & {
        outcome: import('./volume/engine/volumeInteractionOps').QueueInteractionStrokeOutcome;
      }) | null;
      releaseInteractionSustain: () => import('./volume/engine/volumeInteractionOps').VolumeInteractionCapsuleState | null;
      setEmitterWorldTransform: (input?: {
        emitterId?: string | null;
        position?: readonly [number, number, number];
        scale?: readonly [number, number, number];
        quaternion?: readonly [number, number, number, number];
      }) => boolean;
      /** Interactive profiling dump (no GPU readback). Mirrors the on-screen HUD. */
      getPerformanceSnapshot: () => import('./components/performanceSnapshot').PerformanceSnapshot;
      downloadPerformanceSnapshot: () => import('./components/performanceSnapshot').PerformanceSnapshot;
      /** Bounded exact rAF intervals of the explicit session; never a GPU readback. */
      getFrameIntervalSession: () => import('./diagnostics/frameIntervalSession').FrameIntervalSessionSnapshot | null;
      setPlanarControls: (
        patch: Partial<import('./types').FlameControls>,
      ) => import('./types').FlameControls;
      /** Sanitized Volume3D control patch through the regular applyControls path. */
      setFlameOptions: (options: Partial<import('./volume/engine/volumeFlameOps').FlameRuntimeOptions>) => import('./volume/engine/volumeFlameOps').FlameRuntimeOptions | null;
      setFlameRenderOptions: (options: Partial<import('./volume/flameOptics').FlameRenderOptions>) => import('./volume/flameOptics').FlameRenderOptions | null;
      getFlameRenderState: () => { options: import('./volume/flameOptics').FlameRenderOptions; fieldAvailable: boolean; active: boolean } | null;
      setFlameDebugView: (view: 'flame' | 'vorticity' | null) => boolean;
      setFlameDiagnosticRanges: (ranges: {flame?: number; vorticity?: number}) => boolean;
      setVolumeControls: (
        patch: Partial<import('./types').VolumeControls>,
      ) => unknown;
      dumpDebugSnapshot: () => AgentDebugSnapshot;
      downloadDebugSnapshot: () => AgentDebugSnapshot;
      setQuality: (quality: import('./types').VolumeQuality) => Promise<unknown>;
      setFaceApertureMode: (
        mode: import('./types').VolumeFaceApertureMode,
      ) => Promise<unknown>;
      prepareCollisionDiagnostics: (options?: {
        warmupSeconds?: number;
        enableEmission?: boolean;
        timeoutMs?: number;
      }) => Promise<unknown>;
      getCollisionCacheStatus: () => Record<string, unknown>;
      rebuildCollisionForRigidReference: (options?: {
        reason?: string;
      }) => Promise<Record<string, unknown>>;
      runBaseline: (
        options?: Partial<VolumeBrowserBaselineOptions>,
      ) => Promise<VolumeBrowserBaselineArtifact>;
      downloadDeterministicFlipbook: (
        options?: DeterministicBakeOptions,
      ) => Promise<{
        fileName: string;
        sidecarFileName: string;
        sidecar: DeterministicBakeSidecar | PngSequenceManifest;
        sequenceManifest?: PngSequenceManifest;
      }>;
      captureLookImagePair: (
        input?: { mode?: 'aa' | 'ab' },
      ) => Promise<{
        mode: 'aa' | 'ab';
        pairId: string;
        method: 'frozen-look-image-pair-v1';
        byteLengthA: number;
        byteLengthB: number;
        hashA: string;
        hashB: string;
        identicalLooks: boolean;
        pixels: import('./diagnostics/lookImagePixelCompare').LookImagePixelCompare;
        phase: import('./types').RuntimeStatus['phase'];
      }>;
      captureHighQualityStill: (
        options?: HighQualityCaptureOptions,
      ) => Promise<{
        fileName: string;
        byteLength: number;
        method: 'fixed-seed-full-volume-capture-v1';
        stillMethod: 'still-image-compose-v1';
        seed: number;
        raySteps: number;
        width: number;
        height: number;
        framing: StillImageFraming;
        background: StillImageBackgroundMode;
      }>;
      createParameterVariations: (
        input: ParameterVariationManifestInput,
      ) => ParameterVariationManifest;
      runApertureCalibration: (
        options?: Partial<VolumeApertureCalibrationOptions>,
      ) => Promise<VolumeApertureCalibrationArtifact>;
      runGeometricApertureReference: () => Promise<GeometricApertureReferenceReport>;
      runSmallCellConservationStudy: (options?: {
        grid?: 'collision' | 'fluid-resampled';
      }) => Promise<VolumeSmallCellStudyReport>;
      runSmallCellGpuRhsDiagnostic: () => Promise<VolumeSmallCellGpuRhsDiagnosticReport>;
      runSmallCellOwnershipCsrDiagnostic: () => Promise<
        import('./volume/smallCellOwnershipRhsDiagnostics').SmallCellOwnershipCsrDiagnosticReport
      >;
      runPressureConvergenceDiagnostic: (
        iterationCounts?: readonly number[],
      ) => Promise<VolumePressureConvergenceDiagnosticReport>;
      runRigidMotionBoundaryDiagnostic: () => Promise<VolumeRigidMotionBoundaryDiagnosticReport>;
      runRigidMotionCampaign: (
        options?: Partial<RigidMotionCampaignOptions>,
      ) => Promise<RigidMotionCampaignArtifact>;
      runRigidMotionCampaignSmokeMatrix: (options?: {
        presets?: readonly RigidMotionTrajectoryPreset[];
        autoDownload?: boolean;
        runtimeProfile?: RigidMotionCampaignOptions['runtimeProfile'];
        quality?: import('./types').VolumeQuality;
        capturePeakFrame?: boolean;
        warmupSeconds?: number;
        sampleCount?: number;
      }) => Promise<RigidMotionCampaignMatrixReport>;
      getEnvironmentSnapshot: () => import('./diagnostics/environmentSnapshot').FlameLabEnvironmentSnapshot;
      downloadEnvironmentSnapshot: () => import('./diagnostics/environmentSnapshot').FlameLabEnvironmentSnapshot;
      waitUntilReady: (timeoutMs?: number) => Promise<unknown>;
      downloadLatestBaseline: () => void;
      downloadLatestApertureCalibration: () => void;
      downloadLatestGeometricApertureReference: () => void;
      downloadLatestSmallCellStudy: () => void;
      downloadLatestSmallCellGpuRhsDiagnostic: () => void;
      downloadLatestPressureConvergenceDiagnostic: () => void;
      downloadLatestRigidMotionBoundaryDiagnostic: () => void;
      downloadLatestRigidMotionCampaign: () => void;
    };
    __FLAME_LAB_BASELINE_RESULT__?: VolumeBrowserBaselineReport;
    __FLAME_LAB_BASELINE_ERROR__?: string;
    __FLAME_LAB_APERTURE_CALIBRATION_RESULT__?: VolumeApertureCalibrationReport;
    __FLAME_LAB_GEOMETRIC_APERTURE_RESULT__?: GeometricApertureReferenceReport;
    __FLAME_LAB_SMALL_CELL_STUDY_RESULT__?: VolumeSmallCellStudyReport;
    __FLAME_LAB_SMALL_CELL_GPU_RHS_RESULT__?: VolumeSmallCellGpuRhsDiagnosticReport;
    __FLAME_LAB_OWNERSHIP_CSR_RESULT__?: import('./volume/smallCellOwnershipRhsDiagnostics').SmallCellOwnershipCsrDiagnosticReport;
    __FLAME_LAB_PRESSURE_CONVERGENCE_RESULT__?: VolumePressureConvergenceDiagnosticReport;
    __FLAME_LAB_RIGID_MOTION_RESULT__?: VolumeRigidMotionBoundaryDiagnosticReport;
    __FLAME_LAB_RIGID_MOTION_CAMPAIGN_RESULT__?: RigidMotionCampaignReport;
    __FLAME_LAB_RIGID_MOTION_CAMPAIGN_MATRIX_RESULT__?: RigidMotionCampaignMatrixReport;
    __FLAME_LAB_AGENT_DEBUG__?: AgentDebugSnapshot;
    /** Latest explicitly stopped HUD profiling session; no GPU readback. */
    __FLAME_LAB_PERFORMANCE_SESSION__?: import('./diagnostics/performanceSession').PerformanceSessionReport;
    /** Latest exact rAF interval session; rAF interval is not a display-present timestamp. */
    __FLAME_LAB_FRAME_INTERVAL_SESSION__?: import('./diagnostics/frameIntervalSession').FrameIntervalSessionSnapshot;
  }
}

export {};
