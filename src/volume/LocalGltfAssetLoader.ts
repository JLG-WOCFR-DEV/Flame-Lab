import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export interface LocalGltfLoadResult {
  root: THREE.Group;
  name: string;
  fileNames: string[];
  animations: readonly THREE.AnimationClip[];
  warnings: string[];
}

const ROOT_EXTENSIONS = new Set(['gltf', 'glb']);
export const MAX_LOCAL_IMPORT_FILES = 256;
export const MAX_LOCAL_IMPORT_BYTES = 256 * 1024 * 1024;

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : '';
}

function normalizePath(value: string): string {
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    // Keep the original URL when percent-encoding is malformed.
  }
  return decoded
    .split(/[?#]/, 1)[0]
    .replaceAll('\\', '/')
    .replace(/^flame-local:\/+/i, '')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
}

function collectRequestedUrlKeys(requestedUrl: string): string[] {
  const keys = [normalizePath(requestedUrl), basename(requestedUrl)];
  try {
    const pathname = new URL(requestedUrl, window.location.href).pathname;
    keys.push(normalizePath(pathname), basename(pathname));
  } catch {
    // Some embedded glTF URI forms are not valid absolute URLs. Direct keys
    // above still cover them.
  }
  return [...new Set(keys.filter(Boolean))];
}

function basename(value: string): string {
  const normalized = normalizePath(value);
  const slash = normalized.lastIndexOf('/');
  return slash >= 0 ? normalized.slice(slash + 1) : normalized;
}

function directoryOf(value: string): string {
  const normalized = normalizePath(value);
  const slash = normalized.lastIndexOf('/');
  return slash >= 0 ? normalized.slice(0, slash + 1) : '';
}

function displayFilePath(file: File): string {
  const relativePath = 'webkitRelativePath' in file
    ? String((file as File & { webkitRelativePath?: string }).webkitRelativePath ?? '')
    : '';
  return normalizePath(relativePath) || file.name;
}

function collectFileKeys(file: File): string[] {
  const relativePath = 'webkitRelativePath' in file
    ? String((file as File & { webkitRelativePath?: string }).webkitRelativePath ?? '')
    : '';
  return [...new Set([
    normalizePath(file.name),
    basename(file.name),
    normalizePath(relativePath),
    basename(relativePath),
  ].filter(Boolean))];
}

function findRootFile(files: readonly File[]): File {
  const candidates = files.filter((file) => ROOT_EXTENSIONS.has(extensionOf(file.name)));
  if (candidates.length === 0) {
    throw new Error('Sélectionnez un fichier .glb ou .gltf. Pour un .gltf, joignez aussi les .bin et images externes.');
  }
  if (candidates.length > 1) {
    throw new Error(`La sélection contient ${candidates.length} racines glTF/GLB. Importez un seul modèle à la fois.`);
  }
  return candidates[0];
}

function inspectRequiredExtensions(data: string | ArrayBuffer): string[] {
  try {
    if (typeof data === 'string') {
      const json = JSON.parse(data) as { extensionsRequired?: string[] };
      return Array.isArray(json.extensionsRequired) ? json.extensionsRequired : [];
    }
    const bytes = new Uint8Array(data);
    if (bytes.byteLength < 20) return [];
    const magic = new TextDecoder().decode(bytes.subarray(0, 4));
    if (magic !== 'glTF') return [];
    const view = new DataView(data);
    const jsonLength = view.getUint32(12, true);
    const jsonType = view.getUint32(16, true);
    if (jsonType !== 0x4e4f534a || jsonLength <= 0 || 20 + jsonLength > bytes.byteLength) return [];
    const jsonText = new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength));
    const json = JSON.parse(jsonText) as { extensionsRequired?: string[] };
    return Array.isArray(json.extensionsRequired) ? json.extensionsRequired : [];
  } catch {
    return [];
  }
}

