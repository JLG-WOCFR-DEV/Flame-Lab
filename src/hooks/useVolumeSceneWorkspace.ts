import { createSourceRecipeSnapshot, sourceRecipeEntry, sourceRecipeCamera, type SourceRecipeId } from '../workbench/sourceRecipes';
import {createChallengeSnapshot,challengeCamera} from '../challenges/challengeScenes';
import {CHALLENGES,type ChallengeId} from '../challenges/challengeModel';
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
import { DEFAULT_VOLUME_CONTROLS } from '../components/volumeControlConfig';
import { MATERIAL_VFX_SOURCE_METHOD } from '../interactions/woodVfxSource';
import type { VolumeFireViewportHandle } from '../components/VolumeFireViewport';
import type { VolumeSceneOperationAccess } from './useVolumeDiagnosticsController';
import type {
  VolumeOperationCoordinator,
  VolumeOperationKind,
  VolumeOperationToken,
} from '../operations/volumeOperationCoordinator';
import { sceneAssetStore } from '../scene/SceneAssetStore';
import { VolumeSceneHistory, type SceneHistoryState } from '../scene/sceneHistory';
import type {
  BackendMode,
  RuntimeStatus,
  SceneAssetGarbageCollectionReport,
  VolumeControls,
  VolumeEmitterCommand,
  VolumeEmitterSceneInfo,
  VolumeFieldMigrationMode,
  VolumeQuality,
  VolumeSceneDocument,
  VolumeSceneSessionSnapshot,
} from '../types';
import {
  DEFAULT_VOLUME_REALISM,
  resolveVolumeRealism,
  sanitizeVolumeRealismModelId,
  volumeRealismFallbackMessage,
  volumeRealismOption,
  type VolumeRealismModelId,
  type VolumeRealismResolution,
} from '../interactions/realism';
import { downloadBlob } from '../utils/downloadBlob';
import { fitVolumeDomainToEmitterBounds, type VolumeDomainFields } from '../volume/domain';
import { VOLUME_QUALITY_PROFILES } from '../volume/quality';
import { sanitizeEmitterSettings } from '../volume/multiEmitter';
import { recordRuntimeEvent } from '../diagnostics/runtimeProfiler';
import {
  BALANCED_VOLUME_CONTROLS,
  createDefaultVolumeSceneControls,
  DEFAULT_VOLUME_SCENE_CAMERA,
  createVolumeHistoryRestoreDocument,
  createVolumeSceneExportFileName,
  createVolumeWorkspaceDocument,
  EMPTY_SCENE_HISTORY_STATE,
  EMPTY_VOLUME_EMITTER_SCENE,
  controlsForVolumeQuality,
  emitterTemplateFromVolumeControls,
  migrationIncludesVolumeFields,
  patchVolumeSnapshotForTarget,
  withoutVolumeFieldSnapshot,
  volumeWorkspaceErrorMessage,
} from './volumeSceneWorkspaceModel';
import { persistVolumeSnapshotAssets } from './volumeSceneWorkspacePersistence';
import {
  describeSceneImport, SceneImportReview, sceneImportCompletionMessage,
  type SceneImportChoice, type SceneImportPreview, type SceneImportTransfer,
  type SceneRestoreReceipt,
} from '../scene/sceneImport';
import { FLAME_LAB_VERSION } from '../version';
import { SCENE_LIBRARY_ASSETS } from '../workbench/sceneLibraryAssets';
import {
  activeSceneLibraryEntry, createSceneLibrarySnapshot, sceneLibraryEntry,
  sceneLibraryPhase, sceneLibraryEmitterId, verifySceneLibraryAsset, type SceneLibraryId,
  reusableSceneLibraryAsset,
} from '../workbench/sceneLibrary';
import { resolveSceneLibraryPreparation, type SceneLibraryPreparation } from '../workbench/sceneLibraryPreparation';
import type { EffectLibraryEntry } from '../workbench/effectLibrary';
import { EFFECT_LIBRARY_FRAMES } from '../workbench/effectLibraryFrames';
import { createEffectRecipeScene, effectRecipeAsset, verifyEffectRecipeAsset } from '../workbench/effectRecipeScene';
import { seedRecipeCameraBookmarkA } from '../workbench/cameraBookmarks';

const loadScenePersistence = () => import('../scene/scenePersistence');

export type VolumeEmitterCommandInput = VolumeEmitterCommand extends infer Command
  ? Command extends { id: number }
    ? Omit<Command, 'id'>
    : never
  : never;

export interface VolumeWorkspaceOperationAccess {
  coordinator: VolumeOperationCoordinator;
  require(kind: VolumeOperationKind): VolumeOperationToken;
  finish(token: VolumeOperationToken): boolean;
}

export interface VolumeSceneWorkspaceOptions {
  viewportRef: MutableRefObject<VolumeFireViewportHandle | null>;
  operations: VolumeWorkspaceOperationAccess;
  backend: BackendMode;
  setBackend: Dispatch<SetStateAction<BackendMode>>;
  controls: VolumeControls;
  setControls: Dispatch<SetStateAction<VolumeControls>>;
  quality: VolumeQuality;
  setQuality: Dispatch<SetStateAction<VolumeQuality>>;
  onQualityPreferenceChange?: (quality: VolumeQuality) => void;
  requestedRealism: VolumeRealismModelId;
  setRequestedRealism: Dispatch<SetStateAction<VolumeRealismModelId>>;
  fieldMigrationMode: VolumeFieldMigrationMode;
  setFieldMigrationMode: Dispatch<SetStateAction<VolumeFieldMigrationMode>>;
  setStatus: Dispatch<SetStateAction<RuntimeStatus>>;
  resetVolumeMetrics(): void;
}

export interface VolumeSceneWorkspaceState {
  emitterScene: VolumeEmitterSceneInfo;
  emitterCommand: VolumeEmitterCommand;
  selectedEmitter: VolumeEmitterSceneInfo['emitters'][number] | null;
  pendingRestore: VolumeSceneSessionSnapshot | null;
  importPreview: SceneImportPreview | null;
  sceneStatus: string;
  history: SceneHistoryState;
  assetGarbageCollection: SceneAssetGarbageCollectionReport | null;
  resetToken: number;
  runtimeGeneration: number;
  realism: VolumeRealismResolution;
}

export interface VolumeLogicalHistoryActions {
  record(
    label: string,
    key?: string,
    coalesceMs?: number,
    allowDuringSceneOperation?: boolean,
  ): void;
  beginGesture(): void;
  endGesture(): void;
  navigate(direction: 'undo' | 'redo'): Promise<void>;
}

export interface VolumeSceneWorkspaceActions {
  setEmitterScene: Dispatch<SetStateAction<VolumeEmitterSceneInfo>>;
  issueEmitterCommand(
    command: VolumeEmitterCommandInput,
    history?: { label: string; key?: string; coalesceMs?: number },
  ): void;
  changeBackend(nextBackend: BackendMode): Promise<void>;
  changeQuality(quality: VolumeQuality): Promise<void>;
  changeRealism(realism: VolumeRealismModelId): void;
  applyDomain(domain: VolumeDomainFields, reset?: boolean): void;
  fitDomainToEmitter(): void;
  requestEmitterImport(files: File[]): Promise<void>;
  requestRegressionFixture(): Promise<void>;
  exportSceneBundle(includeFields: boolean): Promise<void>;
  importSceneBundle(file: File): Promise<void>;
  confirmSceneImport(operationId: number, choice: SceneImportChoice, transfer: SceneImportTransfer): Promise<void>;
  cancelSceneImport(operationId: number): void;
  saveSceneLocally(): Promise<void>;
  restoreSceneLocally(): Promise<void>;
  clearLocalScene(): void;
  purgeOrphanedSceneAssets(): Promise<void>;
  createDefaultScene(): void;
  applyPreset(preset: VolumeControls): void;
  applyEffectRecipe(entry: EffectLibraryEntry, controls: VolumeControls): Promise<boolean>;
  applySceneLibrary(id: SceneLibraryId, preparation?: SceneLibraryPreparation): Promise<boolean>;
  applySourceRecipe(id: SourceRecipeId): Promise<boolean>;
  applyChallenge(id:ChallengeId):Promise<boolean>;
  beginChallenge():boolean;
  startSourceRecipe(): void;
  startSceneLibrary(): void;
  restoreDefaults(): Promise<void>;
  handleInitialSceneRestored(error?: Error, receipt?: SceneRestoreReceipt): void;
  resetRuntime(): void;
}

