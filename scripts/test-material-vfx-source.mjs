import assert from 'node:assert/strict';
import {createWoodVfxState,stepWoodVfx,snapshotWoodVfx,restoreWoodVfx,woodVfxPhase,
  materialVfxProfile,MATERIAL_VFX_SOURCE_METHOD,MAX_MATERIAL_VFX_PRIMITIVES,sanitizeWoodVfxSource,
  MATERIAL_VFX_SURFACE_DOSE_GAIN,WOOD_VFX_SURFACE_DOSE_GAIN} from '../src/interactions/woodVfxSource.ts';
import {createSurfaceMaterialAuthorState} from '../src/interactions/materialPresets.ts';
import {MAX_SURFACE_PRIMITIVES} from '../src/volume/SurfaceEmitterSampler.ts';
assert.equal(MAX_MATERIAL_VFX_PRIMITIVES,MAX_SURFACE_PRIMITIVES);
assert(MATERIAL_VFX_SURFACE_DOSE_GAIN>0&&MATERIAL_VFX_SURFACE_DOSE_GAIN<=WOOD_VFX_SURFACE_DOSE_GAIN,'Existing fixed-point dose ceiling is retained');
const ids=Array.from({length:12},(_,i)=>`surface-${i}`);
const tick=(state,source,steps,active=true)=>{for(let i=0;i<steps;i++)stepWoodVfx(state,source,active,1/120);};
const profiles=[];
for(const preset of['wood-v1','fabric-v1','simplified-plastic-v1']){
  const material=createSurfaceMaterialAuthorState(preset),source=materialVfxProfile(material,[1,1,1]);profiles.push(source);
  assert.equal(source.method,MATERIAL_VFX_SOURCE_METHOD);assert.deepEqual(sanitizeWoodVfxSource(source),source);
  const larger=materialVfxProfile(material,[2,2,2]);assert(larger.burnSeconds>source.burnSeconds,'Larger prepared object lasts longer');
  const state=createWoodVfxState(source,ids,material);assert(state);assert.equal(state.logs.length,1,'All supported selected surfaces share one finite object stock');
  const cold=snapshotWoodVfx(state);stepWoodVfx(state,source,true,0);assert.deepEqual(snapshotWoodVfx(state),cold);
  tick(state,source,Math.round(source.burnSeconds*60));assert(state.logs[0].stock>0&&state.logs[0].stock<material.initialFuelLoad);assert(state.gains.every(v=>v===state.gains[0]&&v>0));
  const mid=snapshotWoodVfx(state),restored=restoreWoodVfx(mid,source,ids,material);assert.deepEqual(snapshotWoodVfx(restored),mid);
  tick(state,source,12);tick(restored,source,12);assert.deepEqual(state,restored,'Same checkpoint and twelve simulated steps reproduce the stock and gains exactly');
  const retained=state.logs[0].stock;tick(state,source,120,false);assert.equal(state.logs[0].stock,retained,'Manual stop retains stock');
  tick(state,source,Math.ceil(source.burnSeconds*120));assert.equal(state.logs[0].stock,0);assert.equal(state.logs[0].char,1);assert(state.gains.every(v=>v===0));
  assert(['embers','spent'].includes(woodVfxPhase(state)));tick(state,source,120*30);assert.equal(woodVfxPhase(state),'spent');
  for(const mutate of[
    s=>s.logs[0].stock=-1,s=>s.logs[0].char=.99,s=>s.logs[0].heat=NaN,s=>s.logs.push({...s.logs[0]}),
    s=>s.sourceKey+='bad',s=>s.primitiveIds.pop(),s=>s.method='future',s=>s.started=false,
  ]){const invalid=structuredClone(mid);mutate(invalid);assert.equal(restoreWoodVfx(invalid,source,ids,material),null,'Corrupt material checkpoint refused');}
}
assert(profiles[1].burnSeconds<profiles[2].burnSeconds&&profiles[2].burnSeconds<profiles[0].burnSeconds,'Artistic material durations remain distinct');
for(const preset of['non-combustible-v1','custom-v1'])assert.equal(materialVfxProfile(createSurfaceMaterialAuthorState(preset),[1,1,1]),null);
const mat=createSurfaceMaterialAuthorState('wood-v1'),source=profiles[0],crowd=Array.from({length:MAX_MATERIAL_VFX_PRIMITIVES},(_,i)=>`p${i}`);
assert(createWoodVfxState(source,crowd,mat));assert.equal(createWoodVfxState(source,[...crowd,'overflow'],mat),null);
assert.equal(createWoodVfxState(source,['duplicate','duplicate'],mat),null);assert.equal(createWoodVfxState(source,ids,createSurfaceMaterialAuthorState('custom-v1')),null);
assert.equal(materialVfxProfile(mat,[NaN,1,1]),null);assert.throws(()=>sanitizeWoodVfxSource({...source,staggerSeconds:1}));
console.log('[material-vfx-source] PASS: three material/size durations, one stock across supported catalogs, stop/pause, finite char/embers, exact continuation and corruption refusals. CPU VFX only.');
