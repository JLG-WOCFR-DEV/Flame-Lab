import type {
  SceneAssetGarbageCollectionReport,
  SceneAssetOrphanInfo,
  VolumeSceneAssetSession,
  VolumeSceneDocument,
} from '../types';
import { collectVolumeSceneAssetIds, sanitizeVolumeSceneDocument } from './sceneDocument.ts';

const DATABASE_NAME = 'flame-lab-scene-assets';
const DATABASE_VERSION = 1;
const STORE_NAME = 'asset-bundles';
const AUTOSAVE_KEY = 'flame-lab:volume-scene:v11';
const CONSUMPTION_AUTOSAVE_KEY = 'flame-lab:volume-scene:v10';
const OPTICAL_AUTOSAVE_KEY = 'flame-lab:volume-scene:v9';
const DIRECTIONAL_AUTOSAVE_KEY = 'flame-lab:volume-scene:v8';
const FLOW_FORCES_AUTOSAVE_KEY = 'flame-lab:volume-scene:v7';
const WOOD_VFX_AUTOSAVE_KEY = 'flame-lab:volume-scene:v6';
const FLOOR_FILM_AUTOSAVE_KEY = 'flame-lab:volume-scene:v5';
const PREVIOUS_AUTOSAVE_KEY = 'flame-lab:volume-scene:v4';
const MATERIAL_AUTOSAVE_KEY = 'flame-lab:volume-scene:v3';
const LEGACY_AUTOSAVE_KEY = 'flame-lab:volume-scene:v2';
const OLDEST_AUTOSAVE_KEY = 'flame-lab:volume-scene:v1';
const MAX_FILES = 256;
const MAX_BYTES = 256 * 1024 * 1024;
const ASSET_ID_PATTERN = /^[a-zA-Z0-9._-]{1,120}$/;

interface StoredAssetFile {
  name: string;
  type: string;
  lastModified: number;
  relativePath: string;
  blob: Blob;
}

interface StoredAssetBundle {
  id: string;
  createdAt: string;
  files: StoredAssetFile[];
}

interface AssetRecord {
  id: string;
  createdAt: string;
  fileCount: number;
  byteLength: number;
  inMemory: boolean;
  persisted: boolean;
}

function relativePathOf(file: File): string {
  return 'webkitRelativePath' in file
    ? String((file as File & { webkitRelativePath?: string }).webkitRelativePath ?? '')
    : '';
}

function cloneFile(file: File, relativePath = relativePathOf(file)): File {
  const clone = new File([file], file.name, {
    type: file.type,
    lastModified: file.lastModified,
  });
  if (relativePath) {
    Object.defineProperty(clone, 'webkitRelativePath', {
      value: relativePath,
      configurable: true,
    });
  }
  return clone;
}

function filesByteLength(files: readonly File[]): number {
  return files.reduce((sum, file) => sum + file.size, 0);
}

function storedFilesByteLength(files: readonly StoredAssetFile[]): number {
  return files.reduce((sum, file) => sum + file.blob.size, 0);
}

function assertBundleLimits(files: readonly File[]): void {
  if (files.length === 0) throw new Error('Le bundle de modèle ne contient aucun fichier.');
  if (files.length > MAX_FILES) {
    throw new Error(`Bundle trop volumineux : ${files.length} fichiers, ${MAX_FILES} maximum.`);
  }
  const bytes = filesByteLength(files);
  if (!Number.isSafeInteger(bytes) || bytes > MAX_BYTES) {
    throw new Error(
      `Bundle trop volumineux : ${(bytes / (1024 * 1024)).toFixed(1)} MiB, `
      + `${MAX_BYTES / (1024 * 1024)} MiB maximum.`,
    );
  }
}

