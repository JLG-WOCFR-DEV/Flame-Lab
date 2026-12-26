import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { PRESETS } from '../../src/core/presets.ts';
import { DEFAULT_RENDER, frozenRenderParams } from '../../src/core/render/flameShading.ts';
import { DEFAULT_COMBUSTION } from '../../src/core/sim/combustion.ts';
import { DEFAULT_FLOW, frozenFlowParams } from '../../src/core/sim/FlameSolver.ts';
import { DEFAULT_SOLID_FUEL, heatWood, pyrolyseWood, woodInjection } from '../../src/core/sim/solidFuel.ts';

const cabin = PRESETS.find(p => p.id === 'cabane');
const render = { ...DEFAULT_RENDER, ...cabin.render };
const nativeLook = Object.fromEntries(['fireGlow', 'fireGlowRadius', 'edgeFade', 'edgeFadeCells', 'sharpen'].map(k => [k, render[k]]));
const save = (name, data) => {
  const path = new URL('../../crates/flame-core/assets/' + name, import.meta.url);
  const bytes = JSON.stringify(data) + '\n';
  if (process.argv.includes('--check')) assert.equal(readFileSync(path, 'utf8') === bytes, true, name);
  else writeFileSync(path, bytes);
};
const { id, worldHeight, aspect, boundary, camera, brushes, solids, collapse } = cabin;
save('native-cabin.json', { id, worldHeight, aspect, boundary, camera, brushes, solids, collapse,
  combustion: { ...DEFAULT_COMBUSTION, ...cabin.combustion }, flow: frozenFlowParams({ ...DEFAULT_FLOW, ...cabin.flow }),
  render: { ...frozenRenderParams(render), ...nativeLook }, solidFuel: { ...DEFAULT_SOLID_FUEL, ...cabin.solidFuel } });
const vectors = [];
for (const wood of [0, 0.02, 1]) for (const faces of [0, 1, 6]) for (const heat of [0, 0.5, 1]) {
  const params = DEFAULT_SOLID_FUEL, dt = 1 / 60;
  const theta = heatWood(0.65, heat, -0.5, 0.99, params, dt, 0.02);
  const cell = pyrolyseWood(wood, theta, 0.2, faces, params, dt);
  vectors.push({ wood, faces, heat, cell, injection: woodInjection(cell.emission, params, dt) });
}
save('cabin-vectors.json', vectors);

import { createGridSpec } from '../../src/core/sim/gridSpec.ts';
import { buildCollapseLayout, supportSums, decideCollapse, effectiveSolid, emptyGroupStates } from '../../src/core/sim/collapse.ts';
import { resetWood } from '../../src/core/sim/solidFuel.ts';

const grid = createGridSpec('S', worldHeight, aspect);
const layout = buildCollapseLayout(grid, solids, collapse, 1);
const wood = resetWood(layout.box, DEFAULT_SOLID_FUEL);
let states = emptyGroupStates();
let mask = effectiveSolid(grid.dims, layout, wood, states, 0.02);
const globalIndex = i => {
  const [bx, by] = layout.box.dims, [x, y, z] = layout.box.offset, [nx, ny] = grid.dims;
  return x + i % bx + nx * (y + Math.floor(i / bx) % by + ny * (z + Math.floor(i / (bx * by))));
};
const frames = [];
for (let tick = 0; tick < 4; tick++) {
  for (let i = 0; i < wood.length / 4; i++) {
    if ((tick === 1 && (layout.groups[4*i+1] & 8)) || (tick === 2 && layout.groups[4*i+1]) || (tick === 3 && layout.groups[4*i+2])) wood[4*i] = 0;
  }
  const sums = supportSums(wood, 4, layout.box, layout.groups, i => mask[globalIndex(i)] > 0.5);
  states = decideCollapse(states, sums, layout, collapse, tick);
  mask = effectiveSolid(grid.dims, layout, wood, states, 0.02);
  const bytes = Uint8Array.from(mask, x => Number(x > 0.5));
  const edges = [];
  for (let i = 0; i < bytes.length; i++) if (bytes[i] !== (bytes[i - 1] ?? 0)) edges.push(i);
  const [nx, ny] = grid.dims;
  const [x,y,z] = [0,0.085,0.4].map((v,a) => Math.floor((v + (a===1 ? 0 : grid.worldSize[a]/2))/grid.cellSize));
  const door = x + nx*(y+ny*z);
  frames.push({ sums: [...sums], states, edges, door, blocked: Boolean(bytes[door]) });
}
save('cabin-collapse.json', frames);

import { stepWoodCpu } from '../../src/core/sim/solidFuel.ts';
const heatedWood = resetWood(layout.box, DEFAULT_SOLID_FUEL);
for (let i=0; i<heatedWood.length/4; i++) {
  if (heatedWood[4*i]>0) heatedWood[4*i+1] = globalIndex(i)%2 ? 0.6 : 0.8;
}
const domain = { dims:grid.dims, h:grid.cellSize, box:layout.box, wood:heatedWood,
  solid:Uint8Array.from(layout.occupancy,c=>Number(c>127)), heat:new Float32Array(grid.cellCount).fill(1),
  fuel:new Float32Array(grid.cellCount) };
stepWoodCpu(domain,DEFAULT_SOLID_FUEL,1/60,()=>1,{time:0,debrisFall:()=>-1});
const samples=[];
for(let i=0,seen=0;i<heatedWood.length/4;i++) {
  if (layout.box.occupancy[i]>127 && seen++%47===0) samples.push([globalIndex(i),...heatedWood.slice(4*i,4*i+4)]);
}
save('cabin-heated.json',samples);
