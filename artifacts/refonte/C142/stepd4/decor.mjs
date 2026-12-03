import { readFileSync, writeFileSync } from 'node:fs';
import { PRESETS } from '../../../../src/core/presets.ts';
import { coalLayout } from '../../../../src/core/render/coalBed.ts';

const table = new URL('../../../../crates/flame-core/assets/approx-recipes.json', import.meta.url);
const recipes = JSON.parse(readFileSync(table));
for (const preset of PRESETS) {
  recipes[preset.id].props = preset.props.map(({solid, color}) => ({
    shape: solid.shape, a: solid.a, b: solid.b, radius: solid.radius ?? 0,
    rgb: color.slice(1).match(/../g).map(channel => parseInt(channel, 16)),
  }));
}
recipes.brasier.coalBed = true;
writeFileSync(table, JSON.stringify(recipes));
const source = PRESETS.find(preset => preset.id === 'brasier').brushes[0];
export const coals = coalLayout(source).map(({x,y,z,size,ash}) => [x,y,z,size,ash]);
writeFileSync(new URL('../../../../crates/flame-core/assets/approx-coals.json', import.meta.url), JSON.stringify(coals));
