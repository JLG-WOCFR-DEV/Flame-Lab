import { placeRecipe } from '../core/persistence/scenePositions.ts';
import type { SceneDocument } from '../core/persistence/sceneDocument.ts';
import { createGridSpec } from '../core/sim/gridSpec.ts';
import { getPreset } from '../core/presets.ts';
import { buildObstacleMask } from '../core/obstacles/index.ts';

export async function preparePlacedRecipe(document: SceneDocument, signal?: AbortSignal) {
  const preset = getPreset(document.preset);
  const solidsMoved = Object.keys(document.obstacles ?? {}).some(id => id.startsWith('solide-'));
  const resolved = placeRecipe(preset, document.emitters, solidsMoved ? document.obstacles : undefined);
  const grid = createGridSpec(document.tier, preset.worldHeight * (document.domainScale ?? 1), preset.aspect, document.domainSteps);
  const mask = solidsMoved ? await buildObstacleMask(grid, [0, 0, 0], [], signal, resolved.solids) : undefined;
  signal?.throwIfAborted();
  return { preset: resolved, mask, grid };
}

export function hasScenePositions(document: SceneDocument): boolean {
  return Boolean(document.emitters || document.obstacles);
}
