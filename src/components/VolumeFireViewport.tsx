import {readFireAudioActivity} from '../audio/fireAudio';
import type { PngSequenceManifest } from '../volume/pngSequenceArchive';
import type {BreathImpulseRequest,BreathOutcome} from '../interactions/breathGesture';
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ForwardedRef,
} from 'react';
import { createGpuRuntime } from '../gpu/createGpuRuntime';
import { measureVolumeInitialization, measureVolumeInitializationSync } from '../diagnostics/volumeInitializationTiming';
import { VolumeLoadingPreview } from './VolumeLoadingPreview';
import { DisposableScope } from '../gpu/DisposableScope';
import { sha256Hex } from '../scene/checksum';
import type {
  RuntimeStatus,
  VolumeApertureCalibrationArtifact,
  VolumeApertureCalibrationOptions,
  VolumeApertureCalibrationSample,
  VolumeBrowserBaselineArtifact,
  VolumeBrowserBaselineOptions,
  VolumeBrowserBaselineRuntimeSample,
  VolumeCollisionValidationReport,
  VolumeCollisionStatus,
  VolumeControls,
  VolumeEmitterCommand,
  VolumeEmitterSceneInfo,
  VolumeFieldMigrationMode,
  VolumeMetrics,
  VolumeQuality,
  VolumeSceneDocument,
  VolumeSceneSessionSnapshot,
} from '../types';
import { VolumeFireEngine } from '../volume/VolumeFireEngine';
import type { SceneRestoreReceipt } from '../scene/sceneImport';
import type {
  DeterministicBakeOptions,
  DeterministicBakeSidecar,
} from '../volume/deterministicBake';
import type { GeometricApertureReferenceReport } from '../volume/geometricFaceFractions';
import type { SmallCellStudyOptions, VolumeSmallCellStudyReport } from '../volume/smallCellStateRedistribution';
import type { VolumeSmallCellGpuRhsDiagnosticReport } from '../volume/smallCellGpuRhsDiagnostics';
import type { VolumePressureConvergenceDiagnosticReport } from '../volume/pressureConvergenceDiagnostics';
import type { VolumeRigidMotionBoundaryDiagnosticReport } from '../volume/rigidMotionBoundaryDiagnostics';
import type {
  RigidMotionCampaignArtifact,
  RigidMotionCampaignOptions,
} from '../volume/rigidMotionValidationCampaign';
import { assertVolumeProfileSupported, shouldPreferLowQuality, VOLUME_QUALITY_PROFILES } from '../volume/quality';
import type { HighQualityCaptureOptions, SanitizedHighQualityCaptureOptions } from '../volume/highQualityCapture';
import type {
  LookComparisonCaptureInput,
  LookComparisonCaptureResult,
} from '../volume/lookComparisonCapture';
import type { LookImageCameraState, LookImageCanvasState } from '../diagnostics/lookImageComparison';
import type {
  CaptureGpuPassProfileOptions,
  GpuPassProfileReport,
} from '../diagnostics/gpuPassProfiler';
import type {
  InteractionStrokeV1,
  VolumeInteractionHit,
} from '../interactions/interactionStroke';
import type {
  QueueInteractionStrokeOutcome,
  VolumeInteractionCapsuleState,
} from '../volume/engine/volumeInteractionOps';

interface VolumeFireViewportProps {
  controls: VolumeControls;
  backgroundColor: string;
  quality: VolumeQuality;
  resetToken: number;
  captureToken: number;
  emitterCommand: VolumeEmitterCommand;
  initialSceneSnapshot?: VolumeSceneSessionSnapshot | null;
  onInitialSceneRestored?: (error?: Error, receipt?: SceneRestoreReceipt) => void;
  onStatus: (status: RuntimeStatus) => void;
  onMetrics: (metrics: VolumeMetrics) => void;
  onEmitterInfo: (info: VolumeEmitterSceneInfo) => void;
  onEmitterTransformStart?: (emitterId: string) => void;
  onPreferLowQuality?: () => void;
  allowFallbackLowQuality?: boolean;
}

function limitedMachineHint(quality: VolumeQuality): string {
  return quality === 'low' ? '' : ' Sur une machine limitée, passez Qualité → Économe.';
}

export interface VolumeFireViewportHandle {
  prepareChallenge:(id:import('../challenges/challengeModel').ChallengeId)=>boolean;
  beginChallenge:()=>boolean;
  getChallengeState:()=>import('../challenges/challengeModel').ChallengeRun|null|undefined;
  getFireAudioActivity:()=>import('../audio/fireAudio').FireAudioActivity|null;
  setFlameOptions: (options: Partial<import('../volume/engine/volumeFlameOps').FlameRuntimeOptions>) => import('../volume/engine/volumeFlameOps').FlameRuntimeOptions | null;
  setFlameRenderOptions: (options: Partial<import('../volume/flameOptics').FlameRenderOptions>) => import('../volume/flameOptics').FlameRenderOptions | null;
  getFlameRenderState: () => { options: import('../volume/flameOptics').FlameRenderOptions; fieldAvailable: boolean; active: boolean } | null;
  setFlameDebugView: (view: 'flame' | 'vorticity' | null) => boolean;
  setFlameDiagnosticRanges: (ranges: {flame?: number; vorticity?: number}) => boolean;
  isReady: () => boolean;
  /** Explicit browser video capture; no access to simulation textures. */
  getRecordingCanvas: () => HTMLCanvasElement | null;
  prepareMatchSource: () => Promise<boolean>;
  prepareBreathInteraction:()=>Promise<boolean>;
  prepareBurstInteraction:()=>Promise<boolean>;
  burstAvailability:(id:string)=>import('../volume/engine/volumeBurstOps').BurstAvailability;
  pickBreathTarget:(x:number,y:number,anchor?:readonly [number,number,number])=>VolumeInteractionHit|null;
  queueBreathImpulse:(input:BreathImpulseRequest)=>BreathOutcome;
  queueSelectionBreath:(settings:import('../interactions/interactionStroke').VolumeInteractionSettings)=>BreathOutcome;
  getMatchPlaneBounds: () => {minimum:number; maximum:number; initial:number} | null;
  pickMatchPlane: (clientX:number,clientY:number,height:number) => VolumeInteractionHit | null;
  setMatchSource: (point:readonly [number,number,number] | null,radius?:number) => boolean;
  pickInteractionTarget: (clientX: number, clientY: number) => VolumeInteractionHit | null;
  projectInteractionPreview: (hit: VolumeInteractionHit, radius: number) => import('../interactions/interactionPreview').InteractionPreviewProjection | null;
  getInteractionSelectionPoint: (emitterId: string, radius: number) => readonly [number, number, number] | null;
  getInteractionCapsuleState: () => VolumeInteractionCapsuleState | null;
  setInteractiveMaterialsEnabled: (enabled: boolean) => VolumeInteractionCapsuleState | null;
  prepareInteractiveMaterials: () => Promise<VolumeInteractionCapsuleState | null>;
  queueInteractionStroke: (
    stroke: InteractionStrokeV1,
  ) => (VolumeInteractionCapsuleState & { outcome: QueueInteractionStrokeOutcome }) | null;
  releaseInteractionSustain: (options?: { immediate?: boolean }) => VolumeInteractionCapsuleState | null;
  captureGpuPassProfile: (options?: CaptureGpuPassProfileOptions) => Promise<GpuPassProfileReport>;
  captureHighQualityFrame: (options?: HighQualityCaptureOptions) => Promise<string>;
  captureHighQualityFrameBlob: (options?: HighQualityCaptureOptions) => Promise<{
    blob: Blob;
    fileName: string;
    options: SanitizedHighQualityCaptureOptions;
  }>;
  captureLookComparisonBlobPair: (
    input: Omit<LookComparisonCaptureInput, 'host'>,
  ) => Promise<LookComparisonCaptureResult>;
  getLookComparisonView: () => {
    canvas: LookImageCanvasState;
    camera: LookImageCameraState;
    collisionStatus: VolumeCollisionStatus;
    simulationTime: number;
  } | null;
  resetCameraPose: () => boolean;
  panCameraByViewportDelta: (
    deltaX: number,
    deltaY: number,
    viewportHeight: number,
  ) => boolean;
  getCameraPose: () => {
    position: readonly [number, number, number];
    target: readonly [number, number, number];
    fov: number;
    freeFly: boolean;
  } | null;
  applyCameraPose: (pose: {
    position: readonly [number, number, number];
    target: readonly [number, number, number];
    fov: number;
    freeFly: boolean;
  }) => boolean;
  setEmitterWorldTransform: (input?: {
    emitterId?: string | null;
    position?: readonly [number, number, number];
    scale?: readonly [number, number, number];
    quaternion?: readonly [number, number, number, number];
  }) => boolean;
  toggleCameraFreeFly: () => boolean;
  setCameraFreeFly: (enabled: boolean) => boolean;
  isCameraFreeFly: () => boolean;
  downloadDeterministicFlipbook: (options?: DeterministicBakeOptions) => Promise<{
    fileName: string;
    sidecarFileName: string;
    sidecar: DeterministicBakeSidecar | PngSequenceManifest;
    sequenceManifest?: PngSequenceManifest;
  }>;
  downloadSceneConfiguration: () => Promise<{ jsonFileName: string; bundleFileName: string; sourcePolicy: string }>;
  /** CPU logical state only, including finite material reserves; never reads GPU fields. */
  getLogicalSceneDocument: () => VolumeSceneDocument | null;
  captureSceneSnapshot: (options?: {
    includeFields?: boolean;
    fieldMigrationMode?: VolumeFieldMigrationMode;
  }) => Promise<VolumeSceneSessionSnapshot>;
  restoreSceneSnapshot: (snapshot: VolumeSceneSessionSnapshot) => Promise<VolumeEmitterSceneInfo>;
  getSceneRestoreReceipt: () => SceneRestoreReceipt | null;
  createDefaultScene: (controls: VolumeControls) => VolumeEmitterSceneInfo;
  /**
   * Force static collisions ON and rebuild the solid field (agent diagnostics).
   * Does not restore previous controls — caller owns React control state.
   */
  prepareStaticCollisionDiagnostics: (options?: {
    warmupSeconds?: number;
    enableEmission?: boolean;
  }) => Promise<{
    collisionStatus: string;
    solidVoxelCount: number;
    collisionRevision: number;
    simulatedSeconds: number;
    warmupSeconds: number;
    emissionEnabled: boolean;
  }>;
  getCollisionCacheStatus: () => Record<string, unknown>;
  setFaceApertureMode: (
    mode: VolumeControls['collisionFaceApertureMode'],
  ) => Promise<{
    collisionStatus: string;
    solidVoxelCount: number;
    collisionRevision: number;
    faceApertureRequestedMode: string;
    faceApertureActiveMode: string;
    faceApertureMethod: string | null;
    faceApertureFallbackApplied: boolean;
    faceApertureFallbackReason: string | null;
  }>;
  rebuildCollisionForRigidReference: (options?: {
    reason?: string;
  }) => Promise<Record<string, unknown>>;
  runCollisionValidation: (options?: {
    rebuildIterations?: number;
    coldCache?: boolean;
  }) => Promise<VolumeCollisionValidationReport>;
  runGeometricApertureReference: () => Promise<GeometricApertureReferenceReport>;
  getLatestGeometricApertureReferenceReport: () => GeometricApertureReferenceReport | null;
  runSmallCellConservationStudy: (
    options?: SmallCellStudyOptions & { grid?: 'collision' | 'fluid-resampled' },
  ) => Promise<VolumeSmallCellStudyReport>;
  getLatestSmallCellStudyReport: () => VolumeSmallCellStudyReport | null;
  runSmallCellGpuRhsDiagnostic: () => Promise<VolumeSmallCellGpuRhsDiagnosticReport>;
  getLatestSmallCellGpuRhsDiagnosticReport: () => VolumeSmallCellGpuRhsDiagnosticReport | null;
  runSmallCellOwnershipCsrDiagnostic: () => Promise<import('../volume/smallCellOwnershipRhsDiagnostics').SmallCellOwnershipCsrDiagnosticReport>;
  runPressureConvergenceDiagnostic: (
    iterationCounts?: readonly number[],
  ) => Promise<VolumePressureConvergenceDiagnosticReport>;
  getLatestPressureConvergenceDiagnosticReport: () => VolumePressureConvergenceDiagnosticReport | null;
  runRigidMotionBoundaryDiagnostic: () => Promise<VolumeRigidMotionBoundaryDiagnosticReport>;
  getLatestRigidMotionBoundaryDiagnosticReport: () => VolumeRigidMotionBoundaryDiagnosticReport | null;
  runRigidMotionCampaign: (
    options?: Partial<RigidMotionCampaignOptions>,
  ) => Promise<RigidMotionCampaignArtifact>;
  runApertureCalibration: (
    options?: Partial<VolumeApertureCalibrationOptions>,
  ) => Promise<VolumeApertureCalibrationArtifact>;
  runBrowserBaseline: (
    options: Partial<VolumeBrowserBaselineOptions>,
  ) => Promise<VolumeBrowserBaselineArtifact>;
}

