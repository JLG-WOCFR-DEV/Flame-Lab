/** UTF-8 JSON → unpadded base64url fragment. No query or history mutation. */
import { MAX_SCENE_JSON_LENGTH, SceneDocumentError, parseSceneDocument, serializeSceneDocument, type SceneDocument } from './sceneDocument.ts';

export const SCENE_HASH_PREFIX = '#flame-core-v1=';
export const MAX_SCENE_HASH_LENGTH = SCENE_HASH_PREFIX.length + Math.ceil(MAX_SCENE_JSON_LENGTH * 4 / 3);

function corrupt(message: string): never {
  throw new SceneDocumentError(`Lien de scène invalide : ${message}`);
}

function encodeBase64url(bytes: Uint8Array): string {
  if (typeof bytes.toBase64 === 'function') {
    return bytes.toBase64({ alphabet: 'base64url', omitPadding: true });
  }
  // Keep links usable on engines without the ES2026 typed-array codecs.
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64url(payload: string): Uint8Array {
  if (typeof Uint8Array.fromBase64 === 'function') {
    return Uint8Array.fromBase64(payload, { alphabet: 'base64url' });
  }
  const binary = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function encodeSceneHash(document: unknown): string {
  const json = serializeSceneDocument(document);
  return SCENE_HASH_PREFIX + encodeBase64url(new TextEncoder().encode(json));
}

/** Empty hash means no shared scene. Other/unknown fragments are rejected. */
export function decodeSceneHash(hash: string): SceneDocument | null {
  if (hash === '') return null;
  if (typeof hash !== 'string' || !hash.startsWith(SCENE_HASH_PREFIX)) corrupt('format ou version inconnus.');
  if (hash.length > MAX_SCENE_HASH_LENGTH) corrupt('document trop volumineux.');
  const payload = hash.slice(SCENE_HASH_PREFIX.length);
  if (!/^[A-Za-z0-9_-]+$/.test(payload) || payload.length % 4 === 1) corrupt('encodage corrompu.');
  let json: string;
  try {
    const bytes = decodeBase64url(payload);
    // Reject non-canonical padding bits instead of accepting multiple encodings.
    if (encodeBase64url(bytes) !== payload) corrupt('encodage corrompu.');
    json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch { corrupt('encodage corrompu.'); }
  return parseSceneDocument(json);
}

function sceneUrl(value: string): URL {
  try { return new URL(value); }
  catch { corrupt('URL absolue attendue.'); }
}

/** Keeps path and existing query untouched; the scene lives ONLY in the hash. */
export function createShareUrl(document: unknown, baseUrl: string = globalThis.location.href): string {
  const hash = encodeSceneHash(document);
  const url = sceneUrl(baseUrl);
  url.hash = hash;
  return url.href;
}

/** Call before creating FlameCore; a shared document takes precedence over autosave. */
export function readSceneFromUrl(url: string = globalThis.location.href): SceneDocument | null {
  return decodeSceneHash(sceneUrl(url).hash);
}
