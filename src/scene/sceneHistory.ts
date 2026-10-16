import { parseDirectionalSource } from '../volume/directionalSource.ts';
import { parseAuthoredFlowForces } from '../volume/authoredFlowForces.ts';
import type { VolumeSceneDocument } from '../types';
import { collectVolumeSceneAssetIds } from './sceneDocument.ts';

export interface SceneHistoryState {
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  nextUndoLabel: string | null;
  nextRedoLabel: string | null;
}

interface SceneHistoryEntry {
  document: VolumeSceneDocument;
  label: string;
  fingerprint: string;
}

interface PushOptions {
  label: string;
  key?: string;
  now?: number;
  coalesceMs?: number;
}

interface GestureOptions {
  label: string;
  key?: string;
  /**
   * A panel-level range gesture does not know the logical control key before
   * its first input event. Let it claim that first mutation, then hold the
   * checkpoint until the gesture closes.
   */
  matchAnyKey?: boolean;
}

interface ActiveGesture {
  document: VolumeSceneDocument;
  label: string;
  key: string;
  matchAnyKey: boolean;
  committed: boolean;
}

function cloneDocument(document: VolumeSceneDocument): VolumeSceneDocument {
  return {
    ...document,
    realism: { ...document.realism },
    controls: { ...document.controls, ...(document.controls.flowForces ? { flowForces: parseAuthoredFlowForces(document.controls.flowForces) } : {}) },
    emitters: document.emitters.map((emitter) => ({
      ...emitter,
      selectedPrimitiveIds: [...emitter.selectedPrimitiveIds],
      material: {
        ...emitter.material,
        overrides: { ...emitter.material.overrides },
      },
      settings: { ...emitter.settings, ...(emitter.settings.directionalSource ? { directionalSource: parseDirectionalSource(emitter.settings.directionalSource) } : {}) },
      transform: {
        position: [...emitter.transform.position],
        quaternion: [...emitter.transform.quaternion],
        scale: [...emitter.transform.scale],
      },
    })),
  };
}

function fingerprintDocument(document: VolumeSceneDocument): string {
  return JSON.stringify({
    ...document,
    appVersion: '',
    savedAt: '',
  });
}

export class VolumeSceneHistory {
  private readonly capacity: number;
  private readonly past: SceneHistoryEntry[] = [];
  private readonly future: SceneHistoryEntry[] = [];
  private lastKey = '';
  private lastPushAt = Number.NEGATIVE_INFINITY;
  private activeGesture: ActiveGesture | null = null;

  constructor(capacity = 48) {
    this.capacity = Math.max(1, Math.min(256, Math.floor(capacity)));
  }

  push(document: VolumeSceneDocument, {
    label,
    key = label,
    now = Date.now(),
    coalesceMs = 0,
  }: PushOptions): boolean {
    const gesture = this.activeGesture;
    if (gesture && (gesture.matchAnyKey || gesture.key === key)) {
      if (gesture.committed) return false;
      gesture.committed = true;
      return this.pushCheckpoint(gesture.document, gesture.label, gesture.key, now);
    }
    if (gesture) this.endGesture();

    // Coalesce before fingerprinting: a dense drag must not serialize the
    // whole document on every input. Refresh the timestamp so the coalescing
    // window follows the gesture rather than its first input event.
    if (
      key === this.lastKey
      && Number.isFinite(now)
      && now - this.lastPushAt >= 0
      && now - this.lastPushAt <= Math.max(0, coalesceMs)
    ) {
      this.lastPushAt = now;
      return false;
    }
    const fingerprint = fingerprintDocument(document);
    const last = this.past[this.past.length - 1];
    if (last?.fingerprint === fingerprint) return false;
    return this.pushCheckpoint(document, label, key, now, fingerprint);
  }

  /** Start an explicit user gesture. The snapshot is written lazily on its first mutation. */
  beginGesture(document: VolumeSceneDocument, {
    label,
    key = label,
    matchAnyKey = false,
  }: GestureOptions): void {
    if (this.activeGesture?.key === key) return;
    this.resetCoalescing();
    this.activeGesture = {
      document: cloneDocument(document),
      label: label.slice(0, 160) || 'Modification de scène',
      key,
      matchAnyKey,
      committed: false,
    };
  }

  /** Close a gesture on pointer, focus, or keyboard termination. */
  endGesture(key?: string): boolean {
    if (!this.activeGesture) return false;
    if (key && this.activeGesture.key !== key) return false;
    this.activeGesture = null;
    this.lastKey = '';
    this.lastPushAt = Number.NEGATIVE_INFINITY;
    return true;
  }

  peekUndo(): VolumeSceneDocument | null {
    const entry = this.past[this.past.length - 1];
    return entry ? cloneDocument(entry.document) : null;
  }

  peekRedo(): VolumeSceneDocument | null {
    const entry = this.future[this.future.length - 1];
    return entry ? cloneDocument(entry.document) : null;
  }

  commitUndo(current: VolumeSceneDocument): VolumeSceneDocument | null {
    const target = this.past.pop();
    if (!target) return null;
    this.future.push({
      document: cloneDocument(current),
      label: target.label,
      fingerprint: fingerprintDocument(current),
    });
    this.resetCoalescing();
    return cloneDocument(target.document);
  }

  commitRedo(current: VolumeSceneDocument): VolumeSceneDocument | null {
    const target = this.future.pop();
    if (!target) return null;
    this.past.push({
      document: cloneDocument(current),
      label: target.label,
      fingerprint: fingerprintDocument(current),
    });
    if (this.past.length > this.capacity) this.past.shift();
    this.resetCoalescing();
    return cloneDocument(target.document);
  }

  clear(): void {
    this.past.length = 0;
    this.future.length = 0;
    this.resetCoalescing();
  }

  getState(): SceneHistoryState {
    return {
      canUndo: this.past.length > 0,
      canRedo: this.future.length > 0,
      undoCount: this.past.length,
      redoCount: this.future.length,
      nextUndoLabel: this.past[this.past.length - 1]?.label ?? null,
      nextRedoLabel: this.future[this.future.length - 1]?.label ?? null,
    };
  }

  getReferencedAssetIds(): string[] {
    const ids = new Set<string>();
    for (const entry of [...this.past, ...this.future]) {
      for (const id of collectVolumeSceneAssetIds(entry.document)) ids.add(id);
    }
    return [...ids].sort();
  }

  getDocuments(): VolumeSceneDocument[] {
    return [...this.past, ...this.future].map((entry) => cloneDocument(entry.document));
  }

  private resetCoalescing(): void {
    this.lastKey = '';
    this.lastPushAt = Number.NEGATIVE_INFINITY;
    this.activeGesture = null;
  }

  private pushCheckpoint(
    document: VolumeSceneDocument,
    label: string,
    key: string,
    now: number,
    fingerprint = fingerprintDocument(document),
  ): boolean {
    const last = this.past[this.past.length - 1];
    if (last?.fingerprint === fingerprint) return false;
    this.past.push({
      document: cloneDocument(document),
      label: label.slice(0, 160) || 'Modification de scène',
      fingerprint,
    });
    if (this.past.length > this.capacity) this.past.shift();
    this.future.length = 0;
    this.lastKey = key;
    this.lastPushAt = now;
    return true;
  }
}
