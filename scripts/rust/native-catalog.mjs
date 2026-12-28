import * as THREE from 'three/webgpu';
import { stripTypeScriptTypes } from 'node:module';
// Export the studio catalogue independently of the frozen solver projection.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { carriedAim, carriedNozzle, CARRIED, createCarriedSession, createFirstPersonSpace, moveEye, viewBasis } from '../../src/core/tools.ts';
import { RENDER_PROFILES } from '../../src/core/renderProfiles.ts';
import { PRESETS } from '../../src/core/presets.ts';
import { STUDIO_SCENES } from '../../src/app/scenes/catalogue.ts';
import { assembleDecor } from '../../src/app/scenes/decor.ts';
import { createGridSpec, GRID_TIERS } from '../../src/core/sim/gridSpec.ts';
import { voxelizeObstacles } from '../../src/core/obstacles/voxelize.ts';
import { DEFAULT_RENDER, frozenRenderParams } from '../../src/core/render/flameShading.ts';
import { DEFAULT_FLOW, frozenFlowParams } from '../../src/core/sim/FlameSolver.ts';
import { DEFAULT_COMBUSTION, frozenCombustionParams } from '../../src/core/sim/combustion.ts';
import { createShowSession } from '../../src/core/show/session.ts';
import { showDomain } from '../../src/core/show/score.ts';
import { MAX_BRUSHES, withoutFuelProfile } from '../../src/core/sim/emitters.ts';


if (process.argv.includes('--corridor-trace')) {
  const preset = PRESETS.find(p => p.id === 'couloir');
  const grid = createGridSpec('M', preset.worldHeight, preset.aspect);
  const [x, y, z] = grid.worldSize;
  const space = createFirstPersonSpace({ min: [-x / 2, 0, -z / 2], max: [x / 2, y, z / 2] }, preset.solids, preset.firstPerson);
  const session = createCarriedSession(space);
  const eye = [...preset.camera.position];
  const forward = [], right = [], up = [];
  const trace = [];
  const nozzlePoses = [];
  const dt = 1 / 60;
  for (let frame = 0; frame < 90; frame++) {
    const yaw = frame < 30 ? frame * dt * 0.3 : 29 * dt * 0.3;
    viewBasis(yaw, Math.atan(-0.05), forward, right, up);
    if (frame < 30) moveEye(space, eye, dt * preset.firstPerson.walkSpeed * Math.cos(yaw), dt * preset.firstPerson.walkSpeed * Math.sin(yaw));
    const pose = { position: [...eye], target: eye.map((v, i) => v + forward[i]), fov: preset.camera.fov };
    const brushes = session.update(dt, { eye, forward, right, up, trigger: frame >= 15 && frame < 60, pilot: frame < 80, room: 2 });
    if (process.argv.includes('--nozzle-poses')) {
      const input = { eye, forward, right, up };
      const tip = carriedNozzle([], input);
      const aim = carriedAim([], input, tip);
      const prop = new THREE.Object3D();
      prop.position.fromArray(tip);
      prop.lookAt(new THREE.Vector3(...tip).add(new THREE.Vector3(...aim)));
      prop.updateMatrixWorld();
      nozzlePoses.push(prop.matrixWorld.elements.map(Math.fround));
    }
    trace.push({ frame, command: { type: 'camera', pose } }, { frame, command: { type: 'brushes', brushes: structuredClone(brushes) } });
  }
  console.log(JSON.stringify({ preset, carried: CARRIED, trace, ...(nozzlePoses.length && { nozzlePoses }) }));
  process.exit(0);
}

const source = await readFile(new URL('../../src/core/FlameCore.ts', import.meta.url), 'utf8');
const propsSource = await readFile(new URL('../../src/core/render/sceneProps.ts', import.meta.url), 'utf8');
const nozzleSource = propsSource.slice(propsSource.indexOf('function createNozzleProp()'), propsSource.indexOf('function modelGeometry('));
const nozzle = new Function('THREE', stripTypeScriptTypes(nozzleSource) + '\nreturn createNozzleProp();')(THREE);
nozzle.children[2].material.emissiveIntensity = 2.5;
const { meshSnapshot, sceneRecipe } = await import('./scene-export.mjs');

