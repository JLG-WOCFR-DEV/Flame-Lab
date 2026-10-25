/** Versioned, deterministic TS oracles. --check never writes a fixture. */
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PRESETS } from '../../src/core/presets.ts';
import { DEFAULT_COMBUSTION, reactCell, radiativeCool, integrateParcel } from '../../src/core/sim/combustion.ts';
import { DEFAULT_FLOW, FlameSolver } from '../../src/core/sim/FlameSolver.ts';
import { DEFAULT_RENDER } from '../../src/core/render/flameShading.ts';
import { createGridSpec, GRID_TIERS } from '../../src/core/sim/gridSpec.ts';
import { createBrush, brushSignedDistance, brushWeight, estimateBrushPower, packBrushes } from '../../src/core/sim/emitters.ts';
import { rasterizeSolids } from '../../src/core/sim/solids.ts';
import { createCpuHierarchy, vCycleCpu, residualRms, prolongSample } from '../../src/core/sim/multigrid.ts';
import '../s1/export-reference.mjs';

const root = new URL('../../', import.meta.url);
const write = async (name, data) => {
  const path = new URL(`crates/flame-core/assets/${name}`, root);
  const text = JSON.stringify(data) + '\n';
  if (process.argv.includes('--check')) {
    if (await readFile(path, 'utf8') !== text) throw new Error(`Export TS périmé : ${name}; lancer npm run rust:export`);
  } else await writeFile(path, text);
};
const hashes = {};
for (const file of ['presets.ts', 'FlameCore.ts', 'sim/FlameSolver.ts', 'sim/gridSpec.ts', 'sim/combustion.ts', 'sim/multigrid.ts', 'sim/emitters.ts', 'sim/solids.ts']) {
  hashes[file] = createHash('sha256').update(await readFile(new URL(`src/core/${file}`, root))).digest('hex');
}
const recipes = PRESETS.map(p => ({ ...p, aspect: p.aspect ?? [1, 2, 1], combustion: { ...DEFAULT_COMBUSTION, ...p.combustion },
  flow: { ...DEFAULT_FLOW, ...p.flow }, render: { ...DEFAULT_RENDER, ...p.render } }));
await write('recipes.json', { schema: 1, sourceHashes: hashes, recipes });
const grids = [];
for (const recipe of recipes) for (const tier of GRID_TIERS) {
  const grid = createGridSpec(tier, recipe.worldHeight, recipe.aspect);
  // Constructor builds the real dispatch schedule without any GPU device.
  const solver = new FlameSolver({ renderer: {}, grid, boundary: recipe.boundary });
  grids.push({ recipe: recipe.id, ...grid, dispatches: solver.dispatchesPerStep });
  solver.dispose();
}
const reactions = [];
for (const recipe of [...recipes, { id: 'default', combustion: DEFAULT_COMBUSTION }]) {
  for (const cell of [[1,0,0,0], [1,1.5,0,0], [1e6,1e6,1e6,0], [-3,-2,-1,0], [2,3,0,0], [0,2,1,0], [2,2,1,0]]) {
    for (const dt of [0, 1/240, 1/60, 0.1, 1]) {
      const input = Object.fromEntries(['fuel','heat','soot','reaction'].map((key,i)=>[key,cell[i]]));
      reactions.push({ recipe: recipe.id, params: recipe.combustion, cell, dt, expected: Object.values(reactCell(input, recipe.combustion, dt)) });
    }
  }
}
const brushes = [];
for (const shape of ['sphere','capsule','box']) for (const kind of ['fuel','force','quench','heat']) {
  const brush = createBrush(`${shape}-${kind}`, { shape, kind, a:[0,0,0], b:shape==='box'?[0.5,0.1,0.5]:[1,0,0], radius:shape==='box'?0:0.1, softness:0.02, velocityResponse:60 });
  for (const point of [[0,0,0],[0.1,0,0],[0.2,0,0],[0.5,0,0],[0.4,0,0.4]]) {
    brushes.push({ brush, point, distance:brushSignedDistance(brush,point), weight:brushWeight(brush,point), power:estimateBrushPower(brush), packed:[...packBrushes([brush],1/60)] });
  }
}
const solids = recipes.map(p => {
  const dims = [8,16,8], cellSize=p.worldHeight/dims[1];
  const grid={tier:'S',dims,cellSize,worldSize:dims.map(v=>v*cellSize),cellCount:1024};
  return {recipe:p.id,grid,mask:[...rasterizeSolids(grid,[0,0,0],p.solids)]};
});
const convergence = [];
for (const [dims, flags, obstacle] of [[[16,32,16],{topOpen:1,sidesOpen:1},false],[[16,32,16],{topOpen:1,sidesOpen:0},false],[[24,48,24],{topOpen:1,sidesOpen:1},true]]) {
  const count=dims.reduce((a,b)=>a*b),solid=new Float32Array(count);let seed=7;
  for(let z=0;z<dims[2];z++) for(let y=0;y<dims[1];y++) for(let x=0;x<dims[0];x++) {
    if(obstacle&&y<dims[1]/8&&Math.abs(x-dims[0]/2)<dims[0]/5&&Math.abs(z-dims[2]/2)<dims[2]/10)solid[x+dims[0]*(y+dims[1]*z)]=1;
  }
  const states=createCpuHierarchy(dims,solid),h=1/dims[1];
  for(let i=0;i<count;i++) { if(solid[i])continue;seed=(Math.imul(seed,1664525)+1013904223)>>>0;states[0].rhs[i]=seed/4294967296*2-1; }
  const residuals=[residualRms(states,h,flags)];
  for(let i=0;i<6;i++){vCycleCpu(states,h,flags);residuals.push(residualRms(states,h,flags));}
  convergence.push({dims,flags,obstacle,residuals});
}
const ghosts=[];
for(const topOpen of [0,1])for(const sidesOpen of [0,1])for(const point of [[0,0,0],[3,3,3],[0,3,0],[2,0,1]]) {
  const data=Float32Array.from([1,2,3,4,5,6,7,8]);const flags={topOpen,sidesOpen};
  ghosts.push({point,flags,expected:prolongSample(data,[2,2,2],...point,flags)});
}
await write('sim-cases.json',{schema:1,sourceHashes:hashes,grids,reactions,brushes,solids,convergence,ghosts,
  cooling:[0,0.1,1,4].flatMap(heat=>[0,1/60,1,10].map(dt=>({heat,dt,expected:radiativeCool(heat,1,dt)}))),
  parcel:integrateParcel({fuel:1,heat:0.6,soot:0,reaction:0},DEFAULT_COMBUSTION,1/60,240)});
console.log(`Rust: six recettes, ${grids.length} grilles et miroirs TS ${process.argv.includes('--check')?'vérifiés':'exportés'}.`);
