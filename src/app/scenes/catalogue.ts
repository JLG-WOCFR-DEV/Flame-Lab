import type { CameraPose } from '../../core/FlameCore.ts';
import { createSceneDocument, parseSceneDocument, serializeSceneDocument, validateSceneDocument, type SceneDocument } from '../../core/persistence/index.ts';
import { decorPositionId, positionableDecor } from '../../core/persistence/scenePositions.ts';
import type { PresetId } from '../../core/presets.ts';
import { GRID_TIERS, type GridTier } from '../../core/sim/gridSpec.ts';
import type { Vec3 } from '../../core/sim/emitters.ts';
import type { WindGust } from '../../core/sim/windGust.ts';

export type StudioSceneId = 'piece' | 'bougie';
export interface StudioScene {
  readonly id: StudioSceneId;
  readonly label: string;
  readonly description: string;
  readonly asset: string;
  readonly preset: PresetId;
  readonly scale: Vec3;
  readonly position: Vec3;
  readonly camera: CameraPose;
  /** Air of the room, set when the scene opens; the wind controls show it and change it. */
  readonly draught?: WindGust;
}

// Served under the build base (relative builds, artifact hosting); '/' in the dev server and in Node tests.
/** Public assets keep their literal path (scope:check reads it) and follow the build base. */
const withBase = (path: string) => `${import.meta.env?.BASE_URL ?? '/'}${path.slice(1)}`;

/** Transform rationale and limits: README.md alongside this catalogue. */
export const STUDIO_SCENES: readonly StudioScene[] = [
  { id: 'piece', label: 'Pièce avec cheminée', description: 'Feu de bois visuel, hotte creuse et conduit ouvert à travers le plafond.',
    asset: withBase('/scene-library/piece-v2.gltf'), preset: 'bois', scale: [0.45, 0.45, 0.45], position: [-0.81, -0.054, 0.5625],
    camera: { position: [0.65, 1.2, 3.3], target: [-0.45, 0.58, 0.25], fov: 48 } },
  { id: 'bougie', label: 'Bougie sur table', description: 'Une flamme sur une table en bois, des objets autour, des ombres qui dansent.',
    asset: withBase('/scene-library/bougie-v1.gltf'), preset: 'bougie', scale: [0.11, 0.088, 0.11], position: [0, 0, 0],
    camera: { position: [0.21, 0.14, 0.3], target: [0, 0.055, 0], fov: 38 },
    // C208: a breath now and then, or the shadows would stand still.
    draught: { frequency: 24, peak: [0.36, 0, 0.12], spread: 30, variation: 70, durationVariation: 50, gapVariation: 60 } },
];

export function getStudioScene(id: string | null): StudioScene | null {
  return STUDIO_SCENES.find((scene) => scene.id === id) ?? null;
}

/** The query also identifies catalogue scenes with their default pose. */
export function studioSceneUrl(baseUrl: string, scene: StudioScene | null, preset: PresetId, tier: GridTier): string {
  const url = new URL(baseUrl);
  if (scene) url.searchParams.set('scene', scene.id);
  else url.searchParams.delete('scene');
  url.searchParams.set('preset', scene?.preset ?? preset);
  url.searchParams.set('tier', tier);
  url.hash = '';
  return url.href;
}

export function studioSceneEditState(scene: StudioScene | null, autosave: SceneDocument | null) {
  return scene && autosave ? { studioSceneEdit: { id: scene.id, autosave: serializeSceneDocument(autosave) } } : null;
}

export function ownsAutosave(state: unknown, scene: StudioScene, document: SceneDocument): boolean {
  if (!state || typeof state !== 'object' || !('studioSceneEdit' in state)) return false;
  const edit = state.studioSceneEdit;
  if (!edit || typeof edit !== 'object' || !('id' in edit) || edit.id !== scene.id
    || !('autosave' in edit) || typeof edit.autosave !== 'string') return false;
  try { return serializeSceneDocument(parseSceneDocument(edit.autosave)) === serializeSceneDocument(document); }
  catch { return false; }
}

export function movedStudioScene(document: SceneDocument): StudioScene | null {
  const id = positionableDecor(document.preset);
  return id && document.obstacles?.[decorPositionId(id)] ? getStudioScene(id) : null;
}

export function withoutStudioDecorAnchor(document: SceneDocument): SceneDocument {
  const scene = movedStudioScene(document);
  if (!scene) return document;
  const obstacles = { ...document.obstacles };
  delete obstacles[decorPositionId(scene.id)];
  return validateSceneDocument({ ...document, obstacles });
}

/** The recipe as a scene shows it when nothing was changed: its view and the air of its room. */
export function sceneDefaults(document: SceneDocument, scene: StudioScene): SceneDocument {
  return { ...document, camera: scene.camera, ...(scene.draught ? { gust: scene.draught } : {}) };
}

/** A new catalogue entry uses its defaults. An edited entry may recover its own save. */
export function admitStudioScene(url: string, fallback: SceneDocument, entryState?: unknown): { document: SceneDocument; scene: StudioScene | null; message: string } {
  const parsed = new URL(url);
  const moved = movedStudioScene(fallback);
  if (moved) return { document: fallback, scene: moved, message: '' };
  const id = parsed.searchParams.get('scene');
  const scene = getStudioScene(id);
  if (!scene) return { document: fallback, scene: null, message: id === null ? '' : 'Scène inconnue. Recette visuelle chargée.' };
  if (fallback.preset === scene.preset && (parsed.hash || ownsAutosave(entryState, scene, fallback))) {
    return { document: fallback, scene, message: '' };
  }
  const tier = GRID_TIERS.find((entry) => entry === parsed.searchParams.get('tier')) ?? fallback.tier;
  return { document: validateSceneDocument(sceneDefaults(createSceneDocument(scene.preset, tier), scene)), scene, message: '' };
}