// Visual mixture at full local premixing. Zero retains the reference pipelines.
const flameRegimes = {
  bougie: 1, bois: 0.88, torche: 0.96, brasier: 0.8, lance: 0.94,
  fumee: 0, cabane: 0.8, couloir: 0.94, festival: 0.8, arene: 0.94,
};
// Spectacle recipes added after the native catalogue (tornade, chalumeau, explosion) stay web-only.
const recipes = PRESETS.filter(p => p.id in flameRegimes).map(p => {
  const { id, label, worldHeight, boundary, camera } = p;
  const render = { ...DEFAULT_RENDER, ...p.render };
  const expected = {
    id, worldHeight, aspect: p.aspect ?? [1, 2, 1], boundary, camera,
    combustion: id === 'cabane' ? { ...DEFAULT_COMBUSTION, ...p.combustion }
      : frozenCombustionParams({ ...DEFAULT_COMBUSTION, ...p.combustion }),
    flow: frozenFlowParams({ ...DEFAULT_FLOW, ...p.flow }),
    render: {
      ...frozenRenderParams(render),
      ...Object.fromEntries(['fireGlow', 'fireGlowRadius', 'edgeFade', 'edgeFadeCells', 'sharpen'].map(k => [k, render[k]])),
    },
    brushes: p.brushes.map(withoutFuelProfile),
    solids: p.solids.map(({ shape, a, b, radius }) => ({ shape, a, b, radius })),
  };
  return { id, label, unavailable: null, flameRegime: flameRegimes[id], expected };
});
const decors = [];
// The embedded glTF buffers use Three's fetch path, which emits ProgressEvent.
globalThis.ProgressEvent ??= class extends Event {
  constructor(type, data) {
    super(type);
    Object.assign(this, data);
  }
};
for (const scene of STUDIO_SCENES.filter((entry) => !entry.hd)) {
  const { scene: model } = await new GLTFLoader().parseAsync(
    await readFile(new URL('../../public' + scene.asset, import.meta.url), 'utf8'), '',
  );
  const { meshes } = assembleDecor(model, scene, true);
  const props = meshes.map(meshSnapshot);
  const obstacles = props.map(({ world, indices }, i) => {
    const positions = meshes[i].geometry.getAttribute('position');
    return {
      matrixWorld: world.flat(),
      triangles: Float64Array.from(indices.flatMap(v => [positions.getX(v), positions.getY(v), positions.getZ(v)])),
    };
  });
  const preset = PRESETS.find(p => p.id === scene.preset);
  const masks = GRID_TIERS.map(tier => {
    const grid = createGridSpec(tier, preset.worldHeight, preset.aspect);
    const mask = voxelizeObstacles({ grid, floorCenter: [0, 0, 0], meshes: obstacles });
    const runs = [];
    for (let i = 0; i < mask.length;) {
      if (!mask[i]) { i++; continue; }
      const start = i;
      while (mask[i]) i++;
      runs.push([start, i]);
    }
    return { tier, dims: grid.dims, runs };
  });
  const collision = obstacles.map(({ matrixWorld, triangles }) => ({ matrixWorld, triangles: [...triangles] }));
  decors.push({ ...scene, props: props.filter((_, i) => meshes[i].visible), masks, collision });
}
const file = new URL('../../crates/flame-core/assets/native-recipes.json', import.meta.url);
const corridor = PRESETS.find(p => p.id === 'couloir');
const corridorData = {
  scene: sceneRecipe(corridor),
  nozzle: nozzle.children.map((mesh, i) => ({ ...meshSnapshot(mesh), name: `core/carried-nozzle/${i}` })),
  lighting: {
    gain: corridor.decorLight * RENDER_PROFILES.balanced.decorLight,
    stride: RENDER_PROFILES.balanced.decorLightStride,
    hemisphere: corridor.sceneLight.hemisphere,
    key: corridor.sceneLight.key,
    pilotPower: Number(source.match(/const PILOT_LIGHT_POWER = ([0-9.]+)/)[1]),
  },
  session: { firstPerson: corridor.firstPerson, carried: CARRIED },
};
const bytes = JSON.stringify({ recipes, decors, corridor: corridorData }) + '\n';
if (process.argv.includes('--check')) assert.equal(await readFile(file, 'utf8') === bytes, true, 'Catalogue natif TS périmé');
else await writeFile(file, bytes);

const arena = PRESETS.find(p => p.id === 'arene');
const festival = PRESETS.find(p => p.id === 'festival');
const grid = createGridSpec('M', festival.worldHeight, festival.aspect);
createShowSession(festival.show, showDomain(grid.worldSize), MAX_BRUSHES - festival.brushes.length, 1 / 60);
for (const [name, data] of [
  ['native-festival', recipes.find(p => p.id === 'festival').expected],
  ['festival-score', festival.show],
  ['native-arene', recipes.find(p => p.id === 'arene').expected],
  ['native-arene-scene', { ...sceneRecipe(arena), sceneLight: arena.sceneLight }],
  ['native-festival-scene', sceneRecipe(festival)],
]) {
  const path = new URL(`../../crates/flame-core/assets/${name}.json`, import.meta.url);
  const bytes = JSON.stringify(data, null, 2) + '\n';
  if (process.argv.includes('--check')) assert.equal(await readFile(path, 'utf8'), bytes);
  else await writeFile(path, bytes);
}
