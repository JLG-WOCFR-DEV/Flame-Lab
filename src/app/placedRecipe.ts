import { placeRecipe } from '../core/persistence/scenePositions.ts';
import type { SceneDocument } from '../core/persistence/sceneDocument.ts';
import { createGridSpec } from '../core/sim/gridSpec.ts';
import { getPreset } from '../core/presets.ts';
import { buildRecipeObstacles } from '../core/obstacles/index.ts';
import { DEFAULT_SOLID_FUEL } from '../core/sim/solidFuel.ts';

export async function preparePlacedRecipe(document: SceneDocument, signal?: AbortSignal) {
  const preset = getPreset(document.preset);
  const solidsMoved = Object.keys(document.obstacles ?? {}).some(id => id.startsWith('solide-'));
  const resolved = placeRecipe(preset, document.emitters, solidsMoved ? document.obstacles : undefined);
  const grid = createGridSpec(document.tier, preset.worldHeight * (document.domainScale ?? 1), preset.aspect, document.domainSteps);
  const collapse = resolved.solidFuel && resolved.collapse
    ? { groups: resolved.collapse, woodLoad: { ...DEFAULT_SOLID_FUEL, ...resolved.solidFuel }.woodLoad }
    : undefined;
  const geometry = solidsMoved ? await buildRecipeObstacles(grid, { solids: resolved.solids, collapse }, signal) : undefined;
  signal?.throwIfAborted();
  return { preset: resolved, ...geometry, grid };
}

export function hasScenePositions(document: SceneDocument): boolean {
  return Boolean(document.emitters || document.obstacles);
}
