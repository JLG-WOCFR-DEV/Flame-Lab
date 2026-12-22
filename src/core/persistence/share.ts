/** UTF-8 JSON → unpadded base64url fragment. No query or history mutation. */
import { MAX_SCENE_JSON_LENGTH, SceneDocumentError, parseSceneDocument, serializeSceneDocument, type SceneDocument } from './sceneDocument.ts';

export const SCENE_HASH_PREFIX = '#flame-core-v1=';
export const MAX_SCENE_HASH_LENGTH = SCENE_HASH_PREFIX.length + Math.ceil(MAX_SCENE_JSON_LENGTH * 4 / 3);

function corrupt(message: string): never {
  throw new SceneDocumentError(`Lien de scène invalide : ${message}`);
}

export function encodeSceneHash(document: unknown): string {
  const json = serializeSceneDocument(document);
  let binary = '';
  for (const byte of new TextEncoder().encode(json)) binary += String.fromCharCode(byte);
  return SCENE_HASH_PREFIX + btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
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
    const binary = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    // Reject non-canonical padding bits instead of accepting multiple encodings.
    const canonical = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    if (canonical !== payload) corrupt('encodage corrompu.');
    json = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
  } catch { corrupt('encodage corrompu.'); }
  return parseSceneDocument(json);
}

function sceneUrl(value: string): URL {
  try { return new URL(value); }
  catch { corrupt('URL absolue attendue.'); }
}

/** Query keys that only compare renderings in this tab; a shared link never carries them. */
const LOCAL_QUERY_KEYS = ['fireLight', 'heatHaze', 'detailNoise', 'detailFlow', 'fumee', 'nappes'];

/**
 * Keeps path and existing query untouched, except the comparison-only keys of this
 * tab (C125 `?fireLight=`, C126 `?heatHaze=`, C127 `?detailNoise=`, C167 `?detailFlow=`, C178 `?fumee=`, C188 `?nappes=`); the scene lives ONLY in the hash.
 */
export function createShareUrl(document: unknown, baseUrl: string = globalThis.location.href): string {
  const hash = encodeSceneHash(document);
  const url = sceneUrl(baseUrl);
  // Dropped textually: `searchParams.delete` would re-encode the pairs it keeps.
  const kept = url.search.slice(1).split('&').filter((pair) => {
    let key = pair.split('=', 1)[0];
    try { key = decodeURIComponent(key.replace(/\+/g, ' ')); } catch { /* an undecodable key is not ours */ }
    return !LOCAL_QUERY_KEYS.includes(key);
  });
  // The setter swallows one leading `?`: prefix it, or a kept key that starts with a literal `?` loses it.
  if (kept.length !== url.search.slice(1).split('&').length) url.search = kept.length ? `?${kept.join('&')}` : '';
  url.hash = hash;
  return url.href;
}

/** Call before creating FlameCore; a shared document takes precedence over autosave. */
export function readSceneFromUrl(url: string = globalThis.location.href): SceneDocument | null {
  return decodeSceneHash(sceneUrl(url).hash);
}