function createAssetId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `asset-${crypto.randomUUID()}`;
  }
  return `asset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponible dans ce navigateur.'));
      return;
    }
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Ouverture IndexedDB impossible.'));
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, mode);
      let requestResult: T;
      let requestSucceeded = false;
      let settled = false;
      const rejectOnce = (error: Error): void => {
        if (settled) return;
        settled = true;
        reject(error);
      };
      const request = operation(transaction.objectStore(STORE_NAME));
      request.onsuccess = () => {
        requestResult = request.result;
        requestSucceeded = true;
      };
      request.onerror = () => rejectOnce(
        request.error ?? new Error('Opération IndexedDB impossible.'),
      );
      transaction.onabort = () => rejectOnce(
        transaction.error ?? new Error('Transaction IndexedDB annulée.'),
      );
      transaction.onerror = () => rejectOnce(
        transaction.error ?? new Error('Transaction IndexedDB impossible.'),
      );
      transaction.oncomplete = () => {
        if (settled) return;
        if (!requestSucceeded) {
          rejectOnce(new Error('Transaction IndexedDB terminée sans résultat.'));
          return;
        }
        settled = true;
        resolve(requestResult!);
      };
    });
  } finally {
    database.close();
  }
}

async function deleteStoredBundles(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      for (const id of ids) store.delete(id);
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(
        transaction.error ?? new Error('Purge IndexedDB annulée.'),
      );
      transaction.onerror = () => reject(
        transaction.error ?? new Error('Purge IndexedDB impossible.'),
      );
    });
  } finally {
    database.close();
  }
}

function fileToStored(file: File): StoredAssetFile {
  return {
    name: file.name,
    type: file.type,
    lastModified: file.lastModified,
    relativePath: relativePathOf(file),
    blob: file.slice(0, file.size, file.type),
  };
}

function storedToFile(file: StoredAssetFile): File {
  return cloneFile(new File([file.blob], file.name, {
    type: file.type,
    lastModified: file.lastModified,
  }), file.relativePath);
}

export function computeOrphanAssetIds(
  knownIds: Iterable<string>,
  referencedIds: Iterable<string>,
): string[] {
  const referenced = new Set(referencedIds);
  return [...new Set(knownIds)]
    .filter((id) => ASSET_ID_PATTERN.test(id) && !referenced.has(id))
    .sort();
}

export function buildSceneAssetGarbageCollectionReport(
  recordsInput: readonly AssetRecord[],
  referencedIdsInput: Iterable<string>,
  available = true,
): SceneAssetGarbageCollectionReport {
  const referencedAssetIds = [...new Set(referencedIdsInput)]
    .filter((id) => ASSET_ID_PATTERN.test(id))
    .sort();
  const referenced = new Set(referencedAssetIds);
  const records = [...recordsInput]
    .filter((record) => ASSET_ID_PATTERN.test(record.id))
    .sort((left, right) => left.id.localeCompare(right.id));
  const persistentAssetIds: string[] = [];
  const orphans: SceneAssetOrphanInfo[] = [];
  for (const record of records) {
    if (record.persisted) persistentAssetIds.push(record.id);
    if (!referenced.has(record.id)) orphans.push({ ...record });
  }
  return {
    available,
    analyzedAt: new Date().toISOString(),
    persistentAssetIds,
    referencedAssetIds,
    orphanedAssetIds: orphans.map((record) => record.id),
    deletedAssetIds: [],
    failedAssetIds: [],
    persistentBytes: records
      .filter((record) => record.persisted)
      .reduce((sum, record) => sum + record.byteLength, 0),
    orphanedBytes: orphans.reduce((sum, record) => sum + record.byteLength, 0),
    deletedBytes: 0,
    orphans,
  };
}

export function selectSceneAssetPurgeCandidates(
  report: SceneAssetGarbageCollectionReport,
  expectedOrphanIdsInput?: Iterable<string>,
): SceneAssetOrphanInfo[] {
  const expected = expectedOrphanIdsInput
    ? new Set([...expectedOrphanIdsInput].filter((id) => ASSET_ID_PATTERN.test(id)))
    : null;
  return report.orphans.filter((orphan) => !expected || expected.has(orphan.id));
}

export class SceneAssetStore {
  private readonly memory = new Map<string, File[]>();
  private readonly memoryCreatedAt = new Map<string, string>();
  private readonly persistentIds = new Set<string>();

  async registerFiles(filesInput: readonly File[], preferredId?: string): Promise<string> {
    const files = filesInput.map((file) => cloneFile(file));
    assertBundleLimits(files);
    const id = preferredId ?? createAssetId();
    if (!ASSET_ID_PATTERN.test(id)) {
      throw new Error(`Identifiant d’asset invalide : ${id}.`);
    }
    const createdAt = this.memoryCreatedAt.get(id) ?? new Date().toISOString();
    this.memory.set(id, files);
    this.memoryCreatedAt.set(id, createdAt);
    const stored: StoredAssetBundle = {
      id,
      createdAt,
      files: files.map(fileToStored),
    };
    try {
      await withStore('readwrite', (store) => store.put(stored));
      this.persistentIds.add(id);
    } catch {
      this.persistentIds.delete(id);
      // Memory retention remains valid for the current session even when the
      // browser blocks IndexedDB (private mode, policy or quota).
    }
    return id;
  }

  async getFiles(id: string): Promise<File[] | null> {
    const memoryFiles = this.memory.get(id);
    if (memoryFiles) return memoryFiles.map((file) => cloneFile(file));
    try {
      const stored = await withStore<StoredAssetBundle | undefined>(
        'readonly',
        (store) => store.get(id),
      );
      if (!stored) return null;
      const files = stored.files.map(storedToFile);
      assertBundleLimits(files);
      this.memory.set(id, files);
      this.memoryCreatedAt.set(id, stored.createdAt);
      this.persistentIds.add(id);
      return files.map((file) => cloneFile(file));
    } catch {
      return null;
    }
  }

  async resolveSceneAssets(document: VolumeSceneDocument): Promise<VolumeSceneAssetSession[]> {
    return Promise.all(collectVolumeSceneAssetIds(document).map(async (id) => {
      const files = await this.getFiles(id);
      if (!files) {
        throw new Error(
          `Asset ${id} introuvable. Réimportez le projet portable ou les fichiers source du modèle.`,
        );
      }
      return { id, files };
    }));
  }

  isAssetPersisted(id: string): boolean {
    return this.persistentIds.has(id);
  }

  getNonPersistentSceneAssetIds(document: VolumeSceneDocument): string[] {
    return collectVolumeSceneAssetIds(document).filter((id) => !this.persistentIds.has(id));
  }

  async listStoredBundles(): Promise<StoredAssetBundle[]> {
    const bundles = await withStore<StoredAssetBundle[]>(
      'readonly',
      (store) => store.getAll(),
    );
    return bundles.filter((bundle) => (
      bundle
      && ASSET_ID_PATTERN.test(bundle.id)
      && Array.isArray(bundle.files)
    ));
  }

  async listStoredAssetIds(): Promise<string[]> {
    return (await this.listStoredBundles()).map((bundle) => bundle.id).sort();
  }

  private async collectAssetRecords(): Promise<{ available: boolean; records: AssetRecord[] }> {
    const records = new Map<string, AssetRecord>();
    let available = true;
    try {
      for (const bundle of await this.listStoredBundles()) {
        records.set(bundle.id, {
          id: bundle.id,
          createdAt: bundle.createdAt,
          fileCount: bundle.files.length,
          byteLength: storedFilesByteLength(bundle.files),
          inMemory: this.memory.has(bundle.id),
          persisted: true,
        });
        this.persistentIds.add(bundle.id);
      }
    } catch {
      available = false;
    }
    for (const [id, files] of this.memory) {
      const existing = records.get(id);
      records.set(id, {
        id,
        createdAt: existing?.createdAt ?? this.memoryCreatedAt.get(id) ?? new Date().toISOString(),
        fileCount: files.length,
        byteLength: filesByteLength(files),
        inMemory: true,
        persisted: existing?.persisted ?? this.persistentIds.has(id),
      });
    }
    return { available, records: [...records.values()] };
  }

  async analyzeGarbageCollection(
    referencedIdsInput: Iterable<string>,
  ): Promise<SceneAssetGarbageCollectionReport> {
    const { available, records } = await this.collectAssetRecords();
    return buildSceneAssetGarbageCollectionReport(records, referencedIdsInput, available);
  }

  async purgeOrphanedAssets(
    referencedIdsInput: Iterable<string>,
    expectedOrphanIdsInput?: Iterable<string>,
  ): Promise<SceneAssetGarbageCollectionReport> {
    const analysis = await this.analyzeGarbageCollection(referencedIdsInput);
    const candidates = selectSceneAssetPurgeCandidates(analysis, expectedOrphanIdsInput);
    const persistedCandidates = candidates.reduce<string[]>((ids, orphan) => {
      if (orphan.persisted) ids.push(orphan.id);
      return ids;
    }, []);
    const failedAssetIds: string[] = [];
    let persistedDeleted = new Set<string>();
    if (persistedCandidates.length > 0) {
      if (!analysis.available) {
        failedAssetIds.push(...persistedCandidates);
      } else {
        try {
          await deleteStoredBundles(persistedCandidates);
          persistedDeleted = new Set(persistedCandidates);
        } catch {
          failedAssetIds.push(...persistedCandidates);
        }
      }
    }

    const deletedAssetIds: string[] = [];
    let deletedBytes = 0;
    for (const orphan of candidates) {
      const canDelete = !orphan.persisted || persistedDeleted.has(orphan.id);
      if (!canDelete) continue;
      this.memory.delete(orphan.id);
      this.memoryCreatedAt.delete(orphan.id);
      this.persistentIds.delete(orphan.id);
      deletedAssetIds.push(orphan.id);
      deletedBytes += orphan.byteLength;
    }
    return {
      ...analysis,
      deletedAssetIds,
      failedAssetIds: [...new Set(failedAssetIds)].sort(),
      deletedBytes,
    };
  }

  saveAutosave(document: VolumeSceneDocument): boolean {
    try {
      if (typeof localStorage === 'undefined') return false;
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(document));
      // Retire the superseded single autosave only after the v11 write succeeds.
      // Otherwise stale legacy records would retain untracked asset references.
      localStorage.removeItem(CONSUMPTION_AUTOSAVE_KEY);
      localStorage.removeItem(OPTICAL_AUTOSAVE_KEY);
      localStorage.removeItem(DIRECTIONAL_AUTOSAVE_KEY);
      localStorage.removeItem(FLOW_FORCES_AUTOSAVE_KEY);
      localStorage.removeItem(WOOD_VFX_AUTOSAVE_KEY);
      localStorage.removeItem(FLOOR_FILM_AUTOSAVE_KEY);
      localStorage.removeItem(PREVIOUS_AUTOSAVE_KEY);
      localStorage.removeItem(MATERIAL_AUTOSAVE_KEY);
      localStorage.removeItem(LEGACY_AUTOSAVE_KEY);
      localStorage.removeItem(OLDEST_AUTOSAVE_KEY);
      return true;
    } catch {
      return false;
    }
  }

  hasAutosave(): boolean {
    try {
      return typeof localStorage !== 'undefined'
        && (localStorage.getItem(AUTOSAVE_KEY) !== null
          || localStorage.getItem(CONSUMPTION_AUTOSAVE_KEY) !== null
          || localStorage.getItem(OPTICAL_AUTOSAVE_KEY) !== null
          || localStorage.getItem(DIRECTIONAL_AUTOSAVE_KEY) !== null
          || localStorage.getItem(FLOW_FORCES_AUTOSAVE_KEY) !== null
          || localStorage.getItem(WOOD_VFX_AUTOSAVE_KEY) !== null
          || localStorage.getItem(FLOOR_FILM_AUTOSAVE_KEY) !== null
          || localStorage.getItem(PREVIOUS_AUTOSAVE_KEY) !== null
          || localStorage.getItem(MATERIAL_AUTOSAVE_KEY) !== null
          || localStorage.getItem(LEGACY_AUTOSAVE_KEY) !== null
          || localStorage.getItem(OLDEST_AUTOSAVE_KEY) !== null);
    } catch {
      return false;
    }
  }

  loadAutosave(defaultControls: VolumeSceneDocument['controls']): VolumeSceneDocument | null {
    try {
      if (typeof localStorage === 'undefined') return null;
      const serialized = localStorage.getItem(AUTOSAVE_KEY)
        ?? localStorage.getItem(CONSUMPTION_AUTOSAVE_KEY)
        ?? localStorage.getItem(OPTICAL_AUTOSAVE_KEY)
        ?? localStorage.getItem(DIRECTIONAL_AUTOSAVE_KEY)
        ?? localStorage.getItem(FLOW_FORCES_AUTOSAVE_KEY)
        ?? localStorage.getItem(WOOD_VFX_AUTOSAVE_KEY)
        ?? localStorage.getItem(FLOOR_FILM_AUTOSAVE_KEY)
        ?? localStorage.getItem(PREVIOUS_AUTOSAVE_KEY)
        ?? localStorage.getItem(MATERIAL_AUTOSAVE_KEY)
        ?? localStorage.getItem(LEGACY_AUTOSAVE_KEY)
        ?? localStorage.getItem(OLDEST_AUTOSAVE_KEY);
      if (!serialized) return null;
      return sanitizeVolumeSceneDocument(JSON.parse(serialized), defaultControls);
    } catch {
      return null;
    }
  }

  clearAutosave(): boolean {
    try {
      if (typeof localStorage === 'undefined') return false;
      localStorage.removeItem(AUTOSAVE_KEY);
      localStorage.removeItem(CONSUMPTION_AUTOSAVE_KEY);
      localStorage.removeItem(OPTICAL_AUTOSAVE_KEY);
      localStorage.removeItem(DIRECTIONAL_AUTOSAVE_KEY);
      localStorage.removeItem(FLOW_FORCES_AUTOSAVE_KEY);
      localStorage.removeItem(WOOD_VFX_AUTOSAVE_KEY);
      localStorage.removeItem(FLOOR_FILM_AUTOSAVE_KEY);
      localStorage.removeItem(PREVIOUS_AUTOSAVE_KEY);
      localStorage.removeItem(MATERIAL_AUTOSAVE_KEY);
      localStorage.removeItem(LEGACY_AUTOSAVE_KEY);
      localStorage.removeItem(OLDEST_AUTOSAVE_KEY);
      return true;
    } catch {
      return false;
    }
  }
}

export const sceneAssetStore = new SceneAssetStore();
