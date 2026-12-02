// Compare the native snapshots to this checkout's TSL C37 capture at the same instants.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { indicators, PNG } from '../recipes/analysis.mjs';
import { RECIPES, VIEWPORT } from '../recipes/config.mjs';
import { PARITY_FRAME_KEYS, parityReference } from '../recipes/parity.mjs';

const root = 'artifacts/refonte/C140',
  native = join(root, 'native-images'),
  tsl = join(root, 'tsl-c37');
const loadNative = (id, step) => {
  const image = new PNG(VIEWPORT);
  image.data = readFileSync(join(native, `${id}-${step}.rgba`));
  writeFileSync(join(native, `${id}-${step}.png`), PNG.sync.write(image));
  return image;
};
const loadTSL = (id, time) =>
  PNG.sync.read(readFileSync(join(tsl, `1-${id}`, String(time).replace('.', '_') + 's.png')));
const rows = [];
for (const [id, calibration] of Object.entries(RECIPES)) {
  const backNative = loadNative(id, 0),
    backTSL = loadTSL(id, 0);
  for (const step of id === 'brasier' ? [30, 120, 480] : [30, 120]) {
    const time = step / 60;
    const rust = indicators(loadNative(id, step), backNative, id, calibration);
    const reference = indicators(loadTSL(id, time), backTSL, id, calibration);
    const outside = PARITY_FRAME_KEYS.filter((k) => {
      const a = rust[k],
        b = reference[k];
      return a === null || b === null || typeof a === 'boolean'
        ? a !== b
        : Math.abs(a - b) > parityReference({ centre: b }, k).allowance;
    });
    rows.push({ id, time, rust, reference, outside });
  }
}
writeFileSync(join(root, 'native-tsl-images.json'), JSON.stringify(rows, null, 2) + '\n');
console.log(
  `C140 : ${rows.length} comparaisons, ${rows.filter((r) => r.outside.length === 0).length} dans toutes les tolérances C44.`,
);
