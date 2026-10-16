import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import {createAmbientEmberState,spawnAmbientEmbers,stepAmbientEmbers,sanitizeEmbers,ambientCurlComponent,ambientEmberWorldDiameter} from '../src/interactions/ambientEmbers.ts';
import {createInteractionParticlePoolModel,spawnInteractionStrokeParticles,stepInteractionParticlePool,clearAmbientEmbers,restoreInteractionParticlePool} from '../src/interactions/interactionParticlePool.ts';
import {createInteractionStroke} from '../src/interactions/interactionStroke.ts';
import {sanitizeVolumeControls} from '../src/scene/sceneDocument.ts';
import {createLookSnapshot,parseLookSnapshot} from '../src/diagnostics/lookSnapshot.ts';
import {validateLookSnapshot} from '../src/diagnostics/lookImageComparison.ts';
const state=(id='wood',slot=0)=>{const rng=createAmbientEmberState(id,slot);Object.assign(rng.source,{activity:1,surfaceEmissionRate:2,strength:1,x:0,y:1,z:0,radiusX:.4,radiusZ:.3});return rng;};
const tick=(pool,rng)=>{stepAmbientEmbers(pool,1/120);spawnAmbientEmbers(pool,rng.source,1/120,rng);};
const source=await readFile(new URL('../src/components/volumeControlConfig.ts',import.meta.url),'utf8');
const code=stripTypeScriptTypes(source.replace("'../volume/domain'",JSON.stringify(new URL('../src/volume/domain.ts',import.meta.url).href)));
const {DEFAULT_VOLUME_CONTROLS}=await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
for(const value of [undefined,null,true,'1',NaN,Infinity,-Infinity]){
  assert.equal(sanitizeEmbers(value),0);assert.equal(sanitizeVolumeControls({embers:value},{...DEFAULT_VOLUME_CONTROLS,embers:.6}).embers,0);
}
assert.equal(sanitizeEmbers(-2),0);assert.equal(sanitizeEmbers(3),1);
const old=createLookSnapshot({controls:DEFAULT_VOLUME_CONTROLS,label:'old'});delete old.fingerprint.values.embers;
assert.equal(parseLookSnapshot(old).fingerprint.values.embers,0);assert.equal(validateLookSnapshot(old).fingerprint.values.embers,0);
const bad=structuredClone(old);bad.fingerprint.values.embers=true;assert.equal(validateLookSnapshot(bad).ok,false);
const a=createInteractionParticlePoolModel(),b=createInteractionParticlePoolModel(),ra=state(),rb=state();
for(let i=0;i<600;i++)tick(a,ra);
for(let frame=0;frame<300;frame++)for(let sub=0;sub<2;sub++)tick(b,rb);
assert.deepEqual(a,b);assert.deepEqual(ra,rb,'render frame grouping must not change fixed-time RNG');
assert(a.count>0&&a.count<=153);assert.equal(a.ambientCount,a.count);
for(let i=0;i<a.count;i++){
  assert(a.lifetimes[i]>=.8&&a.lifetimes[i]<=2.5);assert(a.sizesPx[i]>=2&&a.sizesPx[i]<=6);
  assert(a.positions[i*3+1]>=1,'ambient particles rise above their source');
}
const frozen=structuredClone(a);stepAmbientEmbers(a,0);stepInteractionParticlePool(a,.05,-100);assert.deepEqual(a,frozen,'legacy wall-time update must not advance ambient particles');
const saved=structuredClone(a),savedRng=structuredClone(ra),positionsAlias=a.positions,colorsAlias=a.colors;
for(let i=0;i<12;i++)tick(a,ra);const future=structuredClone(a),futureRng=structuredClone(ra);
restoreInteractionParticlePool(a,saved);Object.assign(ra,structuredClone(savedRng));for(let i=0;i<12;i++)tick(a,ra);
assert.deepEqual(a,future);assert.deepEqual(ra,futureRng);assert.equal(a.positions,positionsAlias);assert.equal(a.colors,colorsAlias);
assert.throws(()=>restoreInteractionParticlePool(createInteractionParticlePoolModel(32),saved),/incompatible/);
const ratePool=createInteractionParticlePoolModel(),rate=state();rate.source.surfaceEmissionRate=1e6;
for(let i=0;i<120;i++)tick(ratePool,rate);assert(ratePool.spawnedCount>=39&&ratePool.spawnedCount<=40,'40 births/s maximum, including floating-point event quantization');
const crowded=createInteractionParticlePoolModel(),sources=Array.from({length:8},(_,i)=>state('emitter-'+i,i));
for(let i=0;i<1200;i++){
  stepAmbientEmbers(crowded,1/120);for(const rng of sources)spawnAmbientEmbers(crowded,rng.source,1/120,rng);
  assert(crowded.count<=512&&crowded.ambientCount<=153);
}
const gesture=createInteractionStroke({id:'water-priority',kind:'water',startedAtSimulationTime:1,targetEmitterId:'wood',radius:.5,amountPerSecond:4,point:[0,1,0]});assert(gesture);
for(let i=0;i<50;i++)spawnInteractionStrokeParticles(crowded,gesture);
assert.equal(crowded.count,512);assert.equal(crowded.ambientCount,0);assert(crowded.ambient.slice(0,512).every(v=>v===0));
const priority=structuredClone(crowded);clearAmbientEmbers(crowded);assert.deepEqual(crowded,priority,'ambient cleanup preserves gestures');
const dry=createInteractionParticlePoolModel(),off=state();off.source.activity=0;for(let i=0;i<240;i++)tick(dry,off);assert.equal(dry.count,0);
const fullRng=state(),emptyRng=state();for(let i=0;i<120;i++){spawnAmbientEmbers(crowded,fullRng.source,1/120,fullRng);spawnAmbientEmbers(dry,emptyRng.source,1/120,emptyRng);}
assert.deepEqual(fullRng,emptyRng,'full pool does not freeze the random sequence');
for(const array of [a.positions,a.velocities,a.colors,crowded.positions,crowded.colors])assert(array.every(Number.isFinite));
for(const q of [0,.2,1,10]){assert(Math.abs(ambientCurlComponent(q,q,.3))<=2);}
for(const depth of [1,5,20])for(const height of [360,900,1800])for(const pixels of [2,4,6]){
  const diameter=ambientEmberWorldDiameter(pixels,depth,height,50);
  const projected=diameter*height/(2*depth*Math.tan(25*Math.PI/180));assert(Math.abs(projected-pixels)<1e-12);
}
assert.equal(ambientEmberWorldDiameter(4,5,1000,50,10),.04);
console.log(JSON.stringify({method:'ambient-ember-cpu-v1',result:'PASS',fixedSteps:600,maxAmbient:153,rateBirths:ratePool.spawnedCount,bytes:Object.values(createInteractionParticlePoolModel()).filter(v=>ArrayBuffer.isView(v)).reduce((n,v)=>n+v.byteLength,0),claim:'CPU quotas, priority, deterministic continuation, screen-size model and migrations only; native look, bake and cost separate'}));
