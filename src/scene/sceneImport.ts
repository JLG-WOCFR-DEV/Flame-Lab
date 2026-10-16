import type {
  VolumeFieldMigrationMode, VolumeFieldMigrationReport, VolumeFieldTransferMode,
  VolumeQuality, VolumeSceneSessionSnapshot,
} from '../types';

/** UI metadata only: the decoded field buffers remain outside React state. */
export interface SceneImportPreview {
  operationId: number;
  fileName: string;
  emitterCount: number;
  quality: VolumeQuality;
  hasFields: boolean;
  capturedAtSimulationTime: number | null;
  resumeSimulationTime: number;
  sourceGrid: readonly [number, number, number] | null;
  savedMigrationMode: VolumeFieldMigrationMode;
}

export type SceneImportChoice = 'resume' | 'reset';
export type SceneImportTransfer = Exclude<VolumeFieldMigrationMode, 'reset'>;

/** One decoded file at a time; stale dialog handlers cannot consume a new one. */
export class SceneImportReview {
  private pending: { operationId: number; snapshot: VolumeSceneSessionSnapshot } | null = null;

  stage(operationId: number, snapshot: VolumeSceneSessionSnapshot): void {
    this.pending = { operationId, snapshot };
  }

  choose(operationId: number, choice: SceneImportChoice, transfer: SceneImportTransfer) {
    if (this.pending?.operationId !== operationId) return null;
    const snapshot = prepareSceneImport(this.pending.snapshot, choice, transfer);
    this.pending = null;
    return snapshot;
  }

  cancel(operationId: number): boolean {
    if (this.pending?.operationId !== operationId) return false;
    this.pending = null;
    return true;
  }
}

/** Completed GPU uploads/clears, observed by the viewport adapter. No readback. */
export interface SceneRestoreReceipt {
  mode: VolumeFieldTransferMode;
  simulationTimeSeconds: number;
  relativeSmokeMassError: number | null;
}

export function describeSceneImport(
  snapshot: VolumeSceneSessionSnapshot, fileName: string, operationId: number,
): SceneImportPreview {
  return {
    operationId, fileName, emitterCount: snapshot.document.emitters.length,
    quality: snapshot.document.quality,
    hasFields: Boolean(snapshot.fields),
    capturedAtSimulationTime: snapshot.fields?.capturedAtSimulationTime ?? null,
    resumeSimulationTime: Math.max(snapshot.document.simulationTime, snapshot.fields?.capturedAtSimulationTime ?? 0),
    sourceGrid: snapshot.fields?.sourceGrid ?? null,
    savedMigrationMode: snapshot.document.fieldMigrationMode,
  };
}

export function prepareSceneImport(
  snapshot: VolumeSceneSessionSnapshot, choice: SceneImportChoice,
  transfer: SceneImportTransfer,
): VolumeSceneSessionSnapshot {
  if (choice === 'resume' && !snapshot.fields) {
    throw new Error('Ce fichier ne contient pas d’état volumétrique à reprendre.');
  }
  const reset = choice === 'reset';
  return {
    ...snapshot,
    document: {
      ...snapshot.document,
      controls: { ...snapshot.document.controls, paused: true },
      fieldMigrationMode: reset ? 'reset' : transfer,
      simulationTime: reset ? 0 : Math.max(snapshot.document.simulationTime, snapshot.fields!.capturedAtSimulationTime),
      timelineClearTriggered: reset ? false : snapshot.document.timelineClearTriggered,
      emitters: reset ? snapshot.document.emitters.map((emitter) => ({
        ...emitter,
        timelineIgniteTriggered: false,
        timelineExtinguishTriggered: false,
        ...(emitter.settings.timelineEnabled ? { lifecycle: 'off' as const, envelope: 0 } : {}),
      })) : snapshot.document.emitters,
    },
    ...(reset ? { visualFloorStain: undefined } : {}),
  };
}

export function sceneRestoreReceipt(
  report: VolumeFieldMigrationReport | null, simulationTimeSeconds: number,
): SceneRestoreReceipt {
  return {
    mode: report?.mode ?? 'reset',
    simulationTimeSeconds,
    relativeSmokeMassError: report?.mode === 'conservative'
      && Number.isFinite(report.relativeSmokeMassErrorAfter)
      ? report.relativeSmokeMassErrorAfter : null,
  };
}

export function sceneImportCompletionMessage(
  snapshot: VolumeSceneSessionSnapshot, receipt: SceneRestoreReceipt | null,
): string {
  const prefix = `Scène chargée · ${snapshot.document.emitters.length} émetteur(s)`;
  if (!receipt) return `${prefix} · résultat des champs non confirmé.`;
  const fieldLabel = receipt.mode === 'direct'
    ? 'état capturé restauré sans changement de grille'
    : receipt.mode === 'stretch'
      ? 'état restauré par voisin le plus proche'
      : receipt.mode === 'conservative'
        ? `fumée remappée · masse globale${receipt.relativeSmokeMassError === null ? '' : ` · erreur ${(receipt.relativeSmokeMassError * 100).toFixed(3)} %`}`
        : 'feu et fumée réinitialisés';
  const time = receipt.simulationTimeSeconds.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
  return `${prefix} · ${fieldLabel} · ${snapshot.document.controls.paused ? 'en pause à' : 'temps simulé'} ${time} s.`;
}
