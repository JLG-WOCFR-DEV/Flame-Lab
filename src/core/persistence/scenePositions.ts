import type { FlamePreset, PresetId } from '../presets.ts';
import type { Vec3 } from '../sim/emitters.ts';

export type ScenePositions = Readonly<Partial<Record<string, Vec3>>>;

// Authored ordinals are persistent IDs. Retain them if a recipe is reordered.
export const solidPositionId = (index: number) => `solide-${index}`;
export const decorPositionId = (id: string) => `decor-${id}`;
export const positionableDecor = (preset: PresetId) => preset === 'bois' ? 'piece' : preset === 'bougie' ? 'bougie' : undefined;

export function placeRecipe(preset: FlamePreset, emitters?: ScenePositions, obstacles?: ScenePositions): FlamePreset {
  const shifted = ([x, y, z]: Vec3, anchor: Vec3, position: Vec3): Vec3 =>
    [x - anchor[0] + position[0], y - anchor[1] + position[1], z - anchor[2] + position[2]];
  const translate = <T extends { shape: string; a: Vec3; b: Vec3 }>(shape: T, position: Vec3, anchor = shape.a): T => ({
    ...shape,
    a: shifted(shape.a, anchor, position),
    b: shape.shape === 'capsule' ? shifted(shape.b, anchor, position) : shape.b,
  });
  return {
    ...preset,
    brushes: emitters ? preset.brushes.map(brush => {
      const position = emitters[brush.id];
      return position ? translate(brush, position) : brush;
    }) : preset.brushes,
    solids: obstacles ? preset.solids.map((solid, index) => {
      const position = obstacles[solidPositionId(index)];
      return position ? translate(solid, position) : solid;
    }) : preset.solids,
    props: obstacles ? preset.props.map((prop, index) => {
      const position = obstacles[solidPositionId(index)];
      return position ? { ...prop, solid: translate(prop.solid, position, preset.solids[index].a) } : prop;
    }) : preset.props,
  };
}
