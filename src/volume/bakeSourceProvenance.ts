import type { VolumeControls, VolumeSceneDocument } from '../types.ts';
import { sanitizeVolumeSceneDocument, VOLUME_SCENE_SCHEMA_VERSION, VOLUME_SCENE_DIRECTIONAL_SCHEMA_VERSION,VOLUME_SCENE_OPTICAL_SCHEMA_VERSION } from '../scene/sceneDocument.ts';

export const BAKE_SOURCE_PROVENANCE_SCHEMA = 1 as const;
export const BAKE_SOURCE_PROVENANCE_METHOD = 'cold-logical-scene-bake-source-v1' as const;
export const MAX_BAKE_FINGERPRINT_BYTES = 2 * 1024 * 1024;
export interface BakeSourceProvenance {
  schemaVersion: typeof BAKE_SOURCE_PROVENANCE_SCHEMA;
  method: typeof BAKE_SOURCE_PROVENANCE_METHOD;
  /** Timestamp omitted: two identical cold recipes have identical provenance. */
  document: Omit<VolumeSceneDocument, 'savedAt'>;
}
const invalid = (): never => { throw new Error('Provenance de source du bake invalide.'); };
function coldDocument(document: unknown, defaults: VolumeControls, acceptLegacy = false): VolumeSceneDocument {
  if (!document || typeof document !== 'object') return invalid();
  const input = document as Record<string, unknown>;
  const schemaAccepted = input.schemaVersion === VOLUME_SCENE_SCHEMA_VERSION
    || (acceptLegacy && (input.schemaVersion === VOLUME_SCENE_DIRECTIONAL_SCHEMA_VERSION||input.schemaVersion===VOLUME_SCENE_OPTICAL_SCHEMA_VERSION));
  if (!schemaAccepted || input.simulationTime !== 0 || input.fieldMigrationMode !== 'reset') return invalid();
  const clean = sanitizeVolumeSceneDocument({ ...input, savedAt: '1970-01-01T00:00:00.000Z' }, defaults);
  if (clean.controls.paused || clean.controls.simulationSpeed !== 1) return invalid();
  for(const emitter of clean.emitters){
    const state=emitter.materialVfxState;
    if(state&&(state.started||state.clock!==0||state.logs.some(log=>log.stock!==log.initialStock||log.char!==0||log.heat!==0)))return invalid();
    // A cold recipe derives initial stock from material/source parameters.
    // Portable in-progress checkpoints belong to the saved scene, not bake provenance.
    delete emitter.materialVfxState;
  }
  return clean;
}
/** Called once after cold reset/applyControls, before the first simulated bake step. */
export function createBakeSourceProvenance(document: VolumeSceneDocument): BakeSourceProvenance {
  const { savedAt: _timestamp, ...logical } = coldDocument(document, document.controls);
  return { schemaVersion: BAKE_SOURCE_PROVENANCE_SCHEMA, method: BAKE_SOURCE_PROVENANCE_METHOD, document: logical };
}
/** Existing atlas/sequence v1 strings remain readable; absent source metadata is explicitly unknown. */
export function readBakeSourceProvenance(fingerprint: string, defaults: VolumeControls): BakeSourceProvenance | null {
  if (typeof fingerprint !== 'string' || new TextEncoder().encode(fingerprint).byteLength > MAX_BAKE_FINGERPRINT_BYTES) return invalid();
  let controls: unknown;
  try { controls = JSON.parse(fingerprint); } catch { return invalid(); }
  if (!controls || typeof controls !== 'object' || Array.isArray(controls)) return invalid();
  if (!Object.hasOwn(controls, 'bakeSource')) return null;
  const source = (controls as Record<string, unknown>).bakeSource;
  if (!source || typeof source !== 'object' || Array.isArray(source)) return invalid();
  const value = source as Record<string, unknown>;
  if (Object.keys(value).length !== 3 || value.schemaVersion !== BAKE_SOURCE_PROVENANCE_SCHEMA || value.method !== BAKE_SOURCE_PROVENANCE_METHOD || !Object.hasOwn(value, 'document')) return invalid();
  const { savedAt: _timestamp, ...document } = coldDocument(value.document, defaults, true);
  return { schemaVersion: BAKE_SOURCE_PROVENANCE_SCHEMA, method: BAKE_SOURCE_PROVENANCE_METHOD, document };
}
