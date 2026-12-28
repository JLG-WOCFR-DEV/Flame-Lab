import type { CameraPose } from '../../core/FlameCore.ts';
import { createSceneDocument, parseSceneDocument, serializeSceneDocument, validateSceneDocument, type SceneDocument } from '../../core/persistence/index.ts';
import { decorPositionId, positionableDecor } from '../../core/persistence/scenePositions.ts';
import type { PresetId } from '../../core/presets.ts';
import type { AmbienceId } from '../../core/render/ambience.ts';
import { GRID_TIERS, type GridTier } from '../../core/sim/gridSpec.ts';
import { createBrush, type FlameBrush, type Vec3 } from '../../core/sim/emitters.ts';
import type { WindGust } from '../../core/sim/windGust.ts';
import type { HdTextureSlot } from './hdTextures.ts';

export type StudioSceneId = 'piece' | 'bougie' | 'arbre' | 'ruine';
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
  /** C239: HD showcase scene (.glb + lazy Basis Universal .ktx2 textures in Détaillé/Ultra). */
  readonly hd?: boolean;
  readonly ambience?: AmbienceId;
  readonly decorLight?: number;
  readonly shadowOriginY?: number;
  readonly hdSlots?: readonly HdTextureSlot[];
  readonly brushes?: readonly FlameBrush[];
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
  { id: 'arbre', label: 'Arbre en feu', description: 'Chêne feuillu HD (.glb + .ktx2) : les flammes lèchent à travers les feuilles découpées.',
    asset: withBase('/scene-library/arbre-hd.glb'), preset: 'brasier', hd: true, ambience: 'clairiere',
    decorLight: 16.5, shadowOriginY: 0.95, hdSlots: ['bark', 'oakLeaf'],
    scale: [1, 1, 1], position: [0, 0, 0],
    camera: { position: [3.6, 1.72, 4.4], target: [0, 1.5, 0], fov: 44 },
    brushes: [
      createBrush('arbre-base-a', { kind: 'fuel', shape: 'sphere', a: [0.22, 0.28, 0.10], radius: 0.19, softness: 0.08, fuelRate: 5.5, heat: 0.88, flicker: 0.72 }),
      createBrush('arbre-base-b', { kind: 'fuel', shape: 'sphere', a: [-0.20, 0.30, -0.12], radius: 0.18, softness: 0.08, fuelRate: 4.8, heat: 0.85, flicker: 0.74 }),
      createBrush('arbre-fourche', { kind: 'fuel', shape: 'capsule', a: [0.02, 0.98, 0.04], b: [0.04, 1.46, -0.02], radius: 0.17, softness: 0.07, fuelRate: 6.8, heat: 0.92, flicker: 0.8 }),
      createBrush('arbre-branche-a', { kind: 'fuel', shape: 'sphere', a: [0.46, 1.76, 0.20], radius: 0.16, softness: 0.07, fuelRate: 4.6, heat: 0.86, flicker: 0.78 }),
      createBrush('arbre-branche-b', { kind: 'fuel', shape: 'sphere', a: [-0.40, 1.68, -0.20], radius: 0.16, softness: 0.07, fuelRate: 4.4, heat: 0.84, flicker: 0.78 }),
    ] },
  { id: 'ruine', label: 'Grange en feu', description: 'Grange en pierre et charpente HD (.glb + .ktx2) : flammes par la porte, les fenêtres et le toit.',
    asset: withBase('/scene-library/ruine-hd.glb'), preset: 'brasier', hd: true, ambience: 'clairiere',
    decorLight: 12, shadowOriginY: 0.62, hdSlots: ['stone', 'timber'],
    scale: [1, 1, 1], position: [0, 0, 0],
    camera: { position: [2.95, 1.52, 3.65], target: [0.04, 0.96, 0], fov: 44 },
    brushes: [
      createBrush('ruine-coeur', { kind: 'fuel', shape: 'box', a: [-0.04, 0.30, -0.08], b: [0.36, 0.12, 0.26], radius: 0.07, softness: 0.07, fuelRate: 5.8, heat: 0.90, flicker: 0.75 }),
      createBrush('ruine-porte', { kind: 'fuel', shape: 'capsule', a: [0.0, 0.24, 0.50], b: [0.0, 0.58, 0.62], radius: 0.13, softness: 0.06, fuelRate: 4.6, heat: 0.88, flicker: 0.76, direction: [0, 0.72, 0.68], speed: 1.4, velocityResponse: 6 }),
      createBrush('ruine-fenetre', { kind: 'fuel', shape: 'sphere', a: [0.55, 0.68, 0.56], radius: 0.11, softness: 0.06, fuelRate: 3.8, heat: 0.86, flicker: 0.78, direction: [0.12, 0.78, 0.58], speed: 1.3, velocityResponse: 6 }),
      createBrush('ruine-toit', { kind: 'fuel', shape: 'capsule', a: [0.06, 1.12, 0.0], b: [0.32, 1.30, 0.02], radius: 0.17, softness: 0.08, fuelRate: 5.4, heat: 0.90, flicker: 0.78 }),
    ] },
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
