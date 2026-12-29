import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three/webgpu';
import { FlameCore } from '../src/core/FlameCore.ts';
import { createGridSpec } from '../src/core/sim/gridSpec.ts';
import { getPreset } from '../src/core/presets.ts';
import { MAX_BRUSHES, estimateBrushPower } from '../src/core/sim/emitters.ts';
import { createToolSession } from '../src/core/tools.ts';
import { createQualityState, resetQualityTiming, updateQuality } from '../src/core/quality.ts';
import { DEFAULT_COMBUSTION, TSL_ONLY_COMBUSTION_KEYS, frozenCombustionParams } from '../src/core/sim/combustion.ts';
import { DEFAULT_FLOW, TSL_ONLY_FLOW_KEYS, frozenFlowParams } from '../src/core/sim/FlameSolver.ts';
import { DEFAULT_RENDER, TSL_ONLY_RENDER_KEYS, frozenRenderParams } from '../src/core/render/flameShading.ts';
import { createSceneDocument } from '../src/core/persistence/sceneDocument.ts';
import { snapshotProps } from '../src/core/wasm/props.ts';
import { BUCHE } from '../src/core/props/buche.ts';
import { EngineRecipeError, TSL_ONLY_PRESETS, assertWasmRecipe, requestedDetailFlow, requestedDetailNoise, requestedFireLight, requestedHeatHaze, requestedSmokeLook, requestedFlameSheets, selectEngine } from '../src/core/engine/select.ts';
import { ApproxFlameEngine, approxFlameRgb, nextApproxRandom } from '../src/core/approx/ApproxFlameEngine.ts';
import { RENDER_PROFILES, RENDER_PROFILE_IDS, lowerRenderProfile, resolveProfileRenderPatch } from '../src/core/renderProfiles.ts';
import { PRESETS } from '../src/core/presets.ts';

