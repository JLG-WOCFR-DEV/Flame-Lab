import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { createWoodVfxState, stepWoodVfx, snapshotWoodVfx, restoreWoodVfx, woodVfxPhase,
  sanitizeWoodVfxSource } from '../src/interactions/woodVfxSource.ts';
import { createSurfaceMaterialAuthorState } from '../src/interactions/materialPresets.ts';
import { WOOD_VFX_SURFACE_DOSE_GAIN } from '../src/interactions/woodVfxSource.ts';
import { EMISSION_FIXED_POINT, MAX_EMISSION_SURFACE_AREA, MAX_EMISSION_MOVEMENT_FACTOR,
  SIMULATION_STEP } from '../src/volume/volumeEngineConstants.ts';

const vite=await createServer({root:new URL('..',import.meta.url).pathname,appType:'custom',
  logLevel:'silent',server:{middlewareMode:true,hmr:false}});
try {
  const {createSceneLibrarySnapshot,sceneLibraryEntry}=await vite.ssrLoadModule('/src/workbench/sceneLibrary.ts');
  const {DEFAULT_VOLUME_CONTROLS}=await vite.ssrLoadModule('/src/components/volumeControlConfig.ts');
  const recipe=createSceneLibrarySnapshot(sceneLibraryEntry('bois'),DEFAULT_VOLUME_CONTROLS,'safe',
    {id:'test-asset',files:[]},'test');
  const emitter=recipe.document.emitters[0];
  assert.ok(emitter.settings.woodVfxSource,'The guided wood must use a finite prescribed sequence, not the historical uniform source');
  const source=emitter.settings.woodVfxSource, ids=['log1','log2','log3','log4'];
  const material=createSurfaceMaterialAuthorState('wood-v1');
  const state=createWoodVfxState(source,ids,material);
  assert.equal(woodVfxPhase(state),'cold');
  const cold=snapshotWoodVfx(state);
  stepWoodVfx(state,source,true,0);
  assert.deepEqual(snapshotWoodVfx(state),cold,'Pause never heats or spends stock');
  stepWoodVfx(state,source,true,1/120);
  assert.ok(state.gains[0]>0 && state.gains[1]===0 && state.logs[0].char>0);
  const initial=state.logs.reduce((sum,log)=>sum+log.initialStock,0);
  let lastChar=state.logs.map(log=>log.char), lastStock=state.logs.map(log=>log.stock);
  for(let step=1;step<=120*40;step++) {
    stepWoodVfx(state,source,true,1/120);
    for(let i=0;i<4;i++) {
      const log=state.logs[i];
      assert.ok(log.stock>=0 && log.stock<=lastStock[i]);
      assert.ok(log.char>=lastChar[i] && log.char<=1);
      assert.ok(Number.isFinite(log.heat) && log.heat>=0 && log.heat<=1);
      assert.ok(Math.abs(log.stock+log.char*log.initialStock-log.initialStock)<1e-8);
    }
    lastChar=state.logs.map(log=>log.char); lastStock=state.logs.map(log=>log.stock);
  }
  assert.ok(state.logs.every(log=>log.stock<1e-8 && log.char>.999));
  assert.ok(state.gains.every(gain=>gain===0),'No gas emission survives exhausted prescribed stock');
  for (const area of [0, .01, 1, 4, 10, 256, 1000]) {
    for (const dose of [1, WOOD_VFX_SURFACE_DOSE_GAIN]) {
      const effective = Math.min(MAX_EMISSION_SURFACE_AREA * Math.min(dose, MAX_EMISSION_MOVEMENT_FACTOR), area * dose);
      const movement = Math.max(1, MAX_EMISSION_MOVEMENT_FACTOR / dose);
      assert.ok(effective * movement <= MAX_EMISSION_SURFACE_AREA * MAX_EMISSION_MOVEMENT_FACTOR);
    }
  }
  const worstCell = 8 * MAX_EMISSION_SURFACE_AREA * 20 * 2 * SIMULATION_STEP
    * MAX_EMISSION_MOVEMENT_FACTOR * EMISSION_FIXED_POINT + 8 * 131072 * .5;
  assert.ok(worstCell < 2 ** 32, 'Artistic dose retains the existing eight-emitter uint32 accumulator ceiling');
  assert.equal(initial,4*material.initialFuelLoad);
  const spent=snapshotWoodVfx(state);
  stepWoodVfx(state,source,true,1/120);
  assert.deepEqual(state.logs.map(log=>log.stock),spent.logs.map(log=>log.stock),'A source cannot refill on resume');
  const restored=restoreWoodVfx(spent,source,ids,material);
  assert.deepEqual(snapshotWoodVfx(restored),spent,'Explicit checkpoint roundtrip preserves depletion and char');
  spent.logs[0].stock=1;
  assert.notEqual(restored.logs[0].stock,1,'Snapshot owns detached records');
  assert.equal(restoreWoodVfx(spent,source,ids,material),null,'Corrupt stock/char checkpoint cannot replenish a source');
  assert.equal(createWoodVfxState(source,ids,createSurfaceMaterialAuthorState('non-combustible-v1')),null,'Inert material cannot become an active wood source');
  assert.equal(createWoodVfxState(source,[...ids,'fifth'],material),null,'CPU/GPU primitive budget is bounded');
  for(const patch of [{method:'future-v2'},{burnSeconds:NaN},{staggerSeconds:9},{coolingSeconds:0}])
    assert.throws(()=>sanitizeWoodVfxSource({...source,...patch}));
  const interrupted=createWoodVfxState(source,ids,material);
  for(let i=0;i<240;i++) stepWoodVfx(interrupted,source,true,1/120);
  const stocks=interrupted.logs.map(log=>log.stock), chars=interrupted.logs.map(log=>log.char);
  for(let i=0;i<120*10;i++) stepWoodVfx(interrupted,source,false,1/120);
  assert.deepEqual(interrupted.logs.map(log=>log.stock),stocks,'Stopping prescribed heat retains remaining stock');
  assert.deepEqual(interrupted.logs.map(log=>log.char),chars,'Cooling cannot undo carbonization');
  assert.ok(interrupted.logs.every(log=>log.heat<.1));
  assert.ok(interrupted.gains.every(gain=>gain===0));
  console.log('[wood-vfx-source] PASS: bounded prescribed per-log stock, staged ignition, monotone char, cooling, pause and checkpoint integrity; VFX quantities, native GPU proof separate.');
} finally {await vite.close();}