export interface VolumeSceneWorkspace {
  state: VolumeSceneWorkspaceState;
  history: VolumeLogicalHistoryActions;
  actions: VolumeSceneWorkspaceActions;
  /** Shared by diagnostics which temporarily own and restore the scene. */
  sceneOperations: VolumeSceneOperationAccess;
}

interface LiveWorkspaceState {
  backend: BackendMode;
  controls: VolumeControls;
  quality: VolumeQuality;
  requestedRealism: VolumeRealismModelId;
  fieldMigrationMode: VolumeFieldMigrationMode;
  emitterScene: VolumeEmitterSceneInfo;
}

export function useVolumeSceneWorkspace({
  viewportRef,
  operations,
  backend,
  setBackend,
  controls,
  setControls,
  quality,
  setQuality,
  onQualityPreferenceChange,
  requestedRealism,
  setRequestedRealism,
  fieldMigrationMode,
  setFieldMigrationMode,
  setStatus,
  resetVolumeMetrics,
}: VolumeSceneWorkspaceOptions): VolumeSceneWorkspace {
  const [emitterScene, setEmitterScene] = useState<VolumeEmitterSceneInfo>(
    EMPTY_VOLUME_EMITTER_SCENE,
  );
  const [emitterCommand, setEmitterCommand] = useState<VolumeEmitterCommand>({
    id: 0,
    kind: 'noop',
  });
  const [pendingRestore, setPendingRestore] = useState<VolumeSceneSessionSnapshot | null>(null);
  const [importPreview, setImportPreview] = useState<SceneImportPreview | null>(null);
  const [sceneStatus, setSceneStatus] = useState(() => (
    sceneAssetStore.hasAutosave()
      ? 'Une sauvegarde navigateur est disponible.'
      : 'Aucune scène sauvegardée dans le navigateur.'
  ));
  const [historyState, setHistoryState] = useState<SceneHistoryState>(
    EMPTY_SCENE_HISTORY_STATE,
  );
  const [assetGarbageCollection, setAssetGarbageCollection] = useState<
    SceneAssetGarbageCollectionReport | null
  >(null);
  const [resetToken, setResetToken] = useState(0);
  const [runtimeGeneration, setRuntimeGeneration] = useState(0);

  const cachedSnapshotRef = useRef<VolumeSceneSessionSnapshot | null>(null);
  const pendingRestoreOperationRef = useRef(0);
  const pendingRestoreMessageRef = useRef('Scène Volume3D restaurée.');
  const pendingRestoreImportRef = useRef(false);
  const importReviewRef = useRef<SceneImportReview | null>(null);
  if (importReviewRef.current === null) importReviewRef.current = new SceneImportReview();
  const importReview = importReviewRef.current;
  const sceneOperationIdRef = useRef(0);
  const sceneOperationTokenRef = useRef<{
    operationId: number;
    token: VolumeOperationToken;
  } | null>(null);
  const historyRef = useRef<VolumeSceneHistory | null>(null);
  if (historyRef.current === null) historyRef.current = new VolumeSceneHistory(64);
  const sceneHistory = historyRef.current;

  const liveRef = useRef<LiveWorkspaceState>({
    backend,
    controls,
    quality,
    requestedRealism,
    fieldMigrationMode,
    emitterScene,
  });
  useEffect(() => {
    liveRef.current = {
      backend,
      controls,
      quality,
      requestedRealism,
      fieldMigrationMode,
      emitterScene,
    };
  }, [backend, controls, emitterScene, fieldMigrationMode, quality, requestedRealism]);

  const realism = useMemo(
    () => resolveVolumeRealism(requestedRealism),
    [requestedRealism],
  );

  const selectedEmitter = useMemo(() => (
    emitterScene.emitters.find((emitter) => emitter.id === emitterScene.selectedEmitterId)
      ?? emitterScene.emitters[0]
      ?? null
  ), [emitterScene]);

  const isBusy = useCallback((): boolean => (
    operations.coordinator.getActive() !== null
  ), [operations.coordinator]);

  const createCurrentLogicalDocument = useCallback((preferRuntime=false): VolumeSceneDocument => {
    const live = liveRef.current;
    const document = createVolumeWorkspaceDocument({
      controls: live.controls,
      quality: live.quality,
      requestedRealism: live.requestedRealism,
      fieldMigrationMode: live.fieldMigrationMode,
      emitterScene: live.emitterScene,
    });
    if (preferRuntime||live.emitterScene.emitters.some((emitter) => (
      emitter.settings.woodVfxSource?.method === MATERIAL_VFX_SOURCE_METHOD||Boolean(emitter.settings.burstEvents?.length)
    ))) {
      // The UI DTO only exposes a stock percentage. Undo needs the exact CPU sequence.
      const runtime = viewportRef.current?.getLogicalSceneDocument?.();
      if (runtime) return {
        ...document,
        simulationTime: runtime.simulationTime,
        timelineClearTriggered: runtime.timelineClearTriggered,
        selectedEmitterId: runtime.selectedEmitterId,
        emitters: runtime.emitters,
      };
    }
    return document;
  }, [viewportRef]);

  const refreshHistoryState = useCallback((): void => {
    setHistoryState(sceneHistory.getState());
  }, [sceneHistory]);

  const recordLogicalHistory = useCallback((
    label: string,
    key = label,
    coalesceMs = 0,
    allowDuringSceneOperation = false,
  ): void => {
    if (
      liveRef.current.backend !== 'volume3d'
      || (isBusy() && !allowDuringSceneOperation)
    ) return;
    const changed = sceneHistory.push(createCurrentLogicalDocument(key.startsWith('burst:')), {
      label,
      key,
      coalesceMs,
    });
    if (!changed) return;
    setAssetGarbageCollection(null);
    refreshHistoryState();
  }, [createCurrentLogicalDocument, isBusy, refreshHistoryState, sceneHistory]);

  const beginLogicalHistoryGesture = useCallback((): void => {
    if (liveRef.current.backend !== 'volume3d' || isBusy()) return;
    sceneHistory.beginGesture(createCurrentLogicalDocument(), {
      label: 'Modifier un contrôle',
      key: 'panel-range-gesture',
      matchAnyKey: true,
    });
  }, [createCurrentLogicalDocument, isBusy, sceneHistory]);

  const endLogicalHistoryGesture = useCallback((): void => {
    sceneHistory.endGesture('panel-range-gesture');
  }, [sceneHistory]);

  const beginSceneOperation = useCallback((
    message: string,
    kind: VolumeOperationKind = 'scene',
  ): number => {
    const token = operations.require(kind);
    const operationId = sceneOperationIdRef.current + 1;
    sceneOperationIdRef.current = operationId;
    sceneOperationTokenRef.current = { operationId, token };
    recordRuntimeEvent({
      kind: 'operation-start',
      scope: 'scene',
      message,
      detail: { operationId },
    });
    setStatus({ phase: 'initializing', message });
    return operationId;
  }, [operations, setStatus]);

  const operationIsCurrent = useCallback((operationId: number): boolean => {
    const current = sceneOperationTokenRef.current;
    return sceneOperationIdRef.current === operationId
      && current?.operationId === operationId
      && operations.coordinator.isActive(current.token);
  }, [operations.coordinator]);

  const releaseSceneOperation = useCallback((operationId: number): boolean => {
    const current = sceneOperationTokenRef.current;
    if (current?.operationId !== operationId) return false;
    if (!operations.finish(current.token)) return false;
    sceneOperationTokenRef.current = null;
    return true;
  }, [operations]);

  const finishSceneOperation = useCallback((
    operationId: number,
    message: string,
    sceneMessage = message,
  ): void => {
    if (!operationIsCurrent(operationId)) return;
    recordRuntimeEvent({
      kind: 'operation-success',
      scope: 'scene',
      message,
      detail: { operationId },
    });
    if (!releaseSceneOperation(operationId)) return;
    setSceneStatus(sceneMessage);
    setStatus({ phase: 'ready', message });
  }, [operationIsCurrent, releaseSceneOperation, setStatus]);

  const failSceneOperation = useCallback((
    operationId: number,
    error: unknown,
    fallback: string,
  ): void => {
    if (!operationIsCurrent(operationId)) return;
    const message = volumeWorkspaceErrorMessage(error, fallback);
    recordRuntimeEvent({
      kind: 'operation-error',
      scope: 'scene',
      message,
      detail: { operationId },
    });
    if (!releaseSceneOperation(operationId)) return;
    setSceneStatus(`Erreur : ${message}`);
    setStatus({ phase: 'error', message });
  }, [operationIsCurrent, releaseSceneOperation, setStatus]);

  const captureCurrentScene = useCallback(async (
    includeFields: boolean,
    requestedMigrationMode?: VolumeFieldMigrationMode,
  ): Promise<VolumeSceneSessionSnapshot> => {
    const migrationMode = requestedMigrationMode ?? liveRef.current.fieldMigrationMode;
    const viewport = viewportRef.current;
    if (viewport) {
      const snapshot = await viewport.captureSceneSnapshot({
        includeFields,
        fieldMigrationMode: migrationMode,
      });
      const requested = liveRef.current.requestedRealism;
      return {
        ...snapshot,
        document: {
          ...snapshot.document,
          realism: { requested, modelVersion: requested },
        },
      };
    }
    const cachedSnapshot = cachedSnapshotRef.current;
    if (!cachedSnapshot) {
      throw new Error('Aucune scène Volume3D active ou mise en cache.');
    }
    if (includeFields && !cachedSnapshot.fields) {
      throw new Error('Les champs GPU ne sont pas disponibles hors du backend Volume3D actif.');
    }
    return cachedSnapshot;
  }, [viewportRef]);

  const queueSnapshotForMount = useCallback((
    operationId: number,
    snapshot: VolumeSceneSessionSnapshot,
    message: string,
    importOutcome = false,
  ): void => {
    pendingRestoreOperationRef.current = operationId;
    pendingRestoreMessageRef.current = message;
    pendingRestoreImportRef.current = importOutcome;
    cachedSnapshotRef.current = snapshot;
    setPendingRestore(snapshot);
    setControls({ ...snapshot.document.controls });
    setFieldMigrationMode(snapshot.document.fieldMigrationMode);
    setQuality(snapshot.document.quality);
    setRequestedRealism(snapshot.document.realism.requested);
    resetVolumeMetrics();
    // A restore must remount even if the profile key itself did not change.
    setRuntimeGeneration((generation) => generation + 1);
    setBackend('volume3d');
  }, [
    resetVolumeMetrics,
    setBackend,
    setControls,
    setFieldMigrationMode,
    setQuality,
    setRequestedRealism,
  ]);

  const restoreSnapshot = useCallback(async (
    operationId: number,
    snapshot: VolumeSceneSessionSnapshot,
    message: string,
    importOutcome = false,
    beforeFinish?: (viewport:VolumeFireViewportHandle)=>Promise<void>,
  ): Promise<'direct' | 'deferred'> => {
    await persistVolumeSnapshotAssets(snapshot);
    if (!operationIsCurrent(operationId)) return 'deferred';

    cachedSnapshotRef.current = snapshot;
    setControls({ ...snapshot.document.controls });
    setFieldMigrationMode(snapshot.document.fieldMigrationMode);
    setRequestedRealism(snapshot.document.realism.requested);
    resetVolumeMetrics();

    const live = liveRef.current;
    const viewport = viewportRef.current;
    if (
      live.backend === 'volume3d'
      && snapshot.document.quality === live.quality
      && viewport
      && viewport.isReady()
    ) {
      const info = await viewport.restoreSceneSnapshot(snapshot);
      if (!operationIsCurrent(operationId)) return 'direct';
      if(beforeFinish){await beforeFinish(viewport);if(!operationIsCurrent(operationId))return 'direct';}
      setEmitterScene(info);
      setPendingRestore(null);
      cachedSnapshotRef.current = withoutVolumeFieldSnapshot(snapshot);
      finishSceneOperation(operationId, importOutcome
        ? sceneImportCompletionMessage(snapshot, viewport.getSceneRestoreReceipt())
        : message);
      return 'direct';
    }

    if(beforeFinish)throw new Error('Le volume a changé pendant la préparation.');
    queueSnapshotForMount(operationId, snapshot, message, importOutcome);
    return 'deferred';
  }, [
    finishSceneOperation,
    operationIsCurrent,
    queueSnapshotForMount,
    resetVolumeMetrics,
    setControls,
    setFieldMigrationMode,
    setRequestedRealism,
    viewportRef,
  ]);

  const navigateSceneHistory = useCallback(async (
    direction: 'undo' | 'redo',
  ): Promise<void> => {
    if (isBusy() || liveRef.current.backend !== 'volume3d') return;
    const targetDocument = direction === 'undo'
      ? sceneHistory.peekUndo()
      : sceneHistory.peekRedo();
    if (!targetDocument) return;
    const operationId = beginSceneOperation(
      direction === 'undo'
        ? 'Annulation de la dernière modification…'
        : 'Rétablissement de la modification…',
    );
    const currentDocument = createCurrentLogicalDocument();
    let committed = false;
    try {
      const { createVolumeSceneSessionSnapshot } = await loadScenePersistence();
      const target = createVolumeHistoryRestoreDocument(targetDocument);
      const snapshot = await createVolumeSceneSessionSnapshot(target);
      if (!operationIsCurrent(operationId)) return;
      const committedTarget = direction === 'undo'
        ? sceneHistory.commitUndo(currentDocument)
        : sceneHistory.commitRedo(currentDocument);
      if (!committedTarget) {
        finishSceneOperation(operationId, 'Aucune modification à restaurer.');
        return;
      }
      committed = true;
      setAssetGarbageCollection(null);
      refreshHistoryState();
      await restoreSnapshot(
        operationId,
        snapshot,
        `${direction === 'undo' ? 'Annulation' : 'Rétablissement'} appliqué · champs volumétriques réinitialisés.`,
      );
    } catch (error) {
      if (committed) {
        if (direction === 'undo') sceneHistory.commitRedo(targetDocument);
        else sceneHistory.commitUndo(targetDocument);
        setAssetGarbageCollection(null);
        refreshHistoryState();
      }
      failSceneOperation(
        operationId,
        error,
        direction === 'undo' ? 'Échec de l’annulation.' : 'Échec du rétablissement.',
      );
    }
  }, [
    beginSceneOperation,
    createCurrentLogicalDocument,
    failSceneOperation,
    finishSceneOperation,
    isBusy,
    operationIsCurrent,
    refreshHistoryState,
    restoreSnapshot,
    sceneHistory,
  ]);

  const purgeOrphanedSceneAssets = useCallback(async (): Promise<void> => {
    if (isBusy()) return;
    const documents = [
      createCurrentLogicalDocument(),
      ...sceneHistory.getDocuments(),
    ];

    if (!assetGarbageCollection) {
      const operationId = beginSceneOperation('Analyse des assets locaux orphelins…');
      try {
        const { analyzeVolumeSceneOrphanedAssets } = await loadScenePersistence();
        const analysis = await analyzeVolumeSceneOrphanedAssets(
          documents,
          DEFAULT_VOLUME_CONTROLS,
        );
        if (!operationIsCurrent(operationId)) return;
        if (analysis.orphanedAssetIds.length === 0) {
          setAssetGarbageCollection(null);
          finishSceneOperation(
            operationId,
            'Aucun asset orphelin à supprimer.',
            analysis.available
              ? `Analyse locale : ${analysis.referencedAssetIds.length} asset(s) protégé(s), aucun orphelin.`
              : 'IndexedDB indisponible · aucun asset mémoire orphelin.',
          );
          return;
        }
        setAssetGarbageCollection(analysis);
        finishSceneOperation(
          operationId,
          `${analysis.orphanedAssetIds.length} asset(s) orphelin(s) détecté(s) · confirmation requise.`,
          `Purge prête : ${analysis.orphanedAssetIds.length} asset(s), ${(analysis.orphanedBytes / (1024 * 1024)).toFixed(2)} MiB. Cliquez de nouveau pour confirmer.`,
        );
      } catch (error) {
        failSceneOperation(operationId, error, 'Échec de l’analyse des assets locaux.');
      }
      return;
    }

    const expectedOrphans = [...assetGarbageCollection.orphanedAssetIds];
    const operationId = beginSceneOperation('Purge contrôlée des assets locaux orphelins…');
    try {
      const { purgeVolumeSceneOrphanedAssets } = await loadScenePersistence();
      const report = await purgeVolumeSceneOrphanedAssets(
        documents,
        DEFAULT_VOLUME_CONTROLS,
        expectedOrphans,
      );
      if (!operationIsCurrent(operationId)) return;
      setAssetGarbageCollection(null);
      finishSceneOperation(
        operationId,
        report.deletedAssetIds.length > 0
          ? `${report.deletedAssetIds.length} asset(s) orphelin(s) supprimé(s).`
          : 'Aucun asset encore orphelin au moment de la confirmation.',
        report.available
          ? `Purge locale : ${report.deletedAssetIds.length} supprimé(s), ${report.failedAssetIds.length} échec(s), ${(report.deletedBytes / (1024 * 1024)).toFixed(2)} MiB libérés.`
          : `IndexedDB indisponible · ${report.deletedAssetIds.length} asset(s) mémoire supprimé(s).`,
      );
    } catch (error) {
      failSceneOperation(operationId, error, 'Échec de la purge des assets locaux.');
    }
  }, [
    assetGarbageCollection,
    beginSceneOperation,
    createCurrentLogicalDocument,
    failSceneOperation,
    finishSceneOperation,
    isBusy,
    operationIsCurrent,
    sceneHistory,
  ]);

  const handleInitialSceneRestored = useCallback((error?: Error, receipt?: SceneRestoreReceipt): void => {
    const operationId = pendingRestoreOperationRef.current;
    if (!operationId || !operationIsCurrent(operationId)) return;
    pendingRestoreOperationRef.current = 0;
    setPendingRestore(null);
    if (error) {
      failSceneOperation(
        operationId,
        error,
        'Échec de la restauration différée Volume3D.',
      );
      return;
    }
    const cachedSnapshot = cachedSnapshotRef.current;
    const message = pendingRestoreImportRef.current && cachedSnapshot
      ? sceneImportCompletionMessage(cachedSnapshot, receipt ?? null)
      : pendingRestoreMessageRef.current;
    pendingRestoreImportRef.current = false;
    cachedSnapshotRef.current = cachedSnapshot
      ? withoutVolumeFieldSnapshot(cachedSnapshot)
      : null;
    finishSceneOperation(
      operationId,
      message,
      message,
    );
  }, [failSceneOperation, finishSceneOperation, operationIsCurrent]);

  const changeBackend = useCallback(async (nextBackend: BackendMode): Promise<void> => {
    const live = liveRef.current;
    if (nextBackend === live.backend || isBusy()) return;
    recordRuntimeEvent({
      kind: 'backend',
      scope: 'app',
      message: `${live.backend} → ${nextBackend}`,
      detail: { previous: live.backend, next: nextBackend },
    });

    if (nextBackend === 'planar2d') {
      const includeFields = migrationIncludesVolumeFields(live.fieldMigrationMode);
      const operationId = beginSceneOperation(
        includeFields
          ? 'Capture ponctuelle de Volume3D avant le passage à Planar2D…'
          : 'Sérialisation de Volume3D avant le passage à Planar2D…',
      );
      try {
        let snapshot: VolumeSceneSessionSnapshot;
        try {
          snapshot = await captureCurrentScene(includeFields, live.fieldMigrationMode);
        } catch (error) {
          if (!includeFields) throw error;
          snapshot = await captureCurrentScene(false, 'reset');
        }
        await persistVolumeSnapshotAssets(snapshot);
        if (!operationIsCurrent(operationId)) return;
        cachedSnapshotRef.current = snapshot;
        setPendingRestore(null);
        setBackend('planar2d');
        finishSceneOperation(
          operationId,
          'Planar2D actif · scène Volume3D retenue pour le prochain retour.',
          `Scène Volume3D retenue · ${snapshot.document.emitters.length} émetteur(s).`,
        );
      } catch (error) {
        failSceneOperation(operationId, error, 'Impossible de conserver la scène Volume3D.');
      }
      return;
    }

    const operationId = beginSceneOperation('Initialisation Volume3D…');
    resetVolumeMetrics();
    const cachedSnapshot = cachedSnapshotRef.current;
    if (cachedSnapshot) {
      queueSnapshotForMount(
        operationId,
        cachedSnapshot,
        `Volume3D restauré · ${cachedSnapshot.document.emitters.length} émetteur(s).`,
      );
    } else {
      setPendingRestore(null);
      setBackend('volume3d');
      finishSceneOperation(operationId, 'Volume3D initialisé avec la scène par défaut.');
    }
  }, [
    beginSceneOperation,
    captureCurrentScene,
    failSceneOperation,
    finishSceneOperation,
    isBusy,
    operationIsCurrent,
    queueSnapshotForMount,
    resetVolumeMetrics,
    setBackend,
  ]);

  const changeQuality = useCallback(async (nextQuality: VolumeQuality): Promise<void> => {
    const live = liveRef.current;
    if (isBusy()) return;
    if (nextQuality === live.quality) {
      onQualityPreferenceChange?.(nextQuality);
      return;
    }
    recordRuntimeEvent({
      kind: 'quality',
      scope: 'volume3d',
      message: `${live.quality} → ${nextQuality}`,
      detail: { previous: live.quality, next: nextQuality },
    });
    recordLogicalHistory('Changer de profil volumétrique', 'quality');
    const includeFields = migrationIncludesVolumeFields(live.fieldMigrationMode);
    const operationId = beginSceneOperation(
      includeFields
        ? 'Lecture ponctuelle des champs GPU avant changement de grille…'
        : 'Sérialisation de la scène avant changement de grille…',
    );
    const nextControls = controlsForVolumeQuality(live.controls, nextQuality);
    try {
      let snapshot: VolumeSceneSessionSnapshot;
      let effectiveMode = live.fieldMigrationMode;
      try {
        snapshot = await captureCurrentScene(includeFields, live.fieldMigrationMode);
      } catch (error) {
        if (!includeFields) throw error;
        snapshot = await captureCurrentScene(false, 'reset');
        effectiveMode = 'reset';
      }
      const patched = patchVolumeSnapshotForTarget(
        snapshot,
        nextQuality,
        nextControls,
        effectiveMode,
      );
      await persistVolumeSnapshotAssets(patched);
      if (!operationIsCurrent(operationId)) return;
      onQualityPreferenceChange?.(nextQuality);
      queueSnapshotForMount(
        operationId,
        patched,
        `${VOLUME_QUALITY_PROFILES[nextQuality].label} actif · ${effectiveMode === 'conservative' ? 'fumée migrée conservativement' : effectiveMode === 'stretch' ? 'champs étirés' : 'champs réinitialisés'}.`,
      );
    } catch (error) {
      failSceneOperation(operationId, error, 'Échec de la migration de profil Volume3D.');
    }
  }, [
    beginSceneOperation,
    captureCurrentScene,
    failSceneOperation,
    isBusy,
    operationIsCurrent,
    onQualityPreferenceChange,
    queueSnapshotForMount,
    recordLogicalHistory,
  ]);

  const changeRealism = useCallback((nextInput: VolumeRealismModelId): void => {
    const next = sanitizeVolumeRealismModelId(nextInput);
    const previous = liveRef.current.requestedRealism;
    if (next === previous || isBusy()) return;
    recordLogicalHistory('Changer de niveau de réalisme', 'realism');
    setRequestedRealism(next);
    const resolution = resolveVolumeRealism(next);
    const fallback = volumeRealismFallbackMessage(resolution);
    recordRuntimeEvent({
      kind: 'control',
      scope: 'volume3d-realism',
      message: `${previous} → ${next}`,
      detail: {
        previous,
        requested: next,
        active: resolution.active,
        fallback: resolution.fallbackReason ?? 'none',
      },
    });
    setStatus({
      phase: 'ready',
      message: fallback ?? `Réalisme ${volumeRealismOption(resolution.active).label} actif.`,
    });
  }, [isBusy, recordLogicalHistory, setRequestedRealism, setStatus]);

  const applyDomain = useCallback((domain: VolumeDomainFields, reset = true): void => {
    recordLogicalHistory('Modifier le domaine', 'domain', 500);
    setControls((current) => ({ ...current, ...domain }));
    if (reset) setResetToken((token) => token + 1);
  }, [recordLogicalHistory, setControls]);

  const fitDomainToEmitter = useCallback((): void => {
    const live = liveRef.current;
    const emitter = live.emitterScene.emitters.find(
      (item) => item.id === live.emitterScene.selectedEmitterId,
    ) ?? live.emitterScene.emitters[0] ?? null;
    const boundsSize = emitter?.worldBoundsSize.some((value) => value > 0)
      ? emitter.worldBoundsSize
      : live.emitterScene.combinedBoundsSize;
    const boundsCenter = emitter?.worldBoundsSize.some((value) => value > 0)
      ? emitter.worldBoundsCenter
      : live.emitterScene.combinedBoundsCenter;
    if (!boundsSize.some((value) => value > 0)) return;
    const fitted = fitVolumeDomainToEmitterBounds(boundsSize, boundsCenter);
    applyDomain(fitted, true);
    setStatus({
      phase: 'ready',
      message: `Domaine ajusté à ${emitter?.model.name ?? 'la scène'} · ${fitted.domainWidth} × ${fitted.domainHeight} × ${fitted.domainDepth}`,
    });
  }, [applyDomain, setStatus]);

  const issueEmitterCommand = useCallback((
    command: VolumeEmitterCommandInput,
    history?: { label: string; key?: string; coalesceMs?: number },
  ): void => {
    if (history) {
      recordLogicalHistory(
        history.label,
        history.key ?? history.label,
        history.coalesceMs ?? 0,
      );
    }
    // A controlled range must acknowledge the gesture in this React commit.
    // Waiting for the viewport effect resets its DOM value before the next key.
    // This is a CPU preview; the existing command still applies the engine state.
    if (command.kind === 'update-settings') {
      setEmitterScene(current => ({
        ...current,
        emitters: current.emitters.map(emitter => emitter.id === command.emitterId
          ? { ...emitter, settings: sanitizeEmitterSettings({ ...emitter.settings, ...command.patch }) }
          : emitter),
      }));
    }
    setEmitterCommand((current) => ({
      ...command,
      id: current.id + 1,
    } as VolumeEmitterCommand));
  }, [recordLogicalHistory]);

  const requestEmitterImport = useCallback(async (files: File[]): Promise<void> => {
    setStatus({ phase: 'initializing', message: `Import de ${files.length} fichier(s) GLB/GLTF…` });
    try {
      const assetId = await sceneAssetStore.registerFiles(files);
      issueEmitterCommand(
        { kind: 'add-import', files, assetId },
        { label: 'Ajouter un émetteur importé', key: 'emitter:add-import' },
      );
    } catch (error) {
      setStatus({
        phase: 'error',
        message: volumeWorkspaceErrorMessage(error, 'Impossible de retenir les assets importés.'),
      });
    }
  }, [issueEmitterCommand, setStatus]);

  const requestRegressionFixture = useCallback(async (): Promise<void> => {
    setStatus({
      phase: 'initializing',
      message: 'Chargement de la fixture surfacique 2 / 126 triangles…',
    });
    try {
      const response = await fetch(
        `${import.meta.env.BASE_URL}fixtures/surface-emitter-regression.gltf`,
        { cache: 'no-store' },
      );
      if (!response.ok) {
        throw new Error(`Réponse HTTP ${response.status} pendant le chargement de la fixture.`);
      }
      const blob = await response.blob();
      await requestEmitterImport([
        new File([blob], 'surface-emitter-regression.gltf', { type: 'model/gltf+json' }),
      ]);
    } catch (error) {
      setStatus({
        phase: 'error',
        message: volumeWorkspaceErrorMessage(
          error,
          'Impossible de charger la fixture surfacique intégrée.',
        ),
      });
    }
  }, [requestEmitterImport, setStatus]);

  const exportSceneBundle = useCallback(async (includeFields: boolean): Promise<void> => {
    if (isBusy()) return;
    const operationId = beginSceneOperation(
      includeFields
        ? 'Capture ponctuelle des champs GPU et création du bundle…'
        : 'Création du bundle de scène et copie des assets locaux…',
    );
    try {
      const snapshot = await captureCurrentScene(
        includeFields,
        liveRef.current.fieldMigrationMode,
      );
      await persistVolumeSnapshotAssets(snapshot);
      if (!operationIsCurrent(operationId)) return;
      cachedSnapshotRef.current = snapshot;
      const { encodeVolumeSceneBundle } = await loadScenePersistence();
      const blob = await encodeVolumeSceneBundle(snapshot, { includeFields });
      const fileName = createVolumeSceneExportFileName(includeFields);
      downloadBlob(blob, fileName);
      finishSceneOperation(
        operationId,
        `${fileName} exporté · ${(blob.size / (1024 * 1024)).toFixed(1)} MiB.`,
        `Dernier export : ${fileName}.`,
      );
    } catch (error) {
      failSceneOperation(operationId, error, 'Échec de l’export de scène.');
    }
  }, [
    beginSceneOperation,
    captureCurrentScene,
    failSceneOperation,
    finishSceneOperation,
    isBusy,
    operationIsCurrent,
  ]);

  const importSceneBundle = useCallback(async (file: File): Promise<void> => {
    if (isBusy()) return;
    const operationId = beginSceneOperation(`Lecture de ${file.name}…`);
    try {
      const { decodeVolumeSceneBundle } = await loadScenePersistence();
      const snapshot = await decodeVolumeSceneBundle(file, DEFAULT_VOLUME_CONTROLS);
      if (!operationIsCurrent(operationId)) return;
      importReview.stage(operationId, snapshot);
      setImportPreview(describeSceneImport(snapshot, file.name, operationId));
      setStatus({ phase: 'ready', message: 'Fichier vérifié · choisir l’état à charger.' });
    } catch (error) {
      failSceneOperation(operationId, error, 'Bundle de scène illisible.');
    }
  }, [beginSceneOperation, failSceneOperation, importReview, isBusy, operationIsCurrent, setStatus]);

  const cancelSceneImport = useCallback((operationId: number): void => {
    if (!operationIsCurrent(operationId) || !importReview.cancel(operationId)) return;
    setImportPreview(null);
    finishSceneOperation(operationId, 'Import annulé · scène actuelle conservée.');
  }, [finishSceneOperation, importReview, operationIsCurrent]);

  const confirmSceneImport = useCallback(async (
    operationId: number, choice: SceneImportChoice, transfer: SceneImportTransfer,
  ): Promise<void> => {
    if (!operationIsCurrent(operationId)) return;
    try {
      const snapshot = importReview.choose(operationId, choice, transfer);
      if (!snapshot) return;
      setImportPreview(null);
      setStatus({ phase: 'initializing', message: 'Chargement de la scène en pause…' });
      recordLogicalHistory('Importer une scène portable', 'scene:import', 0, true);
      await restoreSnapshot(
        operationId,
        snapshot,
        sceneImportCompletionMessage(snapshot, null),
        true,
      );
    } catch (error) {
      importReview.cancel(operationId);
      setImportPreview(null);
      failSceneOperation(operationId, error, 'Échec du chargement de la scène.');
    }
  }, [
    failSceneOperation,
    importReview,
    operationIsCurrent,
    recordLogicalHistory,
    restoreSnapshot,
    setStatus,
  ]);

  const saveSceneLocally = useCallback(async (): Promise<void> => {
    if (isBusy()) return;
    const operationId = beginSceneOperation('Sauvegarde locale de la scène…');
    try {
      const snapshot = await captureCurrentScene(false, liveRef.current.fieldMigrationMode);
      const memoryOnlyAssets = await persistVolumeSnapshotAssets(snapshot);
      if (memoryOnlyAssets.length > 0) {
        throw new Error(
          `IndexedDB n’a pas persisté ${memoryOnlyAssets.length} asset(s). `
          + 'Utilisez l’export .flame-scene pour une sauvegarde portable.',
        );
      }
      if (!sceneAssetStore.saveAutosave(snapshot.document)) {
        throw new Error('Le stockage local du navigateur est indisponible ou saturé.');
      }
      if (!operationIsCurrent(operationId)) return;
      cachedSnapshotRef.current = snapshot;
      setAssetGarbageCollection(null);
      finishSceneOperation(
        operationId,
        `Scène sauvegardée localement · ${snapshot.document.emitters.length} émetteur(s).`,
        `Sauvegarde navigateur : ${new Date().toLocaleString('fr-FR')} · ${snapshot.document.emitters.length} émetteur(s).`,
      );
    } catch (error) {
      failSceneOperation(operationId, error, 'Échec de la sauvegarde locale.');
    }
  }, [
    beginSceneOperation,
    captureCurrentScene,
    failSceneOperation,
    finishSceneOperation,
    isBusy,
    operationIsCurrent,
  ]);

  const restoreSceneLocally = useCallback(async (): Promise<void> => {
    if (isBusy()) return;
    const operationId = beginSceneOperation('Restauration de la sauvegarde navigateur…');
    try {
      const document = sceneAssetStore.loadAutosave(DEFAULT_VOLUME_CONTROLS);
      if (!document) throw new Error('Aucune sauvegarde locale valide n’a été trouvée.');
      const { createVolumeSceneSessionSnapshot } = await loadScenePersistence();
      const snapshot = await createVolumeSceneSessionSnapshot(document);
      if (!operationIsCurrent(operationId)) return;
      recordLogicalHistory('Restaurer la sauvegarde navigateur', 'scene:restore-local', 0, true);
      await restoreSnapshot(
        operationId,
        snapshot,
        `Sauvegarde locale restaurée · ${document.emitters.length} émetteur(s).`,
      );
    } catch (error) {
      failSceneOperation(operationId, error, 'Échec de la restauration locale.');
    }
  }, [
    beginSceneOperation,
    failSceneOperation,
    isBusy,
    operationIsCurrent,
    recordLogicalHistory,
    restoreSnapshot,
  ]);

  const clearLocalScene = useCallback((): void => {
    try {
      if (!sceneAssetStore.clearAutosave()) {
        throw new Error('Le stockage local du navigateur est indisponible.');
      }
      setAssetGarbageCollection(null);
      setSceneStatus(
        'Sauvegarde navigateur effacée. Les assets de la session courante restent disponibles.',
      );
      setStatus({ phase: 'ready', message: 'Sauvegarde navigateur effacée.' });
    } catch (error) {
      setStatus({
        phase: 'error',
        message: volumeWorkspaceErrorMessage(
          error,
          'Impossible d’effacer la sauvegarde locale.',
        ),
      });
    }
  }, [setStatus]);

  const createDefaultScene = useCallback((): void => {
    if (isBusy()) return;
    recordLogicalHistory('Créer une nouvelle scène', 'scene:new');
    try {
      const controls = createDefaultVolumeSceneControls(liveRef.current.quality);
      setControls(controls);
      setRequestedRealism(DEFAULT_VOLUME_REALISM);
      const info = viewportRef.current?.createDefaultScene(controls);
      if (info) setEmitterScene(info);
      viewportRef.current?.applyCameraPose(DEFAULT_VOLUME_SCENE_CAMERA);
      const camera = viewportRef.current?.getCameraPose();
      if (camera) seedRecipeCameraBookmarkA(camera);
      issueEmitterCommand({ kind: 'ignite-all' });
      cachedSnapshotRef.current = null;
      setPendingRestore(null);
      setResetToken((token) => token + 1);
      setSceneStatus('Nouvelle scène · flamme au sol allumée.');
      setStatus({
        phase: 'ready',
        message: 'Scène Volume3D · flamme au sol (disque d’émission).',
      });
    } catch (error) {
      setStatus({
        phase: 'error',
        message: volumeWorkspaceErrorMessage(error, 'Impossible de créer une nouvelle scène.'),
      });
    }
  }, [
    isBusy,
    issueEmitterCommand,
    recordLogicalHistory,
    setControls,
    setRequestedRealism,
    setStatus,
    viewportRef,
  ]);

  const applyPreset = useCallback((preset: VolumeControls): void => {
    recordLogicalHistory('Appliquer un préréglage', 'preset');
    setControls({ ...preset });
    issueEmitterCommand({
      kind: 'apply-template-all',
      settings: emitterTemplateFromVolumeControls(preset),
    });
    setResetToken((token) => token + 1);
  }, [issueEmitterCommand, recordLogicalHistory, setControls]);

  const restoreDefaults = useCallback(async (): Promise<void> => {
    if (isBusy()) return;
    recordLogicalHistory('Restaurer les valeurs par défaut', 'defaults');
    const operationId = beginSceneOperation('Restauration des valeurs Volume3D par défaut…');
    try {
      const snapshot = await captureCurrentScene(false, 'reset');
      const patched = patchVolumeSnapshotForTarget(
        snapshot,
        'balanced',
        BALANCED_VOLUME_CONTROLS,
        'reset',
      );
      await persistVolumeSnapshotAssets(patched);
      if (!operationIsCurrent(operationId)) return;
      await restoreSnapshot(
        operationId,
        patched,
        'Valeurs Volume3D restaurées · émetteurs conservés · champs réinitialisés.',
      );
    } catch (error) {
      if (!operationIsCurrent(operationId)) return;
      setControls({ ...BALANCED_VOLUME_CONTROLS });
      setQuality('balanced');
      issueEmitterCommand({
        kind: 'apply-template-all',
        settings: emitterTemplateFromVolumeControls(BALANCED_VOLUME_CONTROLS),
      });
      setResetToken((token) => token + 1);
      finishSceneOperation(
        operationId,
        `Valeurs par défaut appliquées sans snapshot : ${volumeWorkspaceErrorMessage(error, 'scène indisponible')}.`,
      );
    }
  }, [
    beginSceneOperation,
    captureCurrentScene,
    finishSceneOperation,
    isBusy,
    issueEmitterCommand,
    operationIsCurrent,
    recordLogicalHistory,
    restoreSnapshot,
    setControls,
    setQuality,
  ]);

  const resetRuntime = useCallback((): void => {
    setResetToken((token) => token + 1);
  }, []);

  const applyEffectRecipe = useCallback(async (entry: EffectLibraryEntry, controls: VolumeControls): Promise<boolean> => {
    if (isBusy() || liveRef.current.backend !== 'volume3d' || !viewportRef.current?.isReady()) return false;
    const metadata = effectRecipeAsset(entry.id), frame = EFFECT_LIBRARY_FRAMES[entry.id];
    if (!frame) return false;
    const operationId = beginSceneOperation(`Préparation : ${entry.label}…`);
    let previous: VolumeSceneSessionSnapshot | null = null;
    let mutationStarted = false;
    try {
      let file: File | null = null;
      if (metadata) {
        const response = await fetch(`${import.meta.env.BASE_URL}scene-library/${metadata.fileName}`, { cache: 'no-store' });
        if (!response.ok) throw new Error(`Repère indisponible (${response.status}).`);
        file = await verifyEffectRecipeAsset(entry.id, await response.arrayBuffer());
      }
      if (!operationIsCurrent(operationId)) return false;
      previous = await captureCurrentScene(false, 'reset');
      if (!operationIsCurrent(operationId)) return false;
      let recipeAsset: VolumeSceneSessionSnapshot['assets'][number] | null = null;
      if (file) {
        const sourceFile = file;
        const reusable = previous.assets.find(asset => asset.files.length === 1 && asset.files[0].name === sourceFile.name);
        let assetId: string | undefined;
        if (reusable) {
          try { await verifyEffectRecipeAsset(entry.id, await reusable.files[0].arrayBuffer()); assetId = reusable.id; }
          catch { /* Register a fresh immutable asset rather than overwriting. */ }
        }
        if (!operationIsCurrent(operationId)) return false;
        assetId ??= await sceneAssetStore.registerFiles([file]);
        recipeAsset = { id: assetId, files: [file] };
      }
      if (!operationIsCurrent(operationId)) return false;
      const snapshot = createEffectRecipeScene(entry, controls, liveRef.current.quality,
        recipeAsset, FLAME_LAB_VERSION);
      recordLogicalHistory(`Charger ${entry.label}`, `effect-recipe:${entry.id}`, 0, true);
      mutationStarted = true;
      await restoreSnapshot(operationId, snapshot, `${entry.label} · ${metadata ? 'repère intégré · ' : ''}effet visuel.`);
      if (sceneOperationIdRef.current !== operationId) return false;
      viewportRef.current?.applyCameraPose({ ...frame, freeFly: false });
      seedRecipeCameraBookmarkA(frame);
      return true;
    } catch (error) {
      if (!operationIsCurrent(operationId)) return false;
      if (mutationStarted && previous) {
        try { await restoreSnapshot(operationId, previous, 'Scène précédente restaurée · champs réinitialisés.'); }
        catch { /* Preserve the original failure. */ }
      }
      finishSceneOperation(operationId, `Recette non chargée : ${volumeWorkspaceErrorMessage(error, 'repère indisponible')}. Vous pouvez réessayer.`);
      return false;
    }
  }, [beginSceneOperation, captureCurrentScene, finishSceneOperation, isBusy,
    operationIsCurrent, recordLogicalHistory, restoreSnapshot, viewportRef]);

  const applySceneLibrary = useCallback(async (id: SceneLibraryId, preparation?: SceneLibraryPreparation): Promise<boolean> => {
    if (isBusy() || liveRef.current.backend !== 'volume3d' || !viewportRef.current?.isReady()) return false;
    const entry = sceneLibraryEntry(id);
    const operationId = beginSceneOperation(`Préparation : ${entry.label}…`);
    let previous: VolumeSceneSessionSnapshot | null = null;
    let mutationStarted = false;
    let assetVerified = false;
    try {
      const preparedEntry = resolveSceneLibraryPreparation(entry, preparation);
      const metadata = SCENE_LIBRARY_ASSETS[id];
      const response = await fetch(`${import.meta.env.BASE_URL}scene-library/${metadata.fileName}`, { cache: 'no-store' });
      if (!response.ok) throw new Error(`Décor indisponible (${response.status}).`);
      const bytes = await response.arrayBuffer();
      const file = await verifySceneLibraryAsset(id, bytes);
      assetVerified = true;
      if (!operationIsCurrent(operationId)) return false;
      previous = await captureCurrentScene(false, 'reset');
      if (!operationIsCurrent(operationId)) return false;
      const reusable = await reusableSceneLibraryAsset(id, previous);
      if (!operationIsCurrent(operationId)) return false;
      const assetId = reusable?.id ?? await sceneAssetStore.registerFiles([file]);
      if (!operationIsCurrent(operationId)) return false;
      const live = liveRef.current;
      const snapshot = createSceneLibrarySnapshot(preparedEntry,
        controlsForVolumeQuality(DEFAULT_VOLUME_CONTROLS, live.quality), live.quality,
        { id: assetId, files: [file] }, FLAME_LAB_VERSION);
      recordLogicalHistory(`Charger ${entry.label}`, `scene-library:${id}`, 0, true);
      mutationStarted = true;
      await restoreSnapshot(operationId, snapshot, `${entry.label} prête · scène VFX · allumage manuel.`);
      if (sceneOperationIdRef.current !== operationId) return false;
      viewportRef.current?.applyCameraPose({ ...entry.camera, freeFly: false });
      seedRecipeCameraBookmarkA(entry.camera);
      return true;
    } catch (error) {
      if (!operationIsCurrent(operationId)) return false;
      if (!assetVerified) {
        finishSceneOperation(operationId,
          `Scène guidée non chargée : ${volumeWorkspaceErrorMessage(error, 'décor indisponible')}. Scène actuelle conservée ; vous pouvez réessayer.`);
        return false;
      }
      if (mutationStarted && previous) {
        try {
          await restoreSnapshot(operationId, previous, 'Scène précédente restaurée · champs réinitialisés.');
          setSceneStatus(`Scène guidée non chargée : ${volumeWorkspaceErrorMessage(error, 'décor indisponible')}. Scène précédente restaurée ; champs réinitialisés.`);
          return false;
        } catch { /* Report the original error if rollback also fails. */ }
      }
      failSceneOperation(operationId, error, 'Impossible de charger la scène guidée.');
      return false;
    }
  }, [beginSceneOperation, captureCurrentScene, failSceneOperation, finishSceneOperation, isBusy,
    operationIsCurrent, recordLogicalHistory, restoreSnapshot, viewportRef]);

  const applyChallenge=useCallback(async(id:ChallengeId):Promise<boolean>=>{
    if(isBusy()||liveRef.current.backend!=='volume3d'||!viewportRef.current?.isReady())return false;
    const definition=CHALLENGES.find(item=>item.id===id);if(!definition)return false;
    const operationId=beginSceneOperation(`Préparation du défi : ${definition.title}…`);let previous:VolumeSceneSessionSnapshot|null=null;let changed=false;
    try{
      const snapshot=createChallengeSnapshot(id,DEFAULT_VOLUME_CONTROLS,liveRef.current.quality,FLAME_LAB_VERSION);
      previous=await captureCurrentScene(false,'reset');if(!operationIsCurrent(operationId))return false;
      recordLogicalHistory(`Préparer le défi ${definition.title}`,`challenge:${id}`,0,true);changed=true;
      await restoreSnapshot(operationId,snapshot,'Défi prêt · clique sur Commencer.',false,async viewport=>{
        await viewport.prepareInteractiveMaterials();if(!operationIsCurrent(operationId))return;
        if(viewportRef.current!==viewport)throw Error('Le volume a changé.');
        if(!viewport.prepareChallenge(id))throw Error('Les états visuels du défi ne sont pas disponibles.');
        const camera=challengeCamera(id);viewport.applyCameraPose(camera);seedRecipeCameraBookmarkA(camera);
      });
      return sceneOperationIdRef.current===operationId;
    }catch(error){
      if(!operationIsCurrent(operationId))return false;
      if(changed&&previous){try{await restoreSnapshot(operationId,previous,'Scène précédente restaurée · champs réinitialisés.');return false;}catch{/* Preserve the original failure. */}}
      failSceneOperation(operationId,error,'Impossible de préparer le défi.');return false;
    }
  },[beginSceneOperation,captureCurrentScene,failSceneOperation,isBusy,operationIsCurrent,recordLogicalHistory,restoreSnapshot,viewportRef]);
  const beginChallenge=useCallback(()=>{
    if(isBusy()||!viewportRef.current?.beginChallenge())return false;
    setControls(current=>({...current,paused:false,emissionEnabled:true}));return true;
  },[isBusy,setControls,viewportRef]);

  const applySourceRecipe = useCallback(async (id: SourceRecipeId): Promise<boolean> => {
    if (isBusy() || liveRef.current.backend !== 'volume3d' || !viewportRef.current?.isReady()) return false;
    const entry = sourceRecipeEntry(id);
    const operationId = beginSceneOperation(`Préparation : ${entry.label}…`);
    let previous: VolumeSceneSessionSnapshot | null = null;
    let mutationStarted = false;
    try {
      const live = liveRef.current;
      const snapshot = createSourceRecipeSnapshot(id,
        controlsForVolumeQuality(DEFAULT_VOLUME_CONTROLS, live.quality), live.quality, FLAME_LAB_VERSION);
      previous = await captureCurrentScene(false, 'reset');
      if (!operationIsCurrent(operationId)) return false;
      recordLogicalHistory(`Charger ${entry.label}`, `source-recipe:${id}`, 0, true);
      mutationStarted = true;
      await restoreSnapshot(operationId, snapshot, `${entry.label} prêt · lancez la recette.`);
      if (sceneOperationIdRef.current !== operationId) return false;
      viewportRef.current?.applyCameraPose({ ...sourceRecipeCamera(id), freeFly: false });
      seedRecipeCameraBookmarkA(sourceRecipeCamera(id));
      return true;
    } catch (error) {
      if (!operationIsCurrent(operationId)) return false;
      if (mutationStarted && previous) {
        try {
          await restoreSnapshot(operationId, previous, 'Scène précédente restaurée · champs réinitialisés.');
          setSceneStatus(`Recette non chargée : ${volumeWorkspaceErrorMessage(error, 'source indisponible')}. Scène précédente restaurée ; champs réinitialisés.`);
          return false;
        } catch { /* Preserve the original failure when rollback also fails. */ }
      }
      failSceneOperation(operationId, error, 'Impossible de charger la recette.');
      return false;
    }
  }, [beginSceneOperation, captureCurrentScene, failSceneOperation, isBusy, operationIsCurrent, recordLogicalHistory, restoreSnapshot, viewportRef]);

  const startSourceRecipe = useCallback((): void => {
    if (isBusy()) return;
    recordLogicalHistory('Lancer la recette de source', 'source-recipe:start');
    setControls(current => ({ ...current, paused: false, emissionEnabled: true }));
  }, [isBusy, recordLogicalHistory, setControls]);

  const startSceneLibrary = useCallback((): void => {
    if (isBusy()) return;
    const live = liveRef.current;
    const entry = activeSceneLibraryEntry(live.emitterScene);
    if (!entry || sceneLibraryPhase(live.emitterScene, entry) !== 'ready') return;
    recordLogicalHistory(`Allumer ${entry.label}`, 'scene-library:start');
    const emitter = live.emitterScene.emitters.find((item) => item.id === sceneLibraryEmitterId(entry.id, entry.assetVersion));
    if (emitter && !emitter.settings.timelineEnabled) {
      issueEmitterCommand({ kind: 'update-settings', emitterId: emitter.id, patch: { timelineEnabled: true } });
    }
    setControls((current) => ({ ...current, paused: false, emissionEnabled: true, timelineEnabled: true }));
  }, [isBusy, issueEmitterCommand, recordLogicalHistory, setControls]);

  useEffect(() => {
    const handleHistoryShortcut = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (target?.isContentEditable || tag === 'input' || tag === 'textarea' || tag === 'select') {
        return;
      }
      if (!event.ctrlKey && !event.metaKey) return;
      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        void navigateSceneHistory(event.shiftKey ? 'redo' : 'undo');
      } else if (key === 'y') {
        event.preventDefault();
        void navigateSceneHistory('redo');
      }
    };
    window.addEventListener('keydown', handleHistoryShortcut);
    return () => window.removeEventListener('keydown', handleHistoryShortcut);
  }, [navigateSceneHistory]);

  useEffect(() => {
    window.addEventListener('blur', endLogicalHistoryGesture);
    window.addEventListener('pointerup', endLogicalHistoryGesture);
    window.addEventListener('pointercancel', endLogicalHistoryGesture);
    return () => {
      window.removeEventListener('blur', endLogicalHistoryGesture);
      window.removeEventListener('pointerup', endLogicalHistoryGesture);
      window.removeEventListener('pointercancel', endLogicalHistoryGesture);
    };
  }, [endLogicalHistoryGesture]);

  const sceneOperations = useMemo<VolumeSceneOperationAccess>(() => ({
    begin: beginSceneOperation,
    isCurrent: operationIsCurrent,
    finish: finishSceneOperation,
    fail: failSceneOperation,
  }), [
    beginSceneOperation,
    failSceneOperation,
    finishSceneOperation,
    operationIsCurrent,
  ]);

  const history = useMemo<VolumeLogicalHistoryActions>(() => ({
    record: recordLogicalHistory,
    beginGesture: beginLogicalHistoryGesture,
    endGesture: endLogicalHistoryGesture,
    navigate: navigateSceneHistory,
  }), [
    beginLogicalHistoryGesture,
    endLogicalHistoryGesture,
    navigateSceneHistory,
    recordLogicalHistory,
  ]);

  const actions = useMemo<VolumeSceneWorkspaceActions>(() => ({
    setEmitterScene,
    issueEmitterCommand,
    changeBackend,
    changeQuality,
    changeRealism,
    applyDomain,
    fitDomainToEmitter,
    requestEmitterImport,
    requestRegressionFixture,
    exportSceneBundle,
    importSceneBundle,
    confirmSceneImport,
    cancelSceneImport,
    saveSceneLocally,
    restoreSceneLocally,
    clearLocalScene,
    purgeOrphanedSceneAssets,
    createDefaultScene,
    applyPreset,
    applyEffectRecipe,
    applySceneLibrary,
    applySourceRecipe,
    applyChallenge,
    beginChallenge,
    startSourceRecipe,
    startSceneLibrary,
    restoreDefaults,
    handleInitialSceneRestored,
    resetRuntime,
  }), [
    applyDomain,
    applyPreset,
    applyEffectRecipe,
    applySceneLibrary,
    applySourceRecipe,
    applyChallenge,
    beginChallenge,
    startSourceRecipe,
    startSceneLibrary,
    changeBackend,
    changeQuality,
    changeRealism,
    clearLocalScene,
    createDefaultScene,
    exportSceneBundle,
    fitDomainToEmitter,
    handleInitialSceneRestored,
    importSceneBundle,
    confirmSceneImport,
    cancelSceneImport,
    issueEmitterCommand,
    purgeOrphanedSceneAssets,
    requestEmitterImport,
    requestRegressionFixture,
    resetRuntime,
    restoreDefaults,
    restoreSceneLocally,
    saveSceneLocally,
  ]);

  return {
    state: {
      emitterScene,
      emitterCommand,
      selectedEmitter,
      pendingRestore,
      importPreview,
      sceneStatus,
      history: historyState,
      assetGarbageCollection,
      resetToken,
      runtimeGeneration,
      realism,
    },
    history,
    actions,
    sceneOperations,
  };
}
