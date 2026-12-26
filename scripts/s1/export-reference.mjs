/** CPU reference cases and immutable scene inputs; never creates a GPU device. */
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { getPreset } from '../../src/core/presets.ts';
import { DEFAULT_COMBUSTION, frozenCombustionParams, reactCell } from '../../src/core/sim/combustion.ts';
import { DEFAULT_FLOW, frozenFlowParams } from '../../src/core/sim/FlameSolver.ts';
import { DEFAULT_RENDER, frozenRenderParams, sampleEmission, henyeyGreenstein } from '../../src/core/render/flameShading.ts';
import { createCpuHierarchy, vCycleCpu, residualRms } from '../../src/core/sim/multigrid.ts';
import { createGridSpec } from '../../src/core/sim/gridSpec.ts';
import { packBrushes } from '../../src/core/sim/emitters.ts';
import { rasterizeSolids } from '../../src/core/sim/solids.ts';
import { createNoiseVolumeData } from '../../src/core/noise.ts';
import { generateBlackbodyLut } from '../../src/shared/blackbody.ts';

const root = new URL('../../crates/flame-core/assets/', import.meta.url);
await mkdir(root, { recursive: true });
const preset = getPreset('bois'), grid = createGridSpec('M', preset.worldHeight);
// C81: frozen Rust contract, without the TSL-only oxygen keys.
const combustion = frozenCombustionParams({ ...DEFAULT_COMBUSTION, ...preset.combustion });
// C75: frozen Rust contract, without the TSL-only render keys.
const render = frozenRenderParams({ ...DEFAULT_RENDER, ...preset.render, temporalBlend: 0, bloomStrength: 0 });
const scene = { preset: preset.id, grid, combustion, flow: frozenFlowParams({ ...DEFAULT_FLOW, ...preset.flow }),
  render, camera: preset.camera, boundary: preset.boundary, brushes: [...packBrushes(preset.brushes, 1 / 60)] };
const write = async (name, data) => {
  if (process.argv.includes('--check')) {
    const expected = Buffer.from(data);
    const actual = await readFile(new URL(name, root));
    if (!actual.equals(expected)) throw new Error(`Export TS périmé : ${name}; lancer npm run rust:export`);
  } else await writeFile(new URL(name, root), data);
};
await write('scene.json', JSON.stringify(scene, null, 2) + '\n');
await write('noise.rgba8', createNoiseVolumeData());
await write('solid.r8', rasterizeSolids(grid, [0, 0, 0], preset.solids));
await write('blackbody.rgba32', Buffer.from(generateBlackbodyLut().buffer));
const reactions = [];
for (const dt of [0, 1 / 120, 1 / 60, 0.5]) for (const heat of [0, 0.3, 0.425, 0.55, 1.1, 4]) {
  const cell = { fuel: heat === 4 ? 8 : 0.7, heat, soot: heat === 0 ? -0.2 : 0.12, reaction: 2 };
  reactions.push({ cell, dt, expected: reactCell(cell, combustion, dt) });
}
const shading = [];
for (const heat of [0, 0.55, 0.7, 1, 2, 4, 9]) for (const soot of [0, 0.05, 0.3]) {
  shading.push({ heat, soot, reaction: 1.3, expected: sampleEmission(heat, soot, 1.3, render) });
}
const pressure = [];
for (const dims of [[4, 8, 4], [3, 6, 3], [8, 8, 8]]) for (const open of [0, 1]) {
  const solid = new Float32Array(dims.reduce((a, b) => a * b));
  for (let i = 0; i < solid.length; i++) solid[i] = i % 19 === 0 ? 1 : 0;
  const h = 0.125, flags = { topOpen: open, sidesOpen: open };
  const states = createCpuHierarchy(dims, solid);
  states[0].rhs.set(Array.from(solid, (_, i) => Math.sin(i * 0.3) - 0.1));
  const rhs = [...states[0].rhs];
  for (let i = 0; i < 3; i++) vCycleCpu(states, h, flags);
  pressure.push({ dims, solid: [...solid], rhs, h, flags, cycles: 3, expected: [...states[0].a], residual: residualRms(states, h, flags) });
}
const sourceHashes = {};
for (const path of ['src/core/sim/combustion.ts', 'src/core/sim/multigrid.ts', 'src/core/render/flameShading.ts', 'src/core/presets.ts']) {
  sourceHashes[path] = createHash('sha256').update(await readFile(new URL('../../' + path, import.meta.url))).digest('hex');
}
await write('cpu-cases.json', JSON.stringify({ schema: 1, sourceHashes, reactions, shading, pressure,
  phase: [-1, 0, 0.7, 1].map(cosTheta => ({ cosTheta, g: render.anisotropy, expected: henyeyGreenstein(cosTheta, render.anisotropy) })) }) + '\n');
console.log('S1: scene Bois M, deterministic noise/solids/LUT and independent TS CPU cases exported.');
