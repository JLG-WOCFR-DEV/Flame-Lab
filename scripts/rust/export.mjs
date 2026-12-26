/** Versioned, deterministic TS oracles. --check never writes a fixture. */
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PRESETS as ALL_PRESETS } from '../../src/core/presets.ts';
import { TSL_ONLY_PRESETS } from '../../src/core/engine/select.ts';
// C52: TSL-only recipes stay out of the wasm parity exports.
// C77: embers are TSL only; the frozen Rust contract never sees them.
const PRESETS = ALL_PRESETS.filter((p) => !TSL_ONLY_PRESETS.has(p.id)).map(({ embers: _embers, ...preset }) => preset);
import { DEFAULT_COMBUSTION as TSL_COMBUSTION, frozenCombustionParams, reactCell, radiativeCool, integrateParcel } from '../../src/core/sim/combustion.ts';
// C81: the oxygen keys are TSL only; the frozen Rust contract never sees them.
const DEFAULT_COMBUSTION = frozenCombustionParams(TSL_COMBUSTION);
import { DEFAULT_FLOW, FlameSolver, frozenFlowParams } from '../../src/core/sim/FlameSolver.ts';
const FROZEN_DEFAULT_FLOW = frozenFlowParams(DEFAULT_FLOW);
import { DEFAULT_RENDER, frozenRenderParams } from '../../src/core/render/flameShading.ts';
import { createGridSpec, GRID_TIERS } from '../../src/core/sim/gridSpec.ts';
import { createBrush, brushSignedDistance, brushWeight, estimateBrushPower, packBrushes, withoutFuelProfile } from '../../src/core/sim/emitters.ts';
import { rasterizeSolids } from '../../src/core/sim/solids.ts';
import { confinementGate, confinementGateActive, sideDistance, spongeFactor, spongeRamp, topDistance, viscosityWeight } from '../../src/core/sim/stabilizers.ts';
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
for (const file of ['presets.ts', 'FlameCore.ts', 'sim/FlameSolver.ts', 'sim/gridSpec.ts', 'sim/combustion.ts', 'sim/multigrid.ts', 'sim/emitters.ts', 'sim/solids.ts', 'sim/stabilizers.ts']) {
  hashes[file] = createHash('sha256').update(await readFile(new URL(`src/core/${file}`, root))).digest('hex');
}
const recipes = PRESETS.map(p => ({ ...p, brushes: p.brushes.map(withoutFuelProfile), aspect: p.aspect ?? [1, 2, 1], combustion: frozenCombustionParams({ ...DEFAULT_COMBUSTION, ...p.combustion }),
  // C75: the Rust contract is frozen and refuses unknown fields; TSL-only render keys stay out of the export.
  flow: frozenFlowParams({ ...DEFAULT_FLOW, ...p.flow }), render: frozenRenderParams({ ...DEFAULT_RENDER, ...p.render }) }));
// These hashes describe the frozen wasm recipe snapshot. Regenerate and
// compare its recipe data, while leaving its embedded provenance intact.
const frozen = JSON.parse(await readFile(new URL('crates/flame-core/assets/recipes.json', root), 'utf8'));
await write('recipes.json', { schema: 1, sourceHashes: frozen.sourceHashes, recipes });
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
// C48 stabilizer formulas: neutral defaults plus the candidates and edge cases.
const stabilizerParams = [
  { ...FROZEN_DEFAULT_FLOW },
  { ...FROZEN_DEFAULT_FLOW, confinementHeatMin: 0.3, confinementHeatMax: 1.2, confinementSourceCut: 1, confinementFloor: 0.05 },
  { ...FROZEN_DEFAULT_FLOW, confinementHeatMin: 1, confinementHeatMax: 1, confinementSourceCut: 0.5, confinementFloor: 0 },
  { ...FROZEN_DEFAULT_FLOW, viscosity: 2e-4, viscosityHeat: 2, spongeSide: 6, spongeTop: 3, spongeCells: 5 },
  { ...FROZEN_DEFAULT_FLOW, viscosity: 0.05, viscosityHeat: 2, spongeSide: 6, spongeTop: 3, spongeCells: 0 },
];
const stabilizers = [];
for (const params of stabilizerParams) for (const [heat, source, height] of [[0, 0, 0], [0.5, 0.3, 0.02], [1.5, 1.4, 0.4], [-1, -0.2, 2]]) {
  for (const [dt, h] of [[1 / 60, 0.0225], [1 / 60, 0.1125], [0.1, 0.01]]) {
    stabilizers.push({ params, heat, source, height, dt, h, active: confinementGateActive(params),
      gate: confinementGate(heat, source, height, params), viscosity: viscosityWeight(heat, params, dt, h) });
  }
}
const sponges = [];
for (const dims of [[8, 16, 8], [64, 128, 64]]) for (const c of [[0, 0, 0], [3, 15, 7], [31, 120, 2], [5, 9, 5]]) {
  const cell = c.map((v, a) => Math.min(v, dims[a] - 1));
  for (const [rate, width] of [[0, 5], [6, 5], [3, 10], [6, 0]]) {
    const side = sideDistance(cell, dims), top = topDistance(cell, dims);
    sponges.push({ dims, cell, rate, width, side, top, sideFactor: spongeFactor(rate, spongeRamp(side, width), 1 / 60),
      topFactor: spongeFactor(rate, spongeRamp(top, 2 * width), 1 / 60) });
  }
}
await write('sim-cases.json',{schema:1,sourceHashes:hashes,grids,reactions,brushes,solids,convergence,ghosts,stabilizers,sponges,
  cooling:[0,0.1,1,4].flatMap(heat=>[0,1/60,1,10].map(dt=>({heat,dt,expected:radiativeCool(heat,1,dt)}))),
  parcel:integrateParcel({fuel:1,heat:0.6,soot:0,reaction:0},DEFAULT_COMBUSTION,1/60,240)});
console.log(`Rust: six recettes, ${grids.length} grilles et miroirs TS ${process.argv.includes('--check')?'vérifiés':'exportés'}.`);

await import('./native-catalog.mjs');
