import { simpleControlPatch, SIMPLE_CONTROLS, SIMPLE_CONTROL_LIMIT } from '../../src/app/simpleControls.ts';
import { PRESETS } from '../../src/core/presets.ts';
import { createSceneDocument } from '../../src/core/persistence/sceneDocument.ts';

const anchors = [-SIMPLE_CONTROL_LIMIT, 0, SIMPLE_CONTROL_LIMIT];
const positions = Array.from({ length: 2 * SIMPLE_CONTROL_LIMIT + 1 }, (_, index) => index - SIMPLE_CONTROL_LIMIT);
const exhaustive = process.argv.includes('--positions');

const recipes = PRESETS.map(({ id }) => {
  const values = (exhaustive ? positions : anchors).map(value =>
    SIMPLE_CONTROLS.map(control => simpleControlPatch(id, control.id, value)));
  return { document: createSceneDocument(id), values };
});
process.stdout.write(`[\n${recipes.map(recipe => `  ${JSON.stringify(recipe)}`).join(',\n')}\n]\n`);