export async function loadLocalGltfFiles(filesInput: readonly File[]): Promise<LocalGltfLoadResult> {
  const files = [...filesInput];
  if (files.length > MAX_LOCAL_IMPORT_FILES) {
    throw new Error(`Import trop volumineux : ${files.length} fichiers sélectionnés, ${MAX_LOCAL_IMPORT_FILES} maximum.`);
  }
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  if (!Number.isSafeInteger(totalBytes) || totalBytes > MAX_LOCAL_IMPORT_BYTES) {
    throw new Error(
      `Import trop volumineux : ${(totalBytes / (1024 * 1024)).toFixed(1)} MiB sélectionnés, `
      + `${MAX_LOCAL_IMPORT_BYTES / (1024 * 1024)} MiB maximum.`,
    );
  }
  const rootFile = findRootFile(files);
  const warnings: string[] = [];
  const fileMap = new Map<string, File | null>();
  const ambiguousKeys = new Set<string>();
  for (const file of files) {
    for (const key of collectFileKeys(file)) {
      const existing = fileMap.get(key);
      if (existing && existing !== file) {
        fileMap.set(key, null);
        ambiguousKeys.add(key);
      } else if (!fileMap.has(key)) {
        fileMap.set(key, file);
      }
    }
  }
  if (ambiguousKeys.size > 0) {
    warnings.push(
      `${ambiguousKeys.size} nom(s) de ressource ambigu(s) ont été détecté(s). `
      + 'Conservez les chemins relatifs du dossier ou renommez les fichiers en doublon.',
    );
  }

  const objectUrls = new Map<File, string>();
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((requestedUrl: string) => {
    if (/^data:/i.test(requestedUrl)) return requestedUrl;
    const isLocalVirtualUrl = /^flame-local:/i.test(requestedUrl);
    const hasExternalScheme = /^[a-z][a-z0-9+.-]*:/i.test(requestedUrl);
    const isProtocolRelative = /^\/\//.test(requestedUrl);
    if ((hasExternalScheme && !isLocalVirtualUrl) || isProtocolRelative) {
      throw new Error(
        `Ressource réseau bloquée pendant l’import local : ${requestedUrl}. `
        + 'Seules les URI data: et les fichiers explicitement sélectionnés sont autorisés.',
      );
    }
    const matchingFile = collectRequestedUrlKeys(requestedUrl)
      .map((key) => fileMap.get(key))
      .find((file): file is File => file instanceof File);
    if (!matchingFile) {
      throw new Error(
        `Ressource glTF locale introuvable : ${normalizePath(requestedUrl) || requestedUrl}. `
        + 'Sélectionnez simultanément la racine .gltf, ses .bin et ses images.',
      );
    }
    let objectUrl = objectUrls.get(matchingFile);
    if (!objectUrl) {
      objectUrl = URL.createObjectURL(matchingFile);
      objectUrls.set(matchingFile, objectUrl);
    }
    return objectUrl;
  });

  const loader = new GLTFLoader(manager);
  loader.setMeshoptDecoder(MeshoptDecoder);

  const extension = extensionOf(rootFile.name);
  const data = extension === 'gltf' ? await rootFile.text() : await rootFile.arrayBuffer();
  const requiredExtensions = inspectRequiredExtensions(data);
  if (requiredExtensions.includes('KHR_draco_mesh_compression')) {
    throw new Error('Ce GLTF/GLB requiert Draco. Le décodeur Draco local sera ajouté dans un jalon ultérieur ; exportez provisoirement sans Draco.');
  }
  if (requiredExtensions.includes('KHR_texture_basisu')) {
    throw new Error('Ce GLTF/GLB requiert KTX2/BasisU. L’import actuel accepte les textures PNG/JPEG/WebP ou intégrées, pas KTX2.');
  }

  const rootDirectory = directoryOf(displayFilePath(rootFile));
  const localResourceBase = `flame-local:///${rootDirectory}`;

  try {
    const gltf = await loader.parseAsync(data, localResourceBase);
    const root = new THREE.Group();
    root.name = `ImportedEmitter:${rootFile.name}`;
    root.add(gltf.scene);
    if (gltf.animations.length > 0) {
      warnings.push(`${gltf.animations.length} animation(s) détectée(s) mais non jouée(s) dans cette version.`);
    }
    return {
      root,
      name: rootFile.name,
      fileNames: files.map(displayFilePath).sort((a, b) => a.localeCompare(b)),
      animations: gltf.animations,
      warnings,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Import glTF/GLB impossible : ${message}`);
  } finally {
    for (const objectUrl of objectUrls.values()) URL.revokeObjectURL(objectUrl);
  }
}
