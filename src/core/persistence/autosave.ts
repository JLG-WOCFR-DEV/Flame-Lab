/** Explicit saves on logical edits, never on the animation/metrics loop. */
import { parseSceneDocument, serializeSceneDocument, SceneDocumentError, type SceneDocument } from './sceneDocument.ts';

export const AUTOSAVE_KEY = 'flame-core:scene:v1';
export type SceneStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type PersistenceResult<T> = { ok: true; value: T } | { ok: false; message: string };

// Accessing the localStorage getter itself can throw (private/blocked origin).
function storageOrDefault(storage?: SceneStorage): SceneStorage {
  const resolved = storage ?? globalThis.localStorage;
  if (!resolved) throw new Error('Stockage absent.');
  return resolved;
}

function failure(error: unknown, message: string): { ok: false; message: string } {
  return { ok: false, message: error instanceof SceneDocumentError ? error.message : message };
}

export function saveAutosave(document: unknown, storage?: SceneStorage): PersistenceResult<void> {
  try {
    // Serialize/validate completely before touching storage.
    const json = serializeSceneDocument(document);
    storageOrDefault(storage).setItem(AUTOSAVE_KEY, json);
    return { ok: true, value: undefined };
  } catch (error) {
    return failure(error, 'Sauvegarde locale impossible : stockage indisponible ou quota dépassé.');
  }
}

/** A corrupt entry is reported and retained until explicit deletion. */
export function loadAutosave(storage?: SceneStorage): PersistenceResult<SceneDocument | null> {
  try {
    const json = storageOrDefault(storage).getItem(AUTOSAVE_KEY);
    return { ok: true, value: json === null ? null : parseSceneDocument(json) };
  } catch (error) {
    return failure(error, 'Lecture de la sauvegarde locale impossible : stockage indisponible.');
  }
}

export function clearAutosave(storage?: SceneStorage): PersistenceResult<void> {
  try {
    storageOrDefault(storage).removeItem(AUTOSAVE_KEY);
    return { ok: true, value: undefined };
  } catch (error) {
    return failure(error, 'Suppression de la sauvegarde locale impossible : stockage indisponible.');
  }
}