// C125: `?fireLight=` picks the light of the fire on the scene; anything else leaves the profile decide.
assert.equal(requestedFireLight(''), null); assert.equal(requestedFireLight('?preset=bois'), null);
assert.equal(requestedFireLight('?fireLight=point'), 'point'); assert.equal(requestedFireLight('?scene=piece&fireLight=field&tier=M'), 'field');
for (const other of ['?fireLight=', '?fireLight=Point', '?fireLight=soleil', '?firelight=point', '?fireLight=point%20']) assert.equal(requestedFireLight(other), null, other);
// C126: `?heatHaze=off|on` forces the heat haze off or on; anything else leaves the profile and the recipe decide.
assert.equal(requestedHeatHaze(''), null); assert.equal(requestedHeatHaze('?preset=bois&fireLight=point'), null);
assert.equal(requestedHeatHaze('?heatHaze=off'), 'off'); assert.equal(requestedHeatHaze('?scene=piece&heatHaze=on&tier=M'), 'on');
for (const other of ['?heatHaze=', '?heatHaze=On', '?heatHaze=1', '?heathaze=on', '?heatHaze=on%20', '?heatHaze=true']) assert.equal(requestedHeatHaze(other), null, other);
// C178: `?fumee=off|on` sculpts the smoke; anything else keeps the image of before.
assert.equal(requestedSmokeLook(''), null); assert.equal(requestedSmokeLook('?preset=bois&fumee=on'), 'on'); assert.equal(requestedSmokeLook('?fumee=off'), 'off');
for (const other of ['?fumee=', '?fumee=On', '?fumee=1', '?Fumee=on']) assert.equal(requestedSmokeLook(other), null, other);
// C178: without the query the recipe decides; only these two sculpt their smoke.
assert.equal(requestedFlameSheets(''), null); assert.equal(requestedFlameSheets('?preset=bois&nappes=on'), 'on'); assert.equal(requestedFlameSheets('?nappes=off'), 'off'); assert.equal(requestedFlameSheets('?nappes=1'), null);
assert.deepEqual(PRESETS.filter((preset) => preset.flameSheets).map((preset) => preset.id), ['bois', 'torche', 'brasier', 'cabane', 'tornade'], 'C188, C203, C212 : nappes par défaut sur Bois, Torche, Brasier, Cabane et Tornade seulement');
assert.deepEqual(PRESETS.filter((preset) => preset.smokeLook).map((preset) => preset.id), ['fumee', 'explosion']);
// C167: `?detailFlow=off|on` carries the detail noise along the local flow; anything else keeps the march of before.
assert.equal(requestedDetailFlow(''), null); assert.equal(requestedDetailFlow('?detailNoise=volume'), null);
assert.equal(requestedDetailFlow('?detailFlow=on'), 'on'); assert.equal(requestedDetailFlow('?preset=bois&detailFlow=off&tier=M'), 'off');
for (const other of ['?detailFlow=', '?detailFlow=On', '?detailFlow=1', '?detailflow=on', '?detailFlow=true']) assert.equal(requestedDetailFlow(other), null, other);
// C127: `?detailNoise=volume|lattice` forces where the raymarch reads its detail noise; anything else leaves the profile's choice.
assert.equal(requestedDetailNoise(''), null); assert.equal(requestedDetailNoise('?preset=bois&heatHaze=on'), null);
assert.equal(requestedDetailNoise('?detailNoise=volume'), 'volume'); assert.equal(requestedDetailNoise('?scene=piece&detailNoise=lattice&tier=M'), 'lattice');
for (const other of ['?detailNoise=', '?detailNoise=Volume', '?detailNoise=1', '?detailnoise=volume', '?detailNoise=lattice%20', '?detailNoise=texture']) assert.equal(requestedDetailNoise(other), null, other);
assert.equal(selectEngine(''), 'tsl'); assert.equal(selectEngine('?engine=wasm'), 'wasm');
assert.equal(selectEngine('?engine=approx'), 'approx');
assert.equal(selectEngine('', true, () => 'approx'), 'approx');
assert.equal(selectEngine('', false, () => 'approx'), 'tsl');
assert.equal(selectEngine('?engine=unknown', true, ()=>'wasm'), 'tsl');
assert.equal(selectEngine('', false, ()=>'wasm'), 'tsl'); assert.equal(selectEngine('', true, ()=>'wasm'), 'wasm');
assert.equal(selectEngine('', true, ()=>{throw Error('private storage');}), 'tsl');
// C52: combustible-solid recipes are TSL-only; wasm falls back to TSL with a message.
// C68: the spell arena is TSL-only too (spells are absent from the wasm engine).
// The spectacle recipes (tornade, chalumeau, explosion) came after the wasm freeze: TSL only.
assert.deepEqual([...TSL_ONLY_PRESETS], PRESETS.filter(p=>p.solidFuel||p.show||p.firstPerson||['arene','tornade','chalumeau','explosion','jet'].includes(p.id)).map(p=>p.id));
{ const info=console.info; const messages=[]; console.info=m=>messages.push(m);
  try { assert.equal(selectEngine('?engine=wasm', false, undefined, 'cabane'), 'tsl'); assert.equal(selectEngine('', true, ()=>'wasm', 'cabane'), 'tsl'); }
  finally { console.info=info; }
  assert.equal(messages.length, 2); assert.match(messages[0], /cabane/); }
assert.equal(selectEngine('?engine=wasm', false, undefined, 'bois'), 'wasm');
assert.throws(()=>assertWasmRecipe('cabane'), EngineRecipeError); assert.doesNotThrow(()=>assertWasmRecipe('bois'));
const globals = new Map(['window','document','navigator','ResizeObserver','requestAnimationFrame','cancelAnimationFrame'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
let raf=0, cancelled=0, disconnected=0;
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{gpu:{}}});
globalThis.window={devicePixelRatio:1,matchMedia:()=>({matches:false})};globalThis.document={hidden:false};
globalThis.ResizeObserver=class { observe() {} disconnect() { disconnected++; } };
globalThis.requestAnimationFrame=()=>++raf;globalThis.cancelAnimationFrame=()=>cancelled++;
const canvas={clientWidth:640,clientHeight:480,width:640,height:480};
class Controls {
  target=new THREE.Vector3();
  constructor(camera) { this.camera=camera; }
  update() { this.camera.lookAt(this.target);this.camera.updateMatrixWorld(); }
  dispose() {}
}
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return{promise,resolve};};
class Native {
  loss = deferred();
  device_lost() { return this.loss.promise; }
  steps=0; disposed=0; freed=0; renders=0; brushes=[]; fences=[];
  constructor(preset='bois') { this.reconfigure(preset); }
  reconfigure(preset) { const p=getPreset(preset);this.state={combustion:{...DEFAULT_COMBUSTION,...p.combustion},flow:{...DEFAULT_FLOW,...p.flow},render:{...DEFAULT_RENDER,...p.render}};this.steps=0; }
  settings() { return JSON.stringify(this.state); }
  simulation_time() { return this.steps/60; } dispatches() { return 49; }
  step() { this.steps++; } reset() { this.steps=0; }
  set_pressure_cycles() {} set_render_params(patch) { Object.assign(this.state.render,JSON.parse(patch)); }
  set_simulation_params(patch) { for(const [k,v] of Object.entries(JSON.parse(patch)))Object.assign(this.state[k],v); }
  set_tool_brushes(json) {this.brushes=JSON.parse(json);} set_obstacle_mask(mask) {this.mask=mask.slice();}
  set_props(json) {this.props=JSON.parse(json);} set_view(values) {this.view=values.slice();} resize() {}
  render() {this.renders++;} finish() {return this.fences.shift() ?? Promise.resolve();}
  dispose() {this.disposed++;} free() {this.freed++;}
}
let creations=0, nextNative;
const loadWasm=async()=>({create_engine:async()=>{creations++;return nextNative;}});
const source=stripTypeScriptTypes(await readFile(new URL('../src/core/wasm/WasmFlameEngine.ts',import.meta.url),'utf8'))
  .replace(/^import .*;\n/gm,'').replaceAll('export ','');
