import type {
  VolumeControls,
  VolumeFieldSnapshot,
  VolumeFieldTextureSnapshot,
  VolumeSceneDocument,
  VolumeSceneSessionSnapshot,
} from '../types';
import { assertVolumeDyeLayout, assertVolumeFieldSnapshot } from '../volume/fieldMigration.ts';
import { mapWithConcurrency } from '../utils/mapWithConcurrency.ts';
import { assertSha256Hex, equalSha256Hex, sha256Hex } from './checksum.ts';
import { sceneAssetStore } from './SceneAssetStore.ts';
import {
  VOLUME_SCENE_BUNDLE_EXTENSION,
  VOLUME_SCENE_BUNDLE_LEGACY_VERSION,
  VOLUME_SCENE_BUNDLE_MIME,
  VOLUME_SCENE_BUNDLE_VERSION,
} from './sceneBundleMetadata.ts';
import { collectVolumeSceneAssetIds, sanitizeVolumeSceneDocument } from './sceneDocument.ts';

export {
  VOLUME_SCENE_BUNDLE_EXTENSION,
  VOLUME_SCENE_BUNDLE_LEGACY_VERSION,
  VOLUME_SCENE_BUNDLE_MIME,
  VOLUME_SCENE_BUNDLE_VERSION,
};
// Portable binary manifest followed by raw asset and optional RGBA16F chunks.
// Version 2 adds SHA-256 integrity for every payload chunk.

const MAGIC_TEXT = 'FLAMELAB';
const MAGIC = new TextEncoder().encode(MAGIC_TEXT);
const PREFIX_BYTES = 16;
const MAX_MANIFEST_BYTES = 8 * 1024 * 1024;
const MAX_BUNDLE_BYTES = 768 * 1024 * 1024;
const MAX_ASSET_BUNDLES = 8;
const MAX_ASSET_FILES = 256;
const MAX_ASSET_BYTES = 512 * 1024 * 1024;
const MAX_SINGLE_ASSET_BYTES = 256 * 1024 * 1024;
const MAX_FIELD_BYTES = 256 * 1024 * 1024;
const ASSET_ID_PATTERN = /^[a-zA-Z0-9._-]{1,120}$/;

interface BundleChunkDescriptor {
  offset: number;
  length: number;
  sha256?: string;
}

interface BundleFileDescriptor extends BundleChunkDescriptor {
  name: string;
  type: string;
  lastModified: number;
  relativePath: string;
}

interface BundleAssetDescriptor {
  id: string;
  files: BundleFileDescriptor[];
}

interface BundleFieldTextureDescriptor extends BundleChunkDescriptor {
  grid: readonly [number, number, number];
  bytesPerRow: number;
}

interface VolumeSceneBundleManifest {
  kind: 'flame-lab-volume-bundle';
  schemaVersion: 1 | 2;
  createdAt: string;
  scene: VolumeSceneDocument;
  assets: BundleAssetDescriptor[];
  fields?: {
    format: 'rgba16float';
    dyeLayout?: VolumeFieldSnapshot['dyeLayout'];
    sourceGrid: readonly [number, number, number];
    domainWorldSize?: readonly [number, number, number];
    capturedAtSimulationTime: number;
    velocity: BundleFieldTextureDescriptor;
    dye: BundleFieldTextureDescriptor;
  };
  payloadBytes: number;
}

