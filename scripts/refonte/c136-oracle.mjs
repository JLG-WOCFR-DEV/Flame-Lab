// Feed the Rust oracle live TSL values. No baked copies of the reference functions.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getPreset } from '../../src/core/presets.ts';
import { DEFAULT_RENDER, edgeFadeFactor, fireGlowGather, fireGlowSource, sharpenScalar } from '../../src/core/render/flameShading.ts';

const catalog = JSON.parse(readFileSync(new URL('../../crates/flame-core/assets/native-look.json', import.meta.url)));
const look = { ...DEFAULT_RENDER, ...getPreset('bois').render };
for (const [id, native] of Object.entries(catalog)) {
  const resolved = { ...DEFAULT_RENDER, ...getPreset(id).render };
  for (const [key, value] of Object.entries(native)) assert.equal(value, resolved[key], id + '.' + key);
}
const dims = [32, 32, 32];
const field = ([x, y, z]) => ({
  heat: x >= 18 && x <= 23 ? 2 : 0, soot: 0.125,
  inside: [x,y,z].every(v => v >= 0 && v <= 32),
});
const gathers = [];
for (const x of [1, 7, 13, 17, 25, 31]) for (const wall of [false,true]) {
  const origin = [x, 17, 17];
  const value = fireGlowGather(field, origin, look, ([x]) => wall && x === 15 ? 0.125 : 0);
  gathers.push({ x, wall, value, source: fireGlowSource(value, 0.45, 0.125, look) });
}
const edges = [];
for (const x of [0,2,16,31]) for (const y of [0,16,31,32]) for (const open of [0,1]) {
  const position = [x,y,16];
  const value = edgeFadeFactor(position,dims,{topOpen: open, sidesOpen:open},look,face=>face==='x-' ? 0.25 : 0);
  edges.push({position,open,value});
}
const sharp = [[0,2],[0.02,1],[1,0],[1,2],[1,1]].map(([fine,low]) => ({fine,low,value:sharpenScalar(fine,low,look.sharpen)}));
console.log(JSON.stringify({gathers,edges,sharp}));