const names={THREE,OrbitControls:Controls,createGridSpec,getPreset,MAX_BRUSHES,estimateBrushPower,createToolSession,createQualityState,resetQualityTiming,updateQuality,loadWasm,snapshotProps,BUCHE,assertWasmRecipe,frozenRenderParams,frozenCombustionParams,frozenFlowParams};
const WasmFlameEngine=new Function(...Object.keys(names),source+'\nreturn WasmFlameEngine;')(...Object.values(names));
try {
  const abort=new AbortController();abort.abort();
  await assert.rejects(WasmFlameEngine.create({canvas,signal:abort.signal}));assert.equal(creations,0);
  await assert.rejects(WasmFlameEngine.create({canvas,preset:'cabane'}), EngineRecipeError);assert.equal(creations,0,'refused before any wasm device');
  nextNative=new Native();const wasm=await WasmFlameEngine.create({canvas});
  assert.equal(nextNative.steps,1,'warmup scratch is discarded before exactly one seed');
  const warm=wasm.warmup();assert.equal(wasm.warmup(),warm);await warm;assert.equal(nextNative.steps,1);
  // C55: the Bois logs reach Rust as the authored model, ember mask in colour alpha (emission weight).
  const logs=nextNative.props.filter(p=>p.positions.length===BUCHE.positions.length/3);
  assert.equal(logs.length,3);
  assert.ok(logs.every(p=>p.colors.length===p.positions.length&&p.colors.some(c=>c[3]>0&&c[3]<1)&&p.colors.every(c=>c[3]>=0&&c[3]<=1)));
  assert.ok(nextNative.props.filter(p=>!logs.includes(p)).every(p=>p.colors.every(c=>c[3]===1)));
  // Shared public contract, exercised on the two real prototypes with CPU-only dependencies.
  const tsl=Object.assign(Object.create(FlameCore.prototype),{
    camera:new THREE.PerspectiveCamera(),controls:new Controls(new THREE.PerspectiveCamera()),
    solver:{grid:createGridSpec('M',getPreset('bois').worldHeight),simulationTime:1,
      bounds:{min:new THREE.Vector3(-1,0,-1),size:new THREE.Vector3(2,2,2)}},
    running:false,paused:false,disposed:false,qualityState:createQualityState('M'),accumulator:0,
    preset:getPreset('bois'),toolBrushes:[],fireLight:new THREE.PointLight(),listeners:new Set(),
  });
  tsl.controls.camera=tsl.camera;
  for(const core of [tsl,wasm]) {
    core.setPaused(true);assert.equal(core.isPaused,true);core.setPaused(false);assert.equal(core.isPaused,false);
    const input={tool:'lance',active:true,point:[0,0.3,0],cameraForward:[0,0,-1]};
    core.setToolInput(input);input.point[1]=9;assert.equal(core.toolInput.point[1],0.3,'borrowed aims are detached');
    core.setToolInput(null);assert.equal(core.toolInput,null);
    core.setCameraPose({position:[1,0.8,2],target:[0,0.4,0],fov:43});
    assert.equal(core.getCameraPose().fov,43);assert.ok(core.pickWorld(0,0).every(Number.isFinite));
    const listener=()=>{};const off=core.onMetrics(listener);assert.equal(core.listeners.has(listener),true);off();off();assert.equal(core.listeners.has(listener),false);
  }
  // The CPU light calculation must stay identical, including zero-power persistence.
  for(const id of ['bois','bougie','torche','brasier','lance','fumee']) {
    tsl.preset=wasm.preset=getPreset(id);
    tsl.solver.simulationTime=nextNative.steps/60;
    tsl.updateFireLight();wasm.updateFireLight();
    assert.deepEqual(tsl.fireLight.position.toArray(),wasm.fireLight.position.toArray());
    assert.equal(tsl.fireLight.intensity,wasm.fireLight.intensity);
  }
  // C75/C76: every scene document carries the TSL-only render keys; the frozen Rust contract never sees them.
  const sent=[];const forward=nextNative.set_render_params.bind(nextNative);
  nextNative.set_render_params=(json)=>{sent.push(JSON.parse(json));forward(json);};
  wasm.applyOverrides(createSceneDocument('bois'));wasm.applyOverrides({render:{exposure:2,sharpen:1}});
  assert.equal(sent.length,2);assert.ok(sent.every(patch=>TSL_ONLY_RENDER_KEYS.every(key=>!(key in patch))));
  assert.deepEqual(sent[1],{exposure:2});
  delete nextNative.set_render_params;
  // C81: every scene document carries the TSL-only oxygen keys; the frozen Rust contract never sees them.
  const simulation=[];const forwardSimulation=nextNative.set_simulation_params?.bind(nextNative);
  nextNative.set_simulation_params=(json)=>{simulation.push(JSON.parse(json));forwardSimulation?.(json);};
  wasm.applyOverrides({combustion:{...createSceneDocument('bois').combustion,oxygenDemand:2,sootFormation:3}});wasm.applyOverrides({combustion:{burnRate:12,oxygenDemand:1}});
  assert.equal(simulation.length,2);assert.ok(simulation.every(patch=>TSL_ONLY_COMBUSTION_KEYS.every(key=>!(key in patch.combustion))));
  assert.deepEqual(simulation[1],{combustion:{burnRate:12}});
  assert.ok(wasm.combustion.oxygenDemand!==1&&wasm.combustion.oxygenDemand!==2,'the facade never records a key the engine refused');
  // C221: TSL-only flow keys never reach the frozen Rust contract either.
  wasm.applyOverrides({flow:{buoyancy:7,plumeEddy:1.5,plumePulse:0.8}});
  assert.equal(simulation.length,3);assert.ok(TSL_ONLY_FLOW_KEYS.every(key=>!(key in simulation[2].flow)));
  assert.deepEqual(simulation[2],{flow:{buoyancy:7}});
  assert.ok(wasm.flow.plumeEddy!==1.5&&wasm.flow.plumePulse!==0.8,'the facade never records a key the engine refused');
  delete nextNative.set_simulation_params;
  wasm.setPaused(true);wasm.resetSimulation();assert.equal(nextNative.steps,0);
  wasm.start();wasm.stop();assert.equal(wasm.isPaused,true);assert.ok(raf>0&&cancelled>0);
  assert.throws(()=>wasm.setPreset('cabane'), EngineRecipeError);assert.notEqual(wasm.presetId,'cabane');
  wasm.setPreset('bougie');await wasm.warmup();assert.equal(wasm.isPaused,true);
  assert.throws(()=>wasm.setObstacleMask(new Uint8Array(1)),/Masque/);
  wasm.dispose();wasm.dispose();assert.equal(nextNative.disposed,1);assert.equal(nextNative.freed,1);
  await assert.rejects(wasm.warmup(),/détruit/);
  // Abort while a GPU fence is pending: release once, only after the await drains.
  nextNative=new Native();const fence=deferred();nextNative.fences=[fence.promise];
  const controller=new AbortController();const pending=WasmFlameEngine.create({canvas,signal:controller.signal});
  await new Promise(r=>setImmediate(r));controller.abort();assert.equal(nextNative.disposed,0);
  fence.resolve();await assert.rejects(pending);assert.equal(nextNative.disposed,1);assert.equal(nextNative.freed,1);
  assert.ok(disconnected>=2);
  // Device loss must notify even with the animation loop stopped; once only.
  nextNative=new Native();const failures=[];
  const lostCore=await WasmFlameEngine.create({canvas,onDeviceLost:message=>{
    failures.push(message);
    // Same ordering as the real scene session and host after a device loss.
    lostCore.setExtraProps([]);lostCore.setObstacleMask(null);lostCore.dispose();
  }});
  lostCore.stop();nextNative.loss.resolve('injected device loss');await Promise.resolve();
  lostCore.reportFailure('duplicate');assert.deepEqual(failures,['injected device loss']);
  lostCore.dispose();lostCore.reportFailure('after dispose');assert.equal(failures.length,1);
  // Geometry snapshot: parents, interleaved-capable accessors, material groups, visibility and no ownership transfer.
  const parent=new THREE.Group(),mesh=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshStandardMaterial({color:0x804020}));
  parent.position.set(1,2,3);parent.add(mesh);const snapshot=snapshotProps([parent]);
  assert.equal(snapshot.length,1);assert.deepEqual(snapshot[0].world[3],[1,2,3,1]);assert.equal(mesh.parent,parent);
  assert.deepEqual(snapshot[0].material.color,mesh.material.color.toArray());
  mesh.material.side=THREE.BackSide;
  const back=snapshotProps([parent])[0];
  assert.deepEqual(back.normals,snapshot[0].normals.map(normal=>normal.map(value=>-value)));
  assert.deepEqual(back.indices.slice(0,3),[snapshot[0].indices[0],snapshot[0].indices[2],snapshot[0].indices[1]]);
  mesh.visible=false;assert.deepEqual(snapshotProps([parent]),[]);mesh.visible=true;
  mesh.geometry.attributes.position.setX(0,NaN);assert.throws(()=>snapshotProps([parent]),/non finie/);
  mesh.geometry.dispose();mesh.material.dispose();
  // Render profiles & zero-WebGPU ApproxFlameEngine contract.
  assert.deepEqual(RENDER_PROFILE_IDS, ['approx', 'fluid', 'balanced', 'detailed', 'ultra']);
  assert.equal(lowerRenderProfile('ultra'), 'detailed');
  assert.equal(lowerRenderProfile('approx'), null);
  const balancedPatch = resolveProfileRenderPatch('balanced', DEFAULT_RENDER);
  assert.equal(balancedPatch.detailOctaves, 1); assert.equal(balancedPatch.multiScatter, 0); assert.equal(balancedPatch.lightUpdateStride, 1);
  const fluidPatch = resolveProfileRenderPatch('fluid', DEFAULT_RENDER);
  assert.equal(fluidPatch.detailOctaves, 0); assert.equal(fluidPatch.lightUpdateStride, 2); assert.equal(fluidPatch.renderScale, 0.45);
  const ultraPatch = resolveProfileRenderPatch('ultra', DEFAULT_RENDER);
  assert.equal(ultraPatch.detailOctaves, 2); assert.ok(ultraPatch.multiScatter > 0.5); assert.equal(ultraPatch.renderScale, 1); assert.equal(ultraPatch.raySteps, 128);
  for (const profile of RENDER_PROFILE_IDS) {
    const reference = resolveProfileRenderPatch(profile, DEFAULT_RENDER, 'bois');
    const brasier = resolveProfileRenderPatch(profile, DEFAULT_RENDER, 'brasier');
    const raySteps = profile === 'detailed' || profile === 'ultra' ? 96 : reference.raySteps;
    assert.deepEqual(brasier, { ...reference, raySteps });
  }
  // C127: Détaillé and Ultra read the detail noise in its lattices and keep two octaves, governed (the
  // second is dropped under overload, quality.ts). C168: Équilibré reads its one octave in the lattices too;
  // Basique and Fluide read no octave.
  assert.deepEqual(RENDER_PROFILE_IDS.map((id) => [RENDER_PROFILES[id].detailOctaves, RENDER_PROFILES[id].detailLattice]), [[0, 0], [0, 0], [1, 1], [2, 1], [2, 1]]);
  assert.equal(resolveProfileRenderPatch('detailed', DEFAULT_RENDER).detailOctaves, 2);
  // The source of the noise is a setting of the profile, not a render parameter: no patch carries it, no scene saves it.
  for (const id of RENDER_PROFILE_IDS) assert.ok(!Object.keys(resolveProfileRenderPatch(id, DEFAULT_RENDER)).some((key) => /lattice/i.test(key)), id);
  assert.ok(!Object.keys(DEFAULT_RENDER).some((key) => /lattice/i.test(key)));
  // Deterministic PRNG and blackbody sRGB mapping.
  assert.deepEqual(nextApproxRandom(42), nextApproxRandom(42));
  const rgb = approxFlameRgb(1.5, DEFAULT_RENDER);
  assert.ok(rgb.every((c) => Number.isInteger(c) && c >= 0 && c <= 255) && rgb[0] >= rgb[1]);
  // ApproxFlameEngine runs without navigator.gpu and satisfies the FlameEngine contract across orbit & first-person recipes.
  const prevNav = navigator;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
  try {
    const docStub = { addEventListener() {}, removeEventListener() {} };
    const approxCanvas = {
      clientWidth: 640, clientHeight: 480, width: 640, height: 480,
      getContext: () => null, addEventListener() {}, removeEventListener() {},
      setPointerCapture() {}, releasePointerCapture() {}, getRootNode: () => docStub,
      ownerDocument: docStub, style: {},
    };
    const approx = await ApproxFlameEngine.create({ canvas: approxCanvas, preset: 'bois', tier: 'S' });
    assert.equal(approx.engineId, 'approx');
    assert.equal(approx.presetId, 'bois');
    assert.equal(approx.gridTier, 'S');
    assert.ok(approx.pickWorld(0, 0).every(Number.isFinite));
    approx.setToolInput({ tool: 'eau', active: true, point: [0, 0.3, 0], cameraForward: [0, 0, -1] });
    approx.setPaused(true); assert.equal(approx.isPaused, true);
    approx.setPaused(false); assert.equal(approx.isPaused, false);
    approx.setPreset('couloir'); assert.ok(approx.firstPerson !== null);
    approx.setPreset('arene'); assert.equal(approx.firstPerson, null);
    const spellRes = approx.castSpell('cercle', { origin: [0, 1.5, 3], point: [0, 0.4, 0] });
    assert.equal(typeof spellRes.ok, 'boolean');
    approx.resetSimulation();
    approx.renderFrame();
    approx.dispose(); approx.dispose();

    // C186a: outil-souffle genuinely deflects puff velocities in ApproxFlameEngine (strength > 0, speed === 0)
    // and opt-in profiling returns finite coherent counters.
    const runSouffle = (active) => {
      const engCanvas = {
        clientWidth: 320, clientHeight: 240, width: 320, height: 240,
        getContext: () => null, addEventListener() {}, removeEventListener() {},
        setPointerCapture() {}, releasePointerCapture() {}, getRootNode: () => docStub,
        ownerDocument: docStub, style: {},
      };
      return ApproxFlameEngine.create({ canvas: engCanvas, preset: 'bois', tier: 'S' }).then((eng) => {
        eng.setProfiling(true);
        for (let i = 0; i < 15; i += 1) eng.stepSimulation();
        if (active) eng.setToolInput({ tool: 'souffle', active: true, point: [0, 0.25, 0], cameraForward: [1, 0, 0] });
        for (let i = 0; i < 20; i += 1) eng.stepSimulation();
        let sumVx = 0, activeCount = 0;
        for (let i = 0; i < eng.puffActive.length; i += 1) {
          if (!eng.puffActive[i]) continue;
          activeCount += 1; sumVx += eng.puffVx[i];
        }
        const prof = eng.readProfile();
        eng.setProfiling(false);
        const off = eng.readProfile();
        eng.dispose();
        return { sumVx, activeCount, prof, off };
      });
    };
    const rest = await runSouffle(false);
    const blown = await runSouffle(true);
    assert.ok(rest.activeCount > 0 && blown.activeCount > 0);
    assert.ok(blown.sumVx > rest.sumVx + 50, `outil-souffle doit dévier vx : repos=${rest.sumVx.toFixed(2)}, souffle=${blown.sumVx.toFixed(2)}`);
    assert.equal(blown.prof.enabled, true);
    assert.ok(Number.isFinite(blown.prof.updateMs) && blown.prof.updateMs >= 0);
    assert.ok(Number.isFinite(blown.prof.unaccountedMs) && blown.prof.unaccountedMs >= 0);
    assert.equal(blown.off.enabled, false);
    assert.equal(blown.off.frames, 0);
  } finally {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNav });
  }
  console.log('core-engine: PASS — selection, shared public CPU contract, light equivalence, render profiles, ApproxFlameEngine, seed/pause/reset, cancellation and ownership. No GPU qualification.');
} finally {
  for(const [key,descriptor] of globals) {if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}
}