function useVolumeFireRuntime({
  controls,
  backgroundColor,
  quality,
  resetToken,
  captureToken,
  emitterCommand,
  initialSceneSnapshot,
  onStatus,
  onMetrics,
  onEmitterInfo,
  onEmitterTransformStart,
  onInitialSceneRestored,
  onPreferLowQuality,
  allowFallbackLowQuality = false,
}: VolumeFireViewportProps,
  forwardedRef: ForwardedRef<VolumeFireViewportHandle>,
  notifyInitialization: (message: string) => void,
  notifyRendered: (quality: VolumeQuality) => void,
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controlsRef = useRef(controls);
  const backgroundColorRef = useRef(backgroundColor);
  const statusRef = useRef(onStatus);
  const metricsRef = useRef(onMetrics);
  const emitterInfoRef = useRef(onEmitterInfo);
  const emitterTransformStartRef = useRef(onEmitterTransformStart);
  const emitterCommandRef = useRef(emitterCommand);
  const initialSceneSnapshotRef = useRef(initialSceneSnapshot ?? null);
  const initialSceneRestoredRef = useRef(onInitialSceneRestored);
  const sceneRestoreReceiptRef = useRef<SceneRestoreReceipt | null>(null);
  const preferLowQualityRef = useRef(onPreferLowQuality);
  const allowFallbackLowQualityRef = useRef(allowFallbackLowQuality);
  const engineRef = useRef<VolumeFireEngine | null>(null);
  const appliedCommandIdRef = useRef(0);
  const runtimeIssueRef = useRef<string[]>([]);
  const browserBaselinePromiseRef = useRef<Promise<VolumeBrowserBaselineArtifact> | null>(null);
  const apertureCalibrationPromiseRef = useRef<Promise<VolumeApertureCalibrationArtifact> | null>(null);
  const rigidMotionCampaignPromiseRef = useRef<Promise<RigidMotionCampaignArtifact> | null>(null);

  useEffect(() => { controlsRef.current = controls; }, [controls]);
  useEffect(() => {
    backgroundColorRef.current = backgroundColor;
    engineRef.current?.setViewportBackgroundColor(backgroundColor);
  }, [backgroundColor]);
  useEffect(() => { statusRef.current = onStatus; }, [onStatus]);
  useEffect(() => { metricsRef.current = onMetrics; }, [onMetrics]);
  useEffect(() => { emitterInfoRef.current = onEmitterInfo; }, [onEmitterInfo]);
  useEffect(() => { emitterTransformStartRef.current = onEmitterTransformStart; }, [onEmitterTransformStart]);
  useEffect(() => { emitterCommandRef.current = emitterCommand; }, [emitterCommand]);
  useEffect(() => {
    initialSceneSnapshotRef.current = initialSceneSnapshot ?? null;
  }, [initialSceneSnapshot]);
  useEffect(() => { initialSceneRestoredRef.current = onInitialSceneRestored; }, [onInitialSceneRestored]);
  useEffect(() => { preferLowQualityRef.current = onPreferLowQuality; }, [onPreferLowQuality]);
  useEffect(() => { allowFallbackLowQualityRef.current = allowFallbackLowQuality; }, [allowFallbackLowQuality]);

  useImperativeHandle(forwardedRef, (): VolumeFireViewportHandle => ({
    prepareChallenge:id=>engineRef.current?.prepareChallenge(id)??false,
    beginChallenge:()=>engineRef.current?.beginChallenge()??false,
    getChallengeState:()=>engineRef.current?.getChallengeState(),
    getFireAudioActivity:()=>{
      const engine=engineRef.current;
      if(!engine||engine.disposed||engine.gpuDeviceLost||engine.bakeCaptureInProgress||engine.snapshotCaptureInProgress||rigidMotionCampaignPromiseRef.current)return null;
      return readFireAudioActivity(engine);
    },
    isReady: () => engineRef.current !== null,
    getRecordingCanvas: () => engineRef.current ? canvasRef.current : null,
    prepareMatchSource: async () => await engineRef.current?.prepareMatchSource() ?? false,
    prepareBreathInteraction:async()=>{
      const engine=engineRef.current;if(!engine)return false;
      const ready=await engine.prepareBreathInteraction();return engineRef.current===engine&&ready;
    },
    pickBreathTarget:(x,y,anchor)=>engineRef.current?.pickBreathTarget(x,y,anchor)??null,
    prepareBurstInteraction:async()=>{
      const engine=engineRef.current;if(!engine)return false;const ready=await engine.prepareBurstInteraction();return engineRef.current===engine&&ready;
    },
    burstAvailability:id=>engineRef.current?.burstAvailability(id)??'unavailable',
    queueBreathImpulse:input=>engineRef.current?.queueBreathImpulse(input)??'unavailable',
    queueSelectionBreath:settings=>engineRef.current?.queueSelectionBreath(settings)??'unavailable',
    getMatchPlaneBounds: () => engineRef.current?.getMatchPlaneBounds() ?? null,
    pickMatchPlane: (x,y,height) => engineRef.current?.pickMatchPlane(x,y,height) ?? null,
    setMatchSource: (point,radius) => engineRef.current?.setMatchSource(point,radius) ?? false,
    setFlameOptions: options => engineRef.current?.setFlameOptions(options) ?? null,
    setFlameRenderOptions: options => engineRef.current?.setFlameRenderOptions(options) ?? null,
    getFlameRenderState: () => engineRef.current?.getFlameRenderState() ?? null,
    setFlameDebugView: view => {
      if (!engineRef.current) return false;
      engineRef.current.setFlameDebugView(view); return true;
    },
    setFlameDiagnosticRanges: ranges => {
      if (!engineRef.current) return false;
      engineRef.current.setFlameDiagnosticRanges(ranges); return true;
    },
    pickInteractionTarget: (clientX, clientY) => {
      const hit = engineRef.current?.pickInteractionTarget?.(clientX, clientY);
      if (!hit) return null;
      const emitterId = hit.emitterId?.trim();
      return {
        ...(emitterId ? { emitterId } : {}),
        ...(hit.targetLabel ? { targetLabel: hit.targetLabel } : {}),
        point: [Number(hit.point[0]), Number(hit.point[1]), Number(hit.point[2])],
        normal: [Number(hit.normal[0]), Number(hit.normal[1]), Number(hit.normal[2])],
        direction: [
          Number(hit.direction?.[0] ?? 0),
          Number(hit.direction?.[1] ?? 1),
          Number(hit.direction?.[2] ?? 0),
        ],
        origin: [
          Number(hit.origin?.[0] ?? hit.point[0]),
          Number(hit.origin?.[1] ?? hit.point[1]),
          Number(hit.origin?.[2] ?? hit.point[2]),
        ],
        simulationTime: Math.max(0, Number(hit.simulationTime) || 0),
        surface: hit.surface === 'floor' || hit.surface === 'volume' ? hit.surface : 'emitter',
      };
    },
    projectInteractionPreview: (hit, radius) => engineRef.current?.projectInteractionPreview(hit, radius) ?? null,
    getInteractionSelectionPoint: (emitterId, radius) => engineRef.current?.getInteractionSelectionPoint(emitterId, radius) ?? null,
    getInteractionCapsuleState: () => (
      engineRef.current?.getInteractionCapsuleState() ?? null
    ),
    setInteractiveMaterialsEnabled: (enabled) => (
      engineRef.current?.setInteractiveMaterialsEnabled(enabled) ?? null
    ),
    prepareInteractiveMaterials: async () => (
      await engineRef.current?.prepareInteractiveMaterials() ?? null
    ),
    queueInteractionStroke: (stroke) => (
      engineRef.current?.queueInteractionStroke(stroke) ?? null
    ),
    releaseInteractionSustain: (options) => (
      engineRef.current?.releaseInteractionSustain(options) ?? null
    ),
    captureGpuPassProfile: async (options) => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt pour le profilage GPU.');
      return await engine.captureGpuPassProfile(options) as GpuPassProfileReport;
    },
    captureHighQualityFrame: async (options) => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt pour la capture HQ.');
      return await engine.captureHighQualityFrame(controlsRef.current, options);
    },
    captureHighQualityFrameBlob: async (options) => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt pour la capture HQ.');
      const artifact = await engine.captureHighQualityFrameBlob(controlsRef.current, options);
      if (!(artifact.blob instanceof Blob)) {
        throw new Error('La capture HQ n’a pas produit de Blob PNG.');
      }
      return {
        blob: artifact.blob,
        fileName: String(artifact.fileName),
        options: artifact.options,
      };
    },
    captureLookComparisonBlobPair: async (input) => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt pour la comparaison A/B.');
      return await engine.captureLookComparisonBlobPair(input);
    },
    getLookComparisonView: () => {
      const view = engineRef.current?.getLookComparisonView?.();
      if (!view) return null;
      return {
        canvas: {
          width: Number(view.canvas.width),
          height: Number(view.canvas.height),
          devicePixelRatio: Number(view.canvas.devicePixelRatio),
        },
        camera: {
          position: [
            Number(view.camera.position[0]),
            Number(view.camera.position[1]),
            Number(view.camera.position[2]),
          ],
          target: [
            Number(view.camera.target[0]),
            Number(view.camera.target[1]),
            Number(view.camera.target[2]),
          ],
          projection: view.camera.projection === 'orthographic' ? 'orthographic' : 'perspective',
          fovOrSize: Number(view.camera.fovOrSize),
          near: Number(view.camera.near),
          far: Number(view.camera.far),
        },
        collisionStatus: view.collisionStatus,
        simulationTime: Number(view.simulationTime) || 0,
      };
    },
    resetCameraPose: () => {
      const engine = engineRef.current;
      if (!engine) return false;
      return Boolean(engine.resetCameraPose?.());
    },
    panCameraByViewportDelta: (deltaX, deltaY, viewportHeight) => {
      const engine = engineRef.current;
      if (!engine) return false;
      return Boolean(engine.panCameraByViewportDelta?.(deltaX, deltaY, viewportHeight));
    },
    getCameraPose: () => {
      const pose = engineRef.current?.getCameraPose?.();
      if (!pose) return null;
      return {
        position: [Number(pose.position[0]), Number(pose.position[1]), Number(pose.position[2])] as const,
        target: [Number(pose.target[0]), Number(pose.target[1]), Number(pose.target[2])] as const,
        fov: Number(pose.fov),
        freeFly: pose.freeFly === true,
      };
    },
    applyCameraPose: (pose) => {
      const engine = engineRef.current;
      if (!engine) return false;
      return Boolean(engine.applyCameraPose?.(pose));
    },
    setEmitterWorldTransform: (input) => {
      const engine = engineRef.current;
      if (!engine) return false;
      return Boolean(engine.setEmitterWorldTransform?.(input));
    },
    toggleCameraFreeFly: () => {
      const engine = engineRef.current;
      if (!engine) return false;
      return Boolean(engine.toggleCameraFreeFly?.());
    },
    setCameraFreeFly: (enabled) => {
      const engine = engineRef.current;
      if (!engine) return false;
      return Boolean(engine.setCameraFreeFly?.(enabled));
    },
    isCameraFreeFly: () => {
      const engine = engineRef.current;
      if (!engine) return false;
      return Boolean(engine.isCameraFreeFly?.());
    },
    downloadDeterministicFlipbook: async (options = {}) => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt pour le bake flipbook.');
      return engine.downloadDeterministicFlipbook(options);
    },
    downloadSceneConfiguration: async () => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas prêt à exporter une configuration.');
      return engine.downloadSceneConfiguration();
    },
    getLogicalSceneDocument: () => {
      const engine = engineRef.current;
      return engine && !engine.disposed ? engine.createSceneDocument() : null;
    },
    captureSceneSnapshot: async (options = {}) => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt à sérialiser la scène.');
      return engine.exportSceneSessionSnapshot(options) as Promise<VolumeSceneSessionSnapshot>;
    },
    restoreSceneSnapshot: async (snapshot: VolumeSceneSessionSnapshot) => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt à restaurer une scène.');
      sceneRestoreReceiptRef.current = null;
      controlsRef.current = snapshot.document.controls;
      engine.applyControls(snapshot.document.controls, true);
      const info = await engine.restoreSceneSessionSnapshot(snapshot, {
        replaceExisting: true,
        restoreFields: true,
        announce: true,
      }) as unknown as VolumeEmitterSceneInfo;
      if (engineRef.current !== engine) throw new Error('Restauration interrompue pendant un changement de moteur.');
      sceneRestoreReceiptRef.current = engine.getSceneRestoreReceipt();
      return info;
    },
    getSceneRestoreReceipt: () => sceneRestoreReceiptRef.current,
    createDefaultScene: (controls) => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt à créer une scène.');
      // React's state commit comes later; seed the source from these controls now.
      engine.applyControls(controls);
      engine.clearEmitterScene();
      const scene = engine.addGroundFlameEmitter({
        select: true,
        announce: true,
      }) as unknown as VolumeEmitterSceneInfo;
      if (typeof engine.igniteAllEmitters === 'function') {
        engine.igniteAllEmitters();
      }
      engine.resetCameraPose();
      return typeof engine.getEmitterSceneInfo === 'function'
        ? engine.getEmitterSceneInfo() as unknown as VolumeEmitterSceneInfo
        : scene;
    },
    prepareStaticCollisionDiagnostics: async (options = {}) => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt pour les diagnostics collision.');
      const warmupSeconds = Math.max(0, Number(options.warmupSeconds ?? 0));
      const enableEmission = options.enableEmission !== false;
      const nextControls: VolumeControls = {
        ...controlsRef.current,
        collisionsEnabled: true,
        collisionMotionMode: 'static',
        autoRotateEmitter: false,
        paused: false,
        emissionEnabled: enableEmission ? true : controlsRef.current.emissionEnabled,
        simulationSpeed: Math.max(controlsRef.current.simulationSpeed ?? 1, 1),
        // Keep some source strength so pressure/RHS see non-zero content.
        smokeDensity: Math.max(controlsRef.current.smokeDensity ?? 0, 4),
        temperature: Math.max(controlsRef.current.temperature ?? 0, 4),
        surfaceEmissionRate: Math.max(controlsRef.current.surfaceEmissionRate ?? 0, 0.35),
      };
      controlsRef.current = nextControls;
      engine.applyControls(nextControls, true);
      const metrics = await engine.rebuildCollisionField({ force: true }) as {
        solidVoxelCount?: number;
        collisionRevision?: number;
      } | null;
      if (!metrics) {
        throw new Error('Échec de la reconstruction du champ collision pour diagnostics.');
      }
      const solidVoxelCount = Number(metrics.solidVoxelCount ?? 0);
      if (!Number.isFinite(solidVoxelCount) || solidVoxelCount <= 0) {
        throw new Error(
          'Rebuild collision terminé sans voxels solides exploitables pour les diagnostics.',
        );
      }
      // Ensure at least one active emitter so surface emission feeds the RHS.
      if (enableEmission && typeof engine.igniteAllEmitters === 'function') {
        engine.igniteAllEmitters();
      }
      let simulatedSeconds = 0;
      if (warmupSeconds > 0) {
        // Advance by simulated time (not wall clock) so RHS/pressure see fluid activity.
        simulatedSeconds = await engine.waitForSimulationAdvance(warmupSeconds, {
          timeoutMs: Math.max(30_000, warmupSeconds * 20_000),
        }) as number;
      }
      // Pause after warmup so the animation loop cannot re-project before the
      // diagnostics run (they seed unprojected velocity themselves).
      nextControls.paused = true;
      nextControls.collisionsEnabled = true;
      nextControls.collisionMotionMode = 'static';
      controlsRef.current = nextControls;
      engine.applyControls(nextControls, true);
      // applyControls may mark collision dirty (control-path side effects).
      // Re-arm a ready field before returning so callers see a consistent status.
      let readyMetrics = metrics;
      const statusAfterPause = engine.getCollisionCacheStatus?.() as {
        collisionStatus?: string;
      } | undefined;
      if (statusAfterPause?.collisionStatus && statusAfterPause.collisionStatus !== 'ready') {
        const rebuilt = await engine.rebuildCollisionField({ force: true }) as {
          solidVoxelCount?: number;
          collisionRevision?: number;
        } | null;
        if (rebuilt) readyMetrics = rebuilt;
      }
      const scene = engine.getEmitterSceneInfo?.() as {
        activeEmitterCount?: number;
        allocatedSamples?: number;
      } | undefined;
      const cache = engine.getCollisionCacheStatus?.() as {
        collisionStatus?: string;
        collisionRevision?: number;
      } | undefined;
      return {
        collisionStatus: cache?.collisionStatus ?? 'ready',
        solidVoxelCount: Number(readyMetrics.solidVoxelCount ?? solidVoxelCount),
        collisionRevision: Number(
          cache?.collisionRevision ?? readyMetrics.collisionRevision ?? 0,
        ),
        simulatedSeconds: Number(simulatedSeconds) || 0,
        warmupSeconds,
        emissionEnabled: Boolean(nextControls.emissionEnabled),
        activeEmitterCount: Number(scene?.activeEmitterCount ?? 0),
        allocatedSamples: Number(scene?.allocatedSamples ?? 0),
        pausedForDiagnostics: true,
      };
    },
    getCollisionCacheStatus: () => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt pour le statut cache collision.');
      return engine.getCollisionCacheStatus() as Record<string, unknown>;
    },
    setFaceApertureMode: async (mode: VolumeControls['collisionFaceApertureMode']) => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt pour changer le mode d’aperture.');
      const allowed = mode === 'sdf'
        || mode === 'geometric-supersampled'
        || mode === 'geometric-contour'
        || mode === 'geometric-cutcell';
      if (!allowed) {
        throw new Error(`Mode d’aperture inconnu: ${String(mode)}`);
      }
      const nextControls: VolumeControls = {
        ...controlsRef.current,
        collisionsEnabled: true,
        collisionFaceApertureMode: mode,
        collisionFaceApertureSupersample:
          mode === 'geometric-supersampled' ? 2 : mode === 'geometric-contour' ? 8 : 1,
      };
      controlsRef.current = nextControls;
      engine.applyControls(nextControls, true);
      const metrics = await engine.rebuildCollisionField({ force: true }) as {
        solidVoxelCount?: number;
        collisionRevision?: number;
        faceApertureRequestedMode?: string;
        faceApertureMode?: string;
        faceApertureMethod?: string;
        faceApertureFallbackApplied?: boolean;
        faceApertureFallbackReason?: string | null;
      } | null;
      if (!metrics) {
        throw new Error(`Rebuild collision échoué pour aperture=${mode}.`);
      }
      const cache = engine.getCollisionCacheStatus() as {
        collisionStatus?: string;
      };
      if (cache.collisionStatus && cache.collisionStatus !== 'ready') {
        throw new Error(
          `Collision non prête après setFaceApertureMode=${mode} (status=${cache.collisionStatus}).`,
        );
      }
      return {
        collisionStatus: cache.collisionStatus ?? 'ready',
        solidVoxelCount: Number(metrics.solidVoxelCount ?? 0),
        collisionRevision: Number(metrics.collisionRevision ?? 0),
        faceApertureRequestedMode: metrics.faceApertureRequestedMode ?? mode,
        faceApertureActiveMode: metrics.faceApertureMode ?? mode,
        faceApertureMethod: metrics.faceApertureMethod ?? null,
        faceApertureFallbackApplied: Boolean(metrics.faceApertureFallbackApplied),
        faceApertureFallbackReason: metrics.faceApertureFallbackReason ?? null,
      };
    },
    rebuildCollisionForRigidReference: async (options = {}) => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt pour un rebuild collision.');
      return await engine.rebuildCollisionForRigidReference(options) as Record<string, unknown>;
    },
    runCollisionValidation: async (options = {}) => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt à valider les collisions.');
      return await engine.runCollisionValidationSuite(options) as VolumeCollisionValidationReport;
    },
    runSmallCellConservationStudy: async (options = {}) => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt pour l’étude petites cellules.');
      return await engine.runSmallCellConservationStudy(options) as VolumeSmallCellStudyReport;
    },
    getLatestSmallCellStudyReport: () => {
      const engine = engineRef.current;
      return engine
        ? engine.getLatestSmallCellStudyReport() as VolumeSmallCellStudyReport | null
        : null;
    },
    runSmallCellGpuRhsDiagnostic: async () => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt pour valider le RHS GPU.');
      return await engine.runSmallCellGpuRhsDiagnostic() as VolumeSmallCellGpuRhsDiagnosticReport;
    },
    runSmallCellOwnershipCsrDiagnostic: async () => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt pour le diagnostic ownership CSR.');
      return await engine.runSmallCellOwnershipCsrDiagnostic();
    },
    getLatestSmallCellGpuRhsDiagnosticReport: () => {
      const engine = engineRef.current;
      return engine
        ? engine.getLatestSmallCellGpuRhsDiagnosticReport() as VolumeSmallCellGpuRhsDiagnosticReport | null
        : null;
    },
    runPressureConvergenceDiagnostic: async (iterationCounts?: readonly number[]) => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt pour balayer la convergence de pression.');
      return await engine.runPressureConvergenceDiagnostic(iterationCounts) as VolumePressureConvergenceDiagnosticReport;
    },
    getLatestPressureConvergenceDiagnosticReport: () => {
      const engine = engineRef.current;
      return engine
        ? engine.getLatestPressureConvergenceDiagnosticReport() as VolumePressureConvergenceDiagnosticReport | null
        : null;
    },
    runRigidMotionBoundaryDiagnostic: async () => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt pour mesurer la paroi mobile.');
      return await engine.measureRigidMotionBoundaryDiagnostics() as VolumeRigidMotionBoundaryDiagnosticReport;
    },
    getLatestRigidMotionBoundaryDiagnosticReport: () => {
      const engine = engineRef.current;
      return engine
        ? engine.getLatestRigidMotionBoundaryDiagnosticReport() as VolumeRigidMotionBoundaryDiagnosticReport | null
        : null;
    },
    runRigidMotionCampaign: async (requestedOptions = {}) => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt pour une campagne de mouvement rigide.');
      if (rigidMotionCampaignPromiseRef.current) return rigidMotionCampaignPromiseRef.current;
      const {
        createRigidMotionCampaignReport,
        createRigidMotionCampaignRuntimeControls,
        sanitizeRigidMotionCampaignOptions,
      } = await import('../volume/rigidMotionValidationCampaign');
      const normalizedOptions = sanitizeRigidMotionCampaignOptions(requestedOptions);
      const campaignPromise = (async (): Promise<RigidMotionCampaignArtifact> => {
        const originalControls = { ...controlsRef.current };
        let originalSnapshot: VolumeSceneSessionSnapshot | null = null;
        let effectiveOptions = { ...normalizedOptions };
        let core = null;
        let captureSha256: string | null = null;
        const restoration = {
          attempted: false,
          succeeded: false,
          preservedFieldsRequested: normalizedOptions.preserveSceneFields,
          message: 'Restauration non commencée.',
        };

        try {
          try {
            originalSnapshot = await engine.exportSceneSessionSnapshot({
              includeFields: normalizedOptions.preserveSceneFields,
              fieldMigrationMode: 'stretch',
            }) as VolumeSceneSessionSnapshot;
          } catch (error) {
            if (!normalizedOptions.preserveSceneFields) throw error;
            originalSnapshot = await engine.exportSceneSessionSnapshot({
              includeFields: false,
              fieldMigrationMode: 'reset',
            }) as VolumeSceneSessionSnapshot;
            effectiveOptions = { ...normalizedOptions, preserveSceneFields: false };
          }
          if (engineRef.current !== engine) {
            throw new Error('Le backend Volume3D a été remplacé pendant la préparation de la campagne rigide.');
          }
          const scene = engine.getEmitterSceneInfo() as unknown as VolumeEmitterSceneInfo;
          if (!scene.selectedEmitterId) {
            throw new Error('Sélectionnez un émetteur avant de lancer la campagne rigide.');
          }
          const campaignControls = createRigidMotionCampaignRuntimeControls(
            originalControls,
            effectiveOptions.runtimeProfile,
          );
          controlsRef.current = campaignControls;
          engine.applyControls(campaignControls, true);
          statusRef.current({
            phase: 'initializing',
            message:
              `Campagne rigide ${effectiveOptions.preset}`
              + ` · profil ${effectiveOptions.runtimeProfile}`
              + ' · construction du champ de référence…',
          });
          await engine.rebuildCollisionField({ force: true });
          if (engineRef.current !== engine) {
            throw new Error('Le backend Volume3D a été remplacé pendant la construction collision.');
          }
          if (effectiveOptions.resetFieldsBeforeRun) {
            engine.reset({ rewindTimeline: true });
          }
          if (effectiveOptions.warmupSeconds > 0) {
            statusRef.current({
              phase: 'initializing',
              message: `Campagne rigide ${effectiveOptions.preset} · warmup ${effectiveOptions.warmupSeconds.toFixed(1)} s…`,
            });
            await engine.waitForSimulationAdvance(effectiveOptions.warmupSeconds);
          }
          statusRef.current({
            phase: 'initializing',
            message: `Campagne rigide ${effectiveOptions.preset} · ${effectiveOptions.sampleCount} mesures relatives…`,
          });
          core = await engine.runRigidMotionTrajectoryCampaign(effectiveOptions);
          if (core.capture) captureSha256 = await sha256Hex(core.capture);
        } finally {
          restoration.attempted = originalSnapshot !== null;
          controlsRef.current = originalControls;
          try {
            engine.applyControls(originalControls, true);
            if (originalSnapshot) {
              const restored = await engine.restoreSceneSessionSnapshot(originalSnapshot, {
                replaceExisting: true,
                restoreFields: Boolean(originalSnapshot.fields),
                announce: false,
              }) as unknown as VolumeEmitterSceneInfo;
              emitterInfoRef.current(restored);
              restoration.succeeded = true;
              restoration.message = originalSnapshot.fields
                ? 'Scène et champs RGBA16F restaurés après la campagne rigide.'
                : 'Scène restaurée ; les champs n’avaient pas été préservés.';
            } else {
              restoration.message = 'Aucun snapshot initial n’a pu être créé.';
            }
          } catch (error) {
            restoration.succeeded = false;
            restoration.message = error instanceof Error
              ? `Échec de la restauration : ${error.message}`
              : 'Échec inconnu de la restauration.';
          }
        }

        if (!core) {
          throw new Error('La campagne rigide n’a produit aucun résultat exploitable.');
        }
        const report = createRigidMotionCampaignReport({
          core,
          captureSha256,
          restoration,
        });
        return {
          report,
          capture: core.capture,
          captureFileName: core.captureFileName,
        };
      })().finally(() => {
        rigidMotionCampaignPromiseRef.current = null;
      });
      rigidMotionCampaignPromiseRef.current = campaignPromise;
      return campaignPromise;
    },
    runGeometricApertureReference: async () => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt pour la référence géométrique.');
      return await engine.runGeometricApertureReference() as GeometricApertureReferenceReport;
    },
    getLatestGeometricApertureReferenceReport: () => {
      const engine = engineRef.current;
      return engine
        ? engine.getLatestGeometricApertureReferenceReport() as GeometricApertureReferenceReport | null
        : null;
    },
    runApertureCalibration: async (requestedOptions = {}) => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt pour la calibration des apertures.');
      if (apertureCalibrationPromiseRef.current) return apertureCalibrationPromiseRef.current;
      const {
        createVolumeApertureCalibrationControls,
        createVolumeApertureCalibrationReport,
        createVolumeApertureCalibrationSample,
        sanitizeVolumeApertureCalibrationOptions,
      } = await import('../diagnostics/apertureCalibration');
      const normalizedOptions = sanitizeVolumeApertureCalibrationOptions(requestedOptions);
      const calibrationPromise = (async (): Promise<VolumeApertureCalibrationArtifact> => {
        const startedAt = new Date().toISOString();
        const originalControls = { ...controlsRef.current };
        let originalSnapshot: VolumeSceneSessionSnapshot | null = null;
        let effectiveOptions = { ...normalizedOptions };
        const samples: VolumeApertureCalibrationSample[] = [];
        const errors: string[] = [];
        let finalMetrics = engine.getLatestMetricsSnapshot() as VolumeMetrics | null;
        const restoration = {
          attempted: false,
          succeeded: false,
          preservedFieldsRequested: normalizedOptions.preserveSceneFields,
          message: 'Restauration non commencée.',
        };

        try {
          try {
            originalSnapshot = await engine.exportSceneSessionSnapshot({
              includeFields: normalizedOptions.preserveSceneFields,
              fieldMigrationMode: 'stretch',
            }) as VolumeSceneSessionSnapshot;
          } catch (error) {
            if (!normalizedOptions.preserveSceneFields) throw error;
            originalSnapshot = await engine.exportSceneSessionSnapshot({
              includeFields: false,
              fieldMigrationMode: 'reset',
            }) as VolumeSceneSessionSnapshot;
            effectiveOptions = { ...normalizedOptions, preserveSceneFields: false };
          }
          if (engineRef.current !== engine) {
            throw new Error('Le backend Volume3D a été remplacé pendant la préparation du sweep.');
          }

          const calibrationControls = createVolumeApertureCalibrationControls(
            originalControls,
          );
          controlsRef.current = calibrationControls;
          engine.applyControls(calibrationControls, true);
          engine.clearEmitterScene({ announce: false });
          const fixtureScene = engine.addBuiltinCollisionFixture(effectiveOptions.fixture, {
            replace: false,
            announce: false,
          }) as unknown as VolumeEmitterSceneInfo;
          emitterInfoRef.current(fixtureScene);
          engine.applyControls(calibrationControls, true);
          engine.reset({ rewindTimeline: true });
          statusRef.current({
            phase: 'initializing',
            message: `Sweep apertures ${effectiveOptions.fixture} · construction du champ collision…`,
          });
          await engine.rebuildCollisionField({ force: true });
          if (engineRef.current !== engine) {
            throw new Error('Le backend Volume3D a été remplacé pendant la construction collision.');
          }

          for (let index = 0; index < effectiveOptions.minimumFluidFractions.length; index += 1) {
            const minimumFluidFraction = effectiveOptions.minimumFluidFractions[index];
            const sampleControls: VolumeControls = {
              ...calibrationControls,
              collisionMinimumFluidFraction: minimumFluidFraction,
            };
            controlsRef.current = sampleControls;
            engine.applyControls(sampleControls, true);
            engine.reset({ rewindTimeline: true });
            statusRef.current({
              phase: 'initializing',
              message: `Sweep apertures ${index + 1}/${effectiveOptions.minimumFluidFractions.length} · clamp ${(minimumFluidFraction * 100).toFixed(0)} % · warmup…`,
            });
            await engine.waitForSimulationAdvance(effectiveOptions.warmupSeconds);
            if (engineRef.current !== engine) {
              throw new Error('Le backend Volume3D a été remplacé pendant le warmup du sweep.');
            }
            const runtimeStart = engine.getLatestMetricsSnapshot() as VolumeMetrics | null;
            if (!runtimeStart) throw new Error('Aucune métrique runtime avant la fenêtre de sweep.');
            statusRef.current({
              phase: 'initializing',
              message: `Sweep apertures ${index + 1}/${effectiveOptions.minimumFluidFractions.length} · mesure ${effectiveOptions.soakSeconds.toFixed(1)} s…`,
            });
            const runtimeSamples = await engine.sampleRuntimeWindow(effectiveOptions.soakSeconds, {
              intervalMs: 250,
            });
            const runtimeEnd = engine.getLatestMetricsSnapshot() as VolumeMetrics | null;
            if (!runtimeEnd) throw new Error('Aucune métrique runtime après la fenêtre de sweep.');
            const boundary = await engine.measureCollisionBoundaryDiagnostics();
            const thresholdSummary = engine.summarizeCollisionApertureThreshold(
              minimumFluidFraction,
            );
            samples.push(createVolumeApertureCalibrationSample({
              minimumFluidFraction,
              boundary,
              runtimeSamples,
              runtimeStart,
              runtimeEnd,
              metrics: runtimeEnd,
              smallFluidCellCount: thresholdSummary.smallFluidCellCount,
              partialFluidCellCount: thresholdSummary.partialFluidCellCount,
            }));
            finalMetrics = runtimeEnd;
          }
        } catch (error) {
          errors.push(error instanceof Error
            ? error.message
            : 'Erreur inconnue pendant le sweep des apertures.');
          finalMetrics ??= engine.getLatestMetricsSnapshot() as VolumeMetrics | null;
        } finally {
          restoration.attempted = originalSnapshot !== null;
          controlsRef.current = originalControls;
          try {
            engine.applyControls(originalControls, true);
            if (originalSnapshot) {
              const restored = await engine.restoreSceneSessionSnapshot(originalSnapshot, {
                replaceExisting: true,
                restoreFields: Boolean(originalSnapshot.fields),
                announce: false,
              }) as unknown as VolumeEmitterSceneInfo;
              emitterInfoRef.current(restored);
              restoration.succeeded = true;
              restoration.message = originalSnapshot.fields
                ? 'Scène et champs RGBA16F restaurés après le sweep.'
                : 'Scène restaurée ; les champs n’avaient pas pu être préservés.';
            } else {
              restoration.message = 'Aucun snapshot initial n’a pu être créé.';
            }
          } catch (error) {
            restoration.succeeded = false;
            restoration.message = error instanceof Error
              ? `Échec de la restauration : ${error.message}`
              : 'Échec inconnu de la restauration.';
            errors.push(restoration.message);
          }
        }

        finalMetrics ??= engine.getLatestMetricsSnapshot() as VolumeMetrics | null;
        if (!finalMetrics) {
          throw new Error('Le sweep des apertures n’a produit aucune métrique exploitable.');
        }
        const report = createVolumeApertureCalibrationReport({
          quality,
          fixture: effectiveOptions.fixture,
          options: effectiveOptions,
          startedAt,
          finishedAt: new Date().toISOString(),
          samples,
          finalMetrics,
          controls: originalControls,
          restoration,
          errors,
        });
        return { report };
      })().finally(() => {
        apertureCalibrationPromiseRef.current = null;
      });
      apertureCalibrationPromiseRef.current = calibrationPromise;
      return calibrationPromise;
    },
    runBrowserBaseline: async (requestedOptions: Partial<VolumeBrowserBaselineOptions>) => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Volume3D n’est pas encore prêt pour la baseline navigateur.');
      if (browserBaselinePromiseRef.current) return browserBaselinePromiseRef.current;
      const {
        createVolumeBrowserBaselineReport,
        sanitizeVolumeBrowserBaselineOptions,
      } = await import('../diagnostics/browserBaseline');
      const normalizedOptions = sanitizeVolumeBrowserBaselineOptions(requestedOptions);
      const baselinePromise = (async (): Promise<VolumeBrowserBaselineArtifact> => {
        const startedAt = new Date().toISOString();
        const originalControls = { ...controlsRef.current };
        let originalSnapshot: VolumeSceneSessionSnapshot | null = null;
        let effectiveOptions = { ...normalizedOptions };
        let collision: VolumeCollisionValidationReport | null = null;
        let runtimeSamples: VolumeBrowserBaselineRuntimeSample[] = [];
        let fixtureMetrics = engine.getLatestMetricsSnapshot() as VolumeMetrics | null;
        let runtimeStart = fixtureMetrics ?? null;
        let runtimeEnd = fixtureMetrics ?? null;
        let capture: Blob | null = null;
        let captureFileName: string | null = null;
        let captureSha256: string | null = null;
        const errors: string[] = [];
        const restoration = {
          attempted: false,
          succeeded: false,
          preservedFieldsRequested: normalizedOptions.preserveSceneFields,
          message: 'Restauration non commencée.',
        };
        runtimeIssueRef.current = [];

        try {
          try {
            originalSnapshot = await engine.exportSceneSessionSnapshot({
              includeFields: normalizedOptions.preserveSceneFields,
              fieldMigrationMode: 'stretch',
            }) as VolumeSceneSessionSnapshot;
          } catch (error) {
            if (!normalizedOptions.preserveSceneFields) throw error;
            originalSnapshot = await engine.exportSceneSessionSnapshot({
              includeFields: false,
              fieldMigrationMode: 'reset',
            }) as VolumeSceneSessionSnapshot;
            effectiveOptions = { ...normalizedOptions, preserveSceneFields: false };
          }
          if (engineRef.current !== engine) {
            throw new Error('Le backend Volume3D a été remplacé pendant la préparation de la baseline.');
          }

          const baselineControls: VolumeControls = {
            ...originalControls,
            paused: false,
            emissionEnabled: true,
            simulationSpeed: 1,
            debugView: 'beauty',
            autoRotateEmitter: false,
            timelineEnabled: false,
            timelineClearEnabled: false,
            collisionsEnabled: true,
            collisionMotionMode: 'static',
            collisionSourceMode: 'all',
            collisionFillMode: 'closed',
            collisionClosingIterations: 0,
            collisionMinimumComponentVoxels: 0,
          };
          controlsRef.current = baselineControls;
          engine.applyControls(baselineControls, true);
          engine.clearEmitterScene({ announce: false });
          const fixtureScene = engine.addBuiltinCollisionFixture(effectiveOptions.fixture, {
            replace: false,
            announce: false,
          }) as unknown as VolumeEmitterSceneInfo;
          emitterInfoRef.current(fixtureScene);
          engine.applyControls(baselineControls, true);
          engine.reset({ rewindTimeline: true });
          statusRef.current({
            phase: 'initializing',
            message: `Baseline ${effectiveOptions.fixture} · construction du champ collision…`,
          });
          await engine.rebuildCollisionField({ force: true });
          if (engineRef.current !== engine) {
            throw new Error('Le backend Volume3D a été remplacé pendant la construction collision.');
          }
          statusRef.current({
            phase: 'initializing',
            message: `Baseline ${effectiveOptions.fixture} · warmup ${effectiveOptions.warmupSeconds.toFixed(1)} s simulées…`,
          });
          await engine.waitForSimulationAdvance(effectiveOptions.warmupSeconds);
          collision = await engine.runCollisionValidationSuite({
            rebuildIterations: effectiveOptions.rebuildIterations,
            coldCache: effectiveOptions.coldCache,
          }) as VolumeCollisionValidationReport;
          fixtureMetrics = engine.getLatestMetricsSnapshot() as VolumeMetrics | null;
          if (!fixtureMetrics) {
            throw new Error('Aucune métrique runtime n’est disponible après la validation collision.');
          }
          runtimeStart = fixtureMetrics;
          statusRef.current({
            phase: 'initializing',
            message: `Baseline ${effectiveOptions.fixture} · stabilité ${effectiveOptions.soakSeconds.toFixed(0)} s…`,
          });
          runtimeSamples = await engine.sampleRuntimeWindow(effectiveOptions.soakSeconds, {
            intervalMs: 250,
          });
          runtimeEnd = engine.getLatestMetricsSnapshot() as VolumeMetrics | null;
          if (!runtimeEnd) throw new Error('Aucune métrique finale n’est disponible.');
          const captureResult = await engine.captureFrameBlob(baselineControls);
          capture = captureResult.blob as Blob;
          captureSha256 = await sha256Hex(capture);
          const timestamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
          captureFileName = `flame-lab-baseline-${quality}-${effectiveOptions.fixture}-${timestamp}.png`;
        } catch (error) {
          errors.push(error instanceof Error ? error.message : 'Erreur inconnue pendant la baseline navigateur.');
          fixtureMetrics ??= engine.getLatestMetricsSnapshot() as VolumeMetrics | null;
          runtimeStart ??= fixtureMetrics;
          runtimeEnd ??= fixtureMetrics;
        } finally {
          restoration.attempted = originalSnapshot !== null;
          controlsRef.current = originalControls;
          try {
            engine.applyControls(originalControls, true);
            if (originalSnapshot) {
              const restored = await engine.restoreSceneSessionSnapshot(originalSnapshot, {
                replaceExisting: true,
                restoreFields: Boolean(originalSnapshot.fields),
                announce: false,
              }) as unknown as VolumeEmitterSceneInfo;
              emitterInfoRef.current(restored);
              restoration.succeeded = true;
              restoration.message = originalSnapshot.fields
                ? 'Scène et champs RGBA16F restaurés après la campagne.'
                : 'Scène restaurée ; les champs n’avaient pas pu être préservés.';
            } else {
              restoration.message = 'Aucun snapshot initial n’a pu être créé.';
            }
          } catch (error) {
            restoration.succeeded = false;
            restoration.message = error instanceof Error
              ? `Échec de la restauration : ${error.message}`
              : 'Échec inconnu de la restauration.';
            errors.push(restoration.message);
          }
        }

        const finalMetrics = runtimeEnd ?? fixtureMetrics ?? engine.getLatestMetricsSnapshot() as VolumeMetrics | null;
        const initialMetrics = runtimeStart ?? finalMetrics;
        const measuredFixtureMetrics = fixtureMetrics ?? finalMetrics;
        if (!finalMetrics || !initialMetrics || !measuredFixtureMetrics) {
          throw new Error('La baseline n’a produit aucune métrique exploitable.');
        }
        const finishedAt = new Date().toISOString();
        const report = createVolumeBrowserBaselineReport({
          quality,
          fixture: effectiveOptions.fixture,
          options: effectiveOptions,
          startedAt,
          finishedAt,
          collision,
          runtimeSamples,
          runtimeStart: initialMetrics,
          runtimeEnd: finalMetrics,
          fixtureMetrics: measuredFixtureMetrics,
          capture: {
            available: capture !== null,
            mimeType: capture?.type || null,
            byteLength: capture?.size ?? 0,
            sha256: captureSha256,
          },
          restoration,
          runtimeIssues: runtimeIssueRef.current,
          errors,
        });
        return { report, capture, captureFileName };
      })().finally(() => {
        browserBaselinePromiseRef.current = null;
      });
      browserBaselinePromiseRef.current = baselinePromise;
      return baselinePromise;
    },
  }), [quality]);

  const applyEmitterCommand = async (
    engine: VolumeFireEngine,
    command: VolumeEmitterCommand,
  ): Promise<void> => {
    if (command.kind === 'noop' || command.id <= appliedCommandIdRef.current) return;
    const commandId = command.id;
    // Claim the command before awaiting an import so a concurrent React effect
    // cannot execute the same command twice. Failed commands are intentionally
    // consumed; the UI reports the error and the user can issue a new command.
    appliedCommandIdRef.current = commandId;
    let next: VolumeEmitterSceneInfo | null = null;

    switch (command.kind) {
      case 'add-ground-flame':
        next = engine.addGroundFlameEmitter({
          select: true,
          announce: true,
        }) as unknown as VolumeEmitterSceneInfo;
        if (typeof engine.igniteAllEmitters === 'function') engine.igniteAllEmitters();
        next = typeof engine.getEmitterSceneInfo === 'function'
          ? engine.getEmitterSceneInfo() as unknown as VolumeEmitterSceneInfo
          : next;
        break;
      case 'add-teapot':
        next = engine.addTeapotEmitter({ select: true }) as unknown as VolumeEmitterSceneInfo;
        break;
      case 'add-primitive':
        next = engine.addPrimitiveEmitter(command.shape, {
          select: true,
          announce: true,
        }) as unknown as VolumeEmitterSceneInfo;
        break;
      case 'add-import':
        statusRef.current({
          phase: 'initializing',
          message: `Import et analyse de ${command.files.length} fichier(s) GLB/GLTF…`,
        });
        next = await engine.importEmitterFiles(command.files, { assetId: command.assetId }) as unknown as VolumeEmitterSceneInfo | null;
        break;
      case 'remove':
        next = engine.removeEmitter(command.emitterId) as unknown as VolumeEmitterSceneInfo;
        break;
      case 'duplicate':
        statusRef.current({
          phase: 'initializing',
          message: 'Duplication et reconstruction de l’émetteur…',
        });
        next = await engine.duplicateEmitter(command.emitterId) as unknown as VolumeEmitterSceneInfo;
        break;
      case 'rename':
        next = engine.renameEmitter(command.emitterId, command.name) as unknown as VolumeEmitterSceneInfo;
        break;
      case 'select':
        next = engine.selectEmitter(command.emitterId) as unknown as VolumeEmitterSceneInfo;
        break;
      case 'set-surfaces':
        next = engine.setEmitterSelection(command.emitterId, command.primitiveIds) as unknown as VolumeEmitterSceneInfo;
        break;
      case 'update-settings':
        next = engine.updateEmitterSettings(command.emitterId, command.patch) as unknown as VolumeEmitterSceneInfo;
        break;
      case 'update-material':
        next = engine.updateEmitterMaterial(command.emitterId, command.patch) as unknown as VolumeEmitterSceneInfo;
        break;
      case 'ignite':
        next = engine.igniteEmitter(command.emitterId) as unknown as VolumeEmitterSceneInfo;
        break;
      case 'burst':
        if(!await engine.prepareBurstInteraction())throw new Error('Le Boum n’a pas pu être préparé.');
        if(engineRef.current!==engine)return;
        next=engine.triggerBurst(command.emitterId) as unknown as VolumeEmitterSceneInfo;
        break;
      case 'extinguish':
        next = engine.extinguishEmitter(command.emitterId) as unknown as VolumeEmitterSceneInfo;
        break;
      case 'ignite-all':
        next = engine.igniteAllEmitters() as unknown as VolumeEmitterSceneInfo;
        break;
      case 'extinguish-all':
        next = engine.extinguishAllEmitters() as unknown as VolumeEmitterSceneInfo;
        break;
      case 'apply-template-all':
        next = engine.applyEmitterTemplateToAll(command.settings) as unknown as VolumeEmitterSceneInfo;
        break;
      case 'rewind-timeline':
        next = engine.rewindTimeline() as unknown as VolumeEmitterSceneInfo;
        break;
      default:
        break;
    }

    if (!next || engineRef.current !== engine) return;
    // Never move the monotonic command watermark backwards when an async
    // import completes after a newer, synchronous command.
    appliedCommandIdRef.current = Math.max(appliedCommandIdRef.current, commandId);
    emitterInfoRef.current(next);
    const selected = next.emitters.find((item) => item.id === next.selectedEmitterId);
    statusRef.current({
      phase: 'ready',
      message: selected
        ? `${next.emitters.length}/${next.maxEmitters} émetteurs · ${selected.model.name} sélectionné · ${next.allocatedSamples.toLocaleString('fr-FR')} points GPU`
        : 'Scène Volume3D sans émetteur.',
    });
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const scope = new DisposableScope();
    const commandFloor = emitterCommandRef.current.id;
    appliedCommandIdRef.current = commandFloor;
    const report = (status: RuntimeStatus) => {
      if (!scope.isDisposed) {
        if (status.phase === 'initializing' || status.phase === 'error') notifyInitialization(status.message);
        statusRef.current(status);
      }
    };
    let initialRestoreNotificationPending = Boolean(initialSceneSnapshotRef.current);
    const notifyInitialRestore = (error?: Error, receipt?: SceneRestoreReceipt) => {
      if (!initialRestoreNotificationPending || scope.isDisposed) return;
      initialRestoreNotificationPending = false;
      initialSceneRestoredRef.current?.(error, receipt);
    };

    const initialize = async () => {
      const profile = VOLUME_QUALITY_PROFILES[quality];
      report({ phase: 'initializing', message: `Initialisation Volume3D ${profile.grid.join(' × ')}…` });

      runtimeIssueRef.current = [];
      const runtime = await measureVolumeInitialization(quality, 'device', () => createGpuRuntime({
        powerPreference: quality === 'low' ? 'low-power' : 'high-performance',
        onUnexpectedDeviceLoss: (message) => {
          runtimeIssueRef.current.push(`GPUDevice perdu : ${message}`);
          report({
            phase: 'error',
            message: `GPUDevice perdu : ${message}.${limitedMachineHint(quality)}`,
          });
        },
        onUncapturedError: (message) => {
          runtimeIssueRef.current.push(`Erreur WebGPU : ${message}`);
          // Validation errors on optional render pipelines (shadow / volume
          // fragment rebuilds) used to flip the whole UI into permanent
          // phase=error and block subsequent campaigns. Keep the device alive
          // for compute-driven diagnostics; only device-loss is fatal above.
          const fatal = /device lost|destroyed|out of memory|OOM/i.test(message);
          if (fatal) {
            report({
              phase: 'error',
              message: `Erreur WebGPU : ${message}.${limitedMachineHint(quality)}`,
            });
          } else if (engineRef.current) {
            // Stay ready so user-triggered campaigns can continue after a
            // transient pipeline validation failure.
            report({
              phase: 'ready',
              message: `Avertissement WebGPU (runtime conservé) : ${message.slice(0, 180)}`,
            });
          }
        },
      }));
      const { device, capabilities } = runtime;
      const deviceMemoryGiB = typeof navigator !== 'undefined'
        ? ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null)
        : null;
      if (
        shouldPreferLowQuality({
          quality,
          adapterIsFallback: capabilities.adapterIsFallback,
          qualityPinnedByQuery: !allowFallbackLowQualityRef.current,
          deviceMemoryGiB,
          adapterVendor: capabilities.adapterVendor,
          adapterDevice: capabilities.adapterDevice,
          adapterDescription: capabilities.adapterDescription,
        })
        && preferLowQualityRef.current
      ) {
        report({
          phase: 'initializing',
          message: 'Machine limitée détectée · passage au profil Économe…',
        });
        preferLowQualityRef.current();
        const fallbackDevice = device;
        scope.add(() => {
          try {
            fallbackDevice.destroy();
          } catch {
            // Device may already be lost.
          }
        });
        return;
      }
      // Capture the engine for ordered teardown: stop animation + dispose first,
      // then delay GPUDevice.destroy until in-flight timestamp mapAsync settles
      // (React StrictMode double-mount otherwise logs Buffer was unmapped).
      let liveEngine: VolumeFireEngine | null = null;
      scope.add(() => {
        const deviceToDestroy = device;
        const engineToAwait = liveEngine;
        const destroyDevice = () => {
          try {
            deviceToDestroy.destroy();
          } catch {
            // Device may already be lost.
          }
        };
        if (engineToAwait) {
          // Timestamp readbacks can exceed 150 ms on a busy GPU. Keep teardown
          // asynchronous, but leave the device alive long enough for mapAsync
          // to settle before the final destroy.
          void engineToAwait.waitForPendingGpuTiming(5_000).finally(destroyDevice);
        } else {
          setTimeout(destroyDevice, 0);
        }
      });
      if (scope.isDisposed) return;
      assertVolumeProfileSupported(device.limits, profile);

      const engine = measureVolumeInitializationSync(quality, 'engine-construction', () => new VolumeFireEngine({
        canvas,
        device,
        quality,
        profile,
        capabilities,
        initialControls: controlsRef.current,
        initialBackgroundColor: backgroundColorRef.current,
        // After the engine is attached, keep phase=ready for operational
        // messages (collision rebuild, diagnostics). Flipping back to
        // initializing breaks waitUntilReady and agent automation.
        onStatus: (message: string) => report({
          phase: engineRef.current ? 'ready' : 'initializing',
          message,
        }),
        onEmitterInfo: (info: VolumeEmitterSceneInfo) => {
          if (!scope.isDisposed) emitterInfoRef.current(info);
        },
        onEmitterTransformStart: (emitterId: string) => {
          if (!scope.isDisposed) emitterTransformStartRef.current?.(emitterId);
        },
      }));
      liveEngine = engine;
      scope.add(() => {
        if (engineRef.current === engine) engineRef.current = null;
        engine.dispose();
      });
      if (scope.isDisposed) return;

      await measureVolumeInitialization(quality, 'engine-initialize', () => engine.initialize());
      if (scope.isDisposed) return;
      engineRef.current = engine;

      const sceneSnapshot = initialSceneSnapshotRef.current;
      if (sceneSnapshot) {
        notifyInitialization('Restauration de la scène…');
        // A snapshot can arrive while the asynchronous WebGPU initialization is
        // still running. Claim the notification here as well as at effect start
        // so the parent operation cannot remain stuck in a busy state.
        initialRestoreNotificationPending = true;
        controlsRef.current = sceneSnapshot.document.controls;
        await measureVolumeInitialization(quality, 'scene-restore', () => engine.restoreSceneSessionSnapshot(sceneSnapshot, {
          replaceExisting: true,
          restoreFields: true,
          announce: false,
        }));
        if (scope.isDisposed) return;
        const receipt = engine.getSceneRestoreReceipt();
        sceneRestoreReceiptRef.current = receipt;
        notifyInitialRestore(undefined, receipt);
      }

      emitterInfoRef.current(engine.getEmitterSceneInfo() as unknown as VolumeEmitterSceneInfo);
      engine.start(
        () => controlsRef.current,
        (nextMetrics: VolumeMetrics) => metricsRef.current(nextMetrics),
      );

      const pending = emitterCommandRef.current;
      if (pending.id > commandFloor && pending.kind !== 'noop') {
        await applyEmitterCommand(engine, pending);
      }
      if (scope.isDisposed) return;
      notifyInitialization('Affichage de la première image…');
      // A short CPU-only readiness poll. The normal render loop owns the
      // canvas; no texture/canvas readback and no polling after its first draw.
      await measureVolumeInitialization(quality, 'first-frame', () => new Promise<void>((resolve, reject) => {
        let request = 0;
        let settled = false;
        const observe = () => {
          if (scope.isDisposed) return;
          if (engine.hasRenderedFrame()) {
            settled = true;
            resolve();
          } else request = requestAnimationFrame(observe);
        };
        scope.add(() => {
          cancelAnimationFrame(request);
          if (!settled) { settled = true; reject(new Error('Initialisation annulée.')); }
        });
        request = requestAnimationFrame(observe);
      }));
      if (scope.isDisposed) return;
      notifyRendered(quality);
      report({
        phase: 'ready',
        message: `${profile.label} · ${profile.grid.join(' × ')} voxels · scène multi-émetteurs prête`,
      });
    };

    void initialize().catch((error: unknown) => {
      if (scope.isDisposed) return;
      const failure = error instanceof Error
        ? error
        : new Error('Erreur inconnue pendant l’initialisation Volume3D.');
      if (initialSceneSnapshotRef.current) initialRestoreNotificationPending = true;
      notifyInitialRestore(failure);
      report({
        phase: 'error',
        message: `${failure.message}.${limitedMachineHint(quality)}`.replace('..', '.'),
      });
      scope.dispose();
    });

    return () => scope.dispose();
  }, [quality, notifyInitialization, notifyRendered]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    void applyEmitterCommand(engine, emitterCommand).catch((error: unknown) => {
      if (engineRef.current !== engine) return;
      statusRef.current({
        phase: 'error',
        message: error instanceof Error ? error.message : 'Échec de la commande émetteur.',
      });
    });
  }, [emitterCommand]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.applyControls(controlsRef.current);
    engine.reset({ rewindTimeline: true });
  }, [resetToken]);

  useEffect(() => {
    if (captureToken === 0) return;
    const engine = engineRef.current;
    if (!engine) return;

    void engine.captureHighQualityFrame(controlsRef.current).then((fileName: string) => {
      statusRef.current({ phase: 'ready', message: `Capture HQ exportée : ${fileName}` });
    }).catch((error: unknown) => {
      statusRef.current({
        phase: 'error',
        message: error instanceof Error
          ? error.message
          : 'Échec de la capture PNG haute qualité du canvas WebGPU.',
      });
    });
  }, [captureToken]);

  return canvasRef;
}

/** Thin React shell; the Volume3D WebGPU lifecycle lives in one dedicated hook. */
export const VolumeFireViewport = forwardRef<VolumeFireViewportHandle, VolumeFireViewportProps>(
  function VolumeFireViewport(props, forwardedRef) {
    const [renderedQuality, setRenderedQuality] = useState<VolumeQuality | null>(null);
    const [initializationMessage, setInitializationMessage] = useState('Préparation du volume…');
    const canvasRef = useVolumeFireRuntime(props, forwardedRef, setInitializationMessage, setRenderedQuality);
    const firstFrameReady = renderedQuality === props.quality;
    return <>
      <canvas ref={canvasRef} className="flame-canvas" />
      {!firstFrameReady && <VolumeLoadingPreview message={initializationMessage} />}
    </>;
  },
);