interface EncodeBundleOptions {
  includeFields?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function relativePathOf(file: File): string {
  return 'webkitRelativePath' in file
    ? String((file as File & { webkitRelativePath?: string }).webkitRelativePath ?? '')
    : '';
}

function normalizeRelativePath(path: string, fallbackName: string): string {
  const normalized = path.replaceAll('\\', '/').replace(/^\.\//, '');
  const segments = normalized.split('/').filter(Boolean);
  if (
    normalized.startsWith('/')
    || segments.some((segment) => segment === '..' || segment === '.')
    || /[\0-\x1f\x7f]/.test(normalized)
  ) {
    return fallbackName;
  }
  return segments.join('/') || fallbackName;
}

function cloneFileWithRelativePath(
  source: Blob,
  descriptor: Pick<BundleFileDescriptor, 'name' | 'type' | 'lastModified' | 'relativePath'>,
): File {
  const safeName = descriptor.name.replaceAll(/[\\/\0-\x1f\x7f]/g, '_').slice(0, 255)
    || 'asset.bin';
  const file = new File([source], safeName, {
    type: descriptor.type.slice(0, 160),
    lastModified: Number.isFinite(descriptor.lastModified)
      ? descriptor.lastModified
      : Date.now(),
  });
  const relativePath = normalizeRelativePath(descriptor.relativePath, safeName);
  if (relativePath !== safeName) {
    Object.defineProperty(file, 'webkitRelativePath', {
      value: relativePath,
      configurable: true,
    });
  }
  return file;
}

function assertSafeInteger(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} doit être un entier positif sûr.`);
  }
  return value;
}

function assertChunk(
  value: unknown,
  payloadBytes: number,
  label: string,
  requireChecksum: boolean,
): BundleChunkDescriptor {
  if (!isRecord(value)) throw new Error(`${label} absent ou invalide.`);
  const offset = assertSafeInteger(value.offset, `${label}.offset`);
  const length = assertSafeInteger(value.length, `${label}.length`);
  if (offset > payloadBytes || length > payloadBytes - offset) {
    throw new Error(`${label} dépasse la taille du payload du bundle.`);
  }
  const sha256 = requireChecksum
    ? assertSha256Hex(value.sha256, `${label}.sha256`)
    : typeof value.sha256 === 'string' && /^[0-9a-f]{64}$/.test(value.sha256)
      ? value.sha256
      : undefined;
  return { offset, length, ...(sha256 ? { sha256 } : {}) };
}

function assertGrid(value: unknown, label: string): [number, number, number] {
  if (!Array.isArray(value) || value.length < 3) {
    throw new Error(`${label} doit contenir trois dimensions.`);
  }
  const grid = value.slice(0, 3).map((component) => (
    assertSafeInteger(component, label)
  )) as [number, number, number];
  if (grid.some((component) => component < 1 || component > 4096)) {
    throw new Error(`${label} contient une dimension hors limites.`);
  }
  return grid;
}

function assertWorldSize(value: unknown, label: string): [number, number, number] {
  if (!Array.isArray(value) || value.length < 3) {
    throw new Error(`${label} doit contenir trois dimensions.`);
  }
  const result = value.slice(0, 3).map((component) => {
    if (typeof component !== 'number' || !Number.isFinite(component) || component <= 0) {
      throw new Error(`${label} contient une dimension non positive ou non finie.`);
    }
    return component;
  }) as [number, number, number];
  return result;
}

function parseManifest(
  value: unknown,
  defaultControls: VolumeControls,
  bundleVersion: 1 | 2,
): VolumeSceneBundleManifest {
  if (!isRecord(value)) throw new Error('Manifest de bundle absent ou invalide.');
  if (value.kind !== 'flame-lab-volume-bundle' || value.schemaVersion !== bundleVersion) {
    throw new Error('Type ou version de bundle Flame Lab non pris en charge.');
  }
  const requireChecksum = bundleVersion >= 2;
  const payloadBytes = assertSafeInteger(value.payloadBytes, 'payloadBytes');
  if (payloadBytes > MAX_BUNDLE_BYTES) throw new Error('Payload du bundle trop volumineux.');
  const scene = sanitizeVolumeSceneDocument(value.scene, defaultControls);
  const rawAssets = Array.isArray(value.assets) ? value.assets : [];
  if (rawAssets.length > MAX_ASSET_BUNDLES) {
    throw new Error(`Le bundle contient plus de ${MAX_ASSET_BUNDLES} bundles d’assets.`);
  }
  const assetIds = new Set<string>();
  let totalFiles = 0;
  let totalAssetBytes = 0;
  const chunks: Array<BundleChunkDescriptor & { label: string }> = [];
  const assets: BundleAssetDescriptor[] = rawAssets.map((assetValue, assetIndex) => {
    if (!isRecord(assetValue) || typeof assetValue.id !== 'string') {
      throw new Error(`Asset ${assetIndex + 1} invalide.`);
    }
    const id = assetValue.id;
    if (!ASSET_ID_PATTERN.test(id) || assetIds.has(id)) {
      throw new Error(`Identifiant d’asset dupliqué ou invalide : ${id}.`);
    }
    assetIds.add(id);
    const rawFiles = Array.isArray(assetValue.files) ? assetValue.files : [];
    if (rawFiles.length === 0) {
      throw new Error(`L’asset ${id} ne contient aucun fichier.`);
    }
    totalFiles += rawFiles.length;
    if (totalFiles > MAX_ASSET_FILES) {
      throw new Error(`Le bundle dépasse ${MAX_ASSET_FILES} fichiers d’assets.`);
    }
    let assetBytes = 0;
    const files = rawFiles.map((fileValue, fileIndex): BundleFileDescriptor => {
      if (!isRecord(fileValue)) throw new Error(`Fichier ${fileIndex + 1} de ${id} invalide.`);
      const label = `asset ${id} fichier ${fileIndex + 1}`;
      const chunk = assertChunk(fileValue, payloadBytes, label, requireChecksum);
      chunks.push({ ...chunk, label });
      assetBytes += chunk.length;
      totalAssetBytes += chunk.length;
      if (assetBytes > MAX_SINGLE_ASSET_BYTES) {
        throw new Error(`L’asset ${id} dépasse 256 MiB.`);
      }
      if (totalAssetBytes > MAX_ASSET_BYTES) {
        throw new Error('Les assets du bundle dépassent 512 MiB.');
      }
      const name = typeof fileValue.name === 'string' ? fileValue.name : `asset-${fileIndex}.bin`;
      return {
        ...chunk,
        name,
        type: typeof fileValue.type === 'string' ? fileValue.type : '',
        lastModified: typeof fileValue.lastModified === 'number'
          ? fileValue.lastModified
          : 0,
        relativePath: typeof fileValue.relativePath === 'string'
          ? fileValue.relativePath
          : name,
      };
    });
    return { id, files };
  });

  let fields: VolumeSceneBundleManifest['fields'];
  if (value.fields !== undefined) {
    if (!isRecord(value.fields) || value.fields.format !== 'rgba16float') {
      throw new Error('Description des champs volumétriques invalide.');
    }
    const dyeLayout = bundleVersion >= 2 ? value.fields.dyeLayout : undefined;
    assertVolumeDyeLayout(dyeLayout);
    const parseTexture = (texture: unknown, label: string): BundleFieldTextureDescriptor => {
      if (!isRecord(texture)) throw new Error(`${label} invalide.`);
      const chunk = assertChunk(texture, payloadBytes, label, requireChecksum);
      chunks.push({ ...chunk, label });
      if (chunk.length > MAX_FIELD_BYTES) throw new Error(`${label} dépasse 256 MiB.`);
      const bytesPerRow = assertSafeInteger(texture.bytesPerRow, `${label}.bytesPerRow`);
      return {
        ...chunk,
        grid: assertGrid(texture.grid, `${label}.grid`),
        bytesPerRow,
      };
    };
    fields = {
      format: 'rgba16float',
      ...(dyeLayout ? { dyeLayout } : {}),
      sourceGrid: assertGrid(value.fields.sourceGrid, 'fields.sourceGrid'),
      ...(bundleVersion >= 2 && value.fields.domainWorldSize !== undefined
        ? { domainWorldSize: assertWorldSize(value.fields.domainWorldSize, 'fields.domainWorldSize') }
        : {}),
      capturedAtSimulationTime: typeof value.fields.capturedAtSimulationTime === 'number'
        && Number.isFinite(value.fields.capturedAtSimulationTime)
        ? Math.max(0, value.fields.capturedAtSimulationTime)
        : 0,
      velocity: parseTexture(value.fields.velocity, 'fields.velocity'),
      dye: parseTexture(value.fields.dye, 'fields.dye'),
    };
  }

  const requiredAssetIds = collectVolumeSceneAssetIds(scene);
  for (const requiredId of requiredAssetIds) {
    if (!assetIds.has(requiredId)) {
      throw new Error(`Asset ${requiredId} référencé par la scène mais absent du bundle.`);
    }
  }

  const positiveChunks = chunks
    .filter((chunk) => chunk.length > 0)
    .sort((left, right) => left.offset - right.offset || left.length - right.length);
  let cursor = 0;
  for (const chunk of positiveChunks) {
    if (chunk.offset < cursor) {
      throw new Error(`Chunks du bundle superposés près de ${chunk.label}.`);
    }
    if (chunk.offset > cursor) {
      throw new Error(`Zone non référencée dans le payload avant ${chunk.label}.`);
    }
    cursor = chunk.offset + chunk.length;
  }
  if (cursor !== payloadBytes) {
    throw new Error(`Payload partiellement référencé : ${cursor} octets décrits sur ${payloadBytes}.`);
  }

  return {
    kind: 'flame-lab-volume-bundle',
    schemaVersion: bundleVersion,
    createdAt: typeof value.createdAt === 'string' ? value.createdAt : new Date().toISOString(),
    scene,
    assets,
    ...(fields ? { fields } : {}),
    payloadBytes,
  };
}

function prefixForManifest(manifestBytes: number, version = VOLUME_SCENE_BUNDLE_VERSION): Uint8Array {
  const prefix = new Uint8Array(PREFIX_BYTES);
  prefix.set(MAGIC, 0);
  const view = new DataView(prefix.buffer);
  view.setUint32(8, version, true);
  view.setUint32(12, manifestBytes, true);
  return prefix;
}

function validateSnapshotAssets(snapshot: VolumeSceneSessionSnapshot): void {
  if (snapshot.assets.length > MAX_ASSET_BUNDLES) {
    throw new Error(`Une scène ne peut référencer plus de ${MAX_ASSET_BUNDLES} bundles d’assets.`);
  }
  const seen = new Set<string>();
  let files = 0;
  let bytes = 0;
  for (const asset of snapshot.assets) {
    if (!ASSET_ID_PATTERN.test(asset.id) || seen.has(asset.id)) {
      throw new Error(`Identifiant d’asset invalide ou dupliqué : ${asset.id}.`);
    }
    seen.add(asset.id);
    if (asset.files.length === 0) {
      throw new Error(`L’asset ${asset.id} ne contient aucun fichier.`);
    }
    const assetBytes = asset.files.reduce((sum, file) => sum + file.size, 0);
    if (!Number.isSafeInteger(assetBytes) || assetBytes > MAX_SINGLE_ASSET_BYTES) {
      throw new Error(`L’asset ${asset.id} dépasse 256 MiB.`);
    }
    files += asset.files.length;
    bytes += assetBytes;
  }
  if (files > MAX_ASSET_FILES) throw new Error(`La scène dépasse ${MAX_ASSET_FILES} fichiers.`);
  if (!Number.isSafeInteger(bytes) || bytes > MAX_ASSET_BYTES) {
    throw new Error('Les assets de la scène dépassent 512 MiB.');
  }
  for (const requiredId of collectVolumeSceneAssetIds(snapshot.document)) {
    if (!seen.has(requiredId)) {
      throw new Error(`Asset ${requiredId} référencé par la scène mais absent du snapshot.`);
    }
  }
}

async function createChunkDescriptor(
  payloadParts: BlobPart[],
  part: Blob | ArrayBuffer,
  offset: number,
): Promise<BundleChunkDescriptor> {
  const length = part instanceof Blob ? part.size : part.byteLength;
  const sha256 = await sha256Hex(part);
  payloadParts.push(part);
  return { offset, length, sha256 };
}

export async function encodeVolumeSceneBundle(
  snapshot: VolumeSceneSessionSnapshot,
  { includeFields = Boolean(snapshot.fields) }: EncodeBundleOptions = {},
): Promise<Blob> {
  validateSnapshotAssets(snapshot);
  if (includeFields && !snapshot.fields) {
    throw new Error('Export avec champs demandé, mais aucun snapshot GPU n’est disponible.');
  }
  const scene = sanitizeVolumeSceneDocument(snapshot.document, snapshot.document.controls);
  const payloadParts: BlobPart[] = [];
  let offset = 0;
  const assets: BundleAssetDescriptor[] = [];
  for (const asset of snapshot.assets) {
    const files: BundleFileDescriptor[] = [];
    for (const file of asset.files) {
      const chunk = await createChunkDescriptor(payloadParts, file, offset);
      files.push({
        ...chunk,
        name: file.name,
        type: file.type,
        lastModified: file.lastModified,
        relativePath: normalizeRelativePath(relativePathOf(file), file.name),
      });
      offset += chunk.length;
    }
    assets.push({ id: asset.id, files });
  }

  let fields: VolumeSceneBundleManifest['fields'];
  if (includeFields && snapshot.fields) {
    assertVolumeFieldSnapshot(snapshot.fields);
    if (snapshot.fields.velocity.data.byteLength > MAX_FIELD_BYTES
      || snapshot.fields.dye.data.byteLength > MAX_FIELD_BYTES) {
      throw new Error('Un champ volumétrique dépasse 256 MiB.');
    }
    const velocityChunk = await createChunkDescriptor(
      payloadParts,
      snapshot.fields.velocity.data,
      offset,
    );
    const velocity: BundleFieldTextureDescriptor = {
      ...velocityChunk,
      grid: [...snapshot.fields.velocity.grid],
      bytesPerRow: snapshot.fields.velocity.bytesPerRow,
    };
    offset += velocity.length;
    const dyeChunk = await createChunkDescriptor(payloadParts, snapshot.fields.dye.data, offset);
    const dye: BundleFieldTextureDescriptor = {
      ...dyeChunk,
      grid: [...snapshot.fields.dye.grid],
      bytesPerRow: snapshot.fields.dye.bytesPerRow,
    };
    offset += dye.length;
    fields = {
      format: 'rgba16float',
      ...(snapshot.fields.dyeLayout ? { dyeLayout: snapshot.fields.dyeLayout } : {}),
      sourceGrid: [...snapshot.fields.sourceGrid],
      ...(snapshot.fields.domainWorldSize
        ? { domainWorldSize: [...snapshot.fields.domainWorldSize] }
        : {}),
      capturedAtSimulationTime: snapshot.fields.capturedAtSimulationTime,
      velocity,
      dye,
    };
  }
  if (offset > MAX_BUNDLE_BYTES) throw new Error('Le payload du bundle dépasse 768 MiB.');

  const manifest: VolumeSceneBundleManifest = {
    kind: 'flame-lab-volume-bundle',
    schemaVersion: VOLUME_SCENE_BUNDLE_VERSION,
    createdAt: new Date().toISOString(),
    scene,
    assets,
    ...(fields ? { fields } : {}),
    payloadBytes: offset,
  };
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
  if (manifestBytes.byteLength > MAX_MANIFEST_BYTES) {
    throw new Error('Le manifest du bundle dépasse 8 MiB.');
  }
  const prefixBuffer = new Uint8Array(prefixForManifest(manifestBytes.byteLength)).buffer;
  const manifestBuffer = new Uint8Array(manifestBytes).buffer;
  return new Blob(
    [prefixBuffer, manifestBuffer, ...payloadParts],
    { type: VOLUME_SCENE_BUNDLE_MIME },
  );
}

async function verifyDescriptorChecksum(
  source: Blob,
  payloadStart: number,
  descriptor: BundleChunkDescriptor,
  label: string,
): Promise<Blob> {
  const chunk = source.slice(
    payloadStart + descriptor.offset,
    payloadStart + descriptor.offset + descriptor.length,
  );
  if (descriptor.sha256) {
    const actual = await sha256Hex(chunk);
    if (!equalSha256Hex(actual, descriptor.sha256)) {
      throw new Error(`Checksum SHA-256 invalide pour ${label}.`);
    }
  }
  return chunk;
}

async function fieldFromDescriptor(
  source: Blob,
  payloadStart: number,
  descriptor: BundleFieldTextureDescriptor,
  label: string,
): Promise<VolumeFieldTextureSnapshot> {
  const chunk = await verifyDescriptorChecksum(source, payloadStart, descriptor, label);
  return {
    grid: [...descriptor.grid],
    bytesPerRow: descriptor.bytesPerRow,
    data: await chunk.arrayBuffer(),
  };
}

export async function decodeVolumeSceneBundle(
  source: Blob,
  defaultControls: VolumeControls,
): Promise<VolumeSceneSessionSnapshot> {
  if (source.size < PREFIX_BYTES) throw new Error('Bundle Flame Lab tronqué.');
  if (source.size > MAX_BUNDLE_BYTES + MAX_MANIFEST_BYTES + PREFIX_BYTES) {
    throw new Error('Bundle Flame Lab trop volumineux.');
  }
  const prefix = new Uint8Array(await source.slice(0, PREFIX_BYTES).arrayBuffer());
  if (prefix.length < MAGIC.length || !MAGIC.every((value, index) => prefix[index] === value)) {
    throw new Error('Signature du bundle Flame Lab absente ou invalide.');
  }
  const view = new DataView(prefix.buffer, prefix.byteOffset, prefix.byteLength);
  const rawVersion = view.getUint32(8, true);
  if (rawVersion !== VOLUME_SCENE_BUNDLE_LEGACY_VERSION
    && rawVersion !== VOLUME_SCENE_BUNDLE_VERSION) {
    throw new Error(`Version de bundle ${rawVersion} non prise en charge.`);
  }
  const version = rawVersion as 1 | 2;
  const manifestLength = view.getUint32(12, true);
  if (manifestLength < 2 || manifestLength > MAX_MANIFEST_BYTES) {
    throw new Error('Taille du manifest Flame Lab invalide.');
  }
  const payloadStart = PREFIX_BYTES + manifestLength;
  if (payloadStart > source.size) throw new Error('Manifest Flame Lab tronqué.');
  let rawManifest: unknown;
  try {
    const text = await source.slice(PREFIX_BYTES, payloadStart).text();
    rawManifest = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `Manifest Flame Lab illisible : ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const manifest = parseManifest(rawManifest, defaultControls, version);
  if (payloadStart + manifest.payloadBytes !== source.size) {
    throw new Error('Taille totale du payload incohérente avec le fichier de bundle.');
  }

  // Decode and verify every immutable payload before mutating the session asset store.
  // This keeps corrupt checksums or field metadata from partially replacing assets.
  let fields: VolumeFieldSnapshot | undefined;
  if (manifest.fields) {
    fields = {
      format: 'rgba16float',
      ...(manifest.fields.dyeLayout ? { dyeLayout: manifest.fields.dyeLayout } : {}),
      sourceGrid: [...manifest.fields.sourceGrid],
      ...(manifest.fields.domainWorldSize
        ? { domainWorldSize: [...manifest.fields.domainWorldSize] }
        : {}),
      capturedAtSimulationTime: manifest.fields.capturedAtSimulationTime,
      velocity: await fieldFromDescriptor(
        source,
        payloadStart,
        manifest.fields.velocity,
        'fields.velocity',
      ),
      dye: await fieldFromDescriptor(source, payloadStart, manifest.fields.dye, 'fields.dye'),
    };
    assertVolumeFieldSnapshot(fields);
  }

  const assets = await mapWithConcurrency(manifest.assets, 4, async (asset) => {
    const files = await mapWithConcurrency(asset.files, 4, async (descriptor, fileIndex) => {
      const chunk = await verifyDescriptorChecksum(
        source,
        payloadStart,
        descriptor,
        `asset ${asset.id} fichier ${fileIndex + 1}`,
      );
      return cloneFileWithRelativePath(
        chunk.slice(0, chunk.size, descriptor.type),
        descriptor,
      );
    });
    return { id: asset.id, files };
  });

  await mapWithConcurrency(assets, 2, async (asset) => {
    await sceneAssetStore.registerFiles(asset.files, asset.id);
  });
  return {
    document: manifest.scene,
    assets,
    ...(fields ? { fields } : {}),
  };
}

export async function createVolumeSceneSessionSnapshot(
  document: VolumeSceneDocument,
  fields?: VolumeFieldSnapshot,
): Promise<VolumeSceneSessionSnapshot> {
  return {
    document,
    assets: await sceneAssetStore.resolveSceneAssets(document),
    ...(fields ? { fields } : {}),
  };
}

export function saveVolumeSceneAutosave(document: VolumeSceneDocument): boolean {
  return sceneAssetStore.saveAutosave(document);
}

export function hasVolumeSceneAutosave(): boolean {
  return sceneAssetStore.hasAutosave();
}

export function loadVolumeSceneAutosave(
  defaultControls: VolumeSceneDocument['controls'],
): VolumeSceneDocument | null {
  return sceneAssetStore.loadAutosave(defaultControls);
}

export function clearVolumeSceneAutosave(): boolean {
  return sceneAssetStore.clearAutosave();
}

function collectProtectedAssetIds(
  documents: readonly VolumeSceneDocument[],
  defaultControls: VolumeControls,
  extraProtectedAssetIds: Iterable<string> = [],
): Set<string> {
  const referenced = new Set<string>();
  for (const document of documents) {
    for (const id of collectVolumeSceneAssetIds(document)) referenced.add(id);
  }
  for (const id of extraProtectedAssetIds) referenced.add(id);
  const autosave = loadVolumeSceneAutosave(defaultControls);
  if (autosave) {
    for (const id of collectVolumeSceneAssetIds(autosave)) referenced.add(id);
  }
  return referenced;
}

export async function analyzeVolumeSceneOrphanedAssets(
  documents: readonly VolumeSceneDocument[],
  defaultControls: VolumeControls,
  extraProtectedAssetIds: Iterable<string> = [],
) {
  return sceneAssetStore.analyzeGarbageCollection(
    collectProtectedAssetIds(documents, defaultControls, extraProtectedAssetIds),
  );
}

export async function purgeVolumeSceneOrphanedAssets(
  documents: readonly VolumeSceneDocument[],
  defaultControls: VolumeControls,
  expectedOrphanIds?: readonly string[],
  extraProtectedAssetIds: Iterable<string> = [],
) {
  return sceneAssetStore.purgeOrphanedAssets(
    collectProtectedAssetIds(documents, defaultControls, extraProtectedAssetIds),
    expectedOrphanIds,
  );
}
