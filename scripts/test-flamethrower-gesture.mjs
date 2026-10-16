import assert from'node:assert/strict';import{readFile}from'node:fs/promises';import{createHash}from'node:crypto';import{PerspectiveCamera}from'three/webgpu';
import{beginFlamethrowerGesture,releaseFlamethrowerGesture,flamethrowerStrength,FLAMETHROWER_ENVELOPE_METHOD}from'../src/interactions/flamethrowerGesture.ts';
import{createInteractionStroke,flamethrowerFillLight,flamethrowerImpactPoint,sanitizeVolumeInteractionSettings}from'../src/interactions/interactionStroke.ts';
import{packInteractionCapsules}from'../src/interactions/interactionCapsuleBuffer.ts';
import{createInteractionParticlePoolModel,spawnInteractionStrokeParticles,stepInteractionParticlePool,INTERACTION_PARTICLE_KIND_CODE}from'../src/interactions/interactionParticlePool.ts';
import{renderWithFlamethrowerShake}from'../src/volume/flamethrowerCameraShake.ts';
const close=(a,b)=>assert(Math.abs(a-b)<1e-9,`${a} != ${b}`);
const gesture=beginFlamethrowerGesture('live',2);close(flamethrowerStrength(gesture,2),0);close(flamethrowerStrength(gesture,2.075),.5);close(flamethrowerStrength(gesture,2.15),1);
const release=releaseFlamethrowerGesture(gesture,2.15);close(flamethrowerStrength(release,2.15),1);close(flamethrowerStrength(release,2.3),.5);close(flamethrowerStrength(release,2.45),0);
assert.equal(releaseFlamethrowerGesture(release,9),release,'release does not extend its tail');
const short=releaseFlamethrowerGesture(gesture,2.075);close(flamethrowerStrength(short,2.075),.5);close(flamethrowerStrength(short,2.225),.25);
const retrigger=beginFlamethrowerGesture('next',2.3,release);close(flamethrowerStrength(retrigger,2.3),.5);close(flamethrowerStrength(retrigger,2.45),1);
for(const t of [0,2.01,2.04,2.1,2.3,8])assert.equal(flamethrowerStrength(gesture,t),flamethrowerStrength(structuredClone(gesture),t));
for(const v of [undefined,null,1,'true',{}])assert.equal(sanitizeVolumeInteractionSettings({cameraShake:v}).cameraShake,false);
assert.equal(sanitizeVolumeInteractionSettings({cameraShake:true}).cameraShake,true);
const legacy=JSON.parse(await readFile(new URL('./fixtures/flamethrower-legacy-packets.json',import.meta.url),'utf8'));
for(const r of legacy.cases){const packed=packInteractionCapsules(r.strokes),bytes=new Uint8Array(packed.data.byteLength),view=new DataView(bytes.buffer);packed.data.forEach((n,i)=>view.setFloat32(i*4,n,true));assert.equal(createHash('sha256').update(bytes).digest('hex'),r.sha256);assert.equal(packed.count,r.count);assert.equal(packed.validPointCount,r.validPointCount);assert.equal(packed.deferredPointCount,r.deferredPointCount);}
const input={id:'live',kind:'flamethrower',startedAtSimulationTime:2,point:[0,2,0],direction:[0,-.2,1],streamLength:5,radius:.45,amountPerSecond:1,seed:42,sustain:true};
const old=createInteractionStroke(input),stroke=createInteractionStroke({...input,flamethrowerEnvelope:FLAMETHROWER_ENVELOPE_METHOD,cameraShake:true});assert.equal(old.flamethrowerEnvelope,undefined);assert.equal(old.cameraShake,undefined);
for(const gain of [0,.25,.5,1]){const p=packInteractionCapsules([stroke],8,{strokeId:stroke.id,strength:gain}),full=packInteractionCapsules([stroke]);close(p.data[4],gain);for(const i of[8,9,10])assert(Math.abs(p.data[i]-full.data[i]*gain)<1e-6);assert.equal(p.data[3],full.data[3]);assert.equal(p.data[11],5);}
assert.deepEqual(packInteractionCapsules([old],8,{strokeId:old.id,strength:0}).data,packInteractionCapsules([old]).data,'the optional envelope never changes old packets');
const hit=flamethrowerImpactPoint(stroke),light=flamethrowerFillLight(stroke,3,1),again=flamethrowerFillLight(stroke,3,1);assert.deepEqual(light,again);assert(Math.hypot(light.x-hit.x,light.y-hit.y,light.z-hit.z)<=.25);assert.notEqual(light.intensity,flamethrowerFillLight(stroke,3.1,1).intensity);assert.equal(flamethrowerFillLight(stroke,3,0).intensity,0);
assert.deepEqual(flamethrowerFillLight(old,3,0),flamethrowerFillLight(old,99,1),'legacy light ignores new timing arguments');
assert.deepEqual(flamethrowerImpactPoint({...stroke,direction:undefined}),{x:0,y:2,z:5},'an omitted direction follows the capsule +Z fallback');
const pool=createInteractionParticlePoolModel(),repeat=createInteractionParticlePoolModel();spawnInteractionStrokeParticles(pool,stroke);spawnInteractionStrokeParticles(repeat,stroke);assert.deepEqual(pool.positions,repeat.positions);
for(let i=0;i<pool.count;i++){assert.equal(pool.kinds[i],INTERACTION_PARTICLE_KIND_CODE.spark);assert(Math.hypot(pool.positions[i*3],pool.positions[i*3+1]-2,pool.positions[i*3+2])<.35,'initial sparks stay by the nozzle');}
const positions=pool.positions.slice();stepInteractionParticlePool(pool,0,.8);assert.deepEqual(pool.positions,positions);
const camera=new PerspectiveCamera(40,1280/900,.1,100),host={camera,canvas:{clientWidth:1280,clientHeight:900},simulationTime:3,interactionSustainStroke:stroke,flamethrowerGesture:gesture,renderPipeline:{render(){}}};
for(const prior of [null,{enabled:true,fullWidth:1600,fullHeight:1200,offsetX:12,offsetY:8,width:1280,height:900}]){
 camera.view=prior?{...prior}:null;camera.updateProjectionMatrix();const projection=camera.projectionMatrix.toArray(),aspect=camera.aspect;let calls=0;
 host.renderPipeline.render=()=>{calls++;const v=camera.view;close(Math.hypot(v.offsetX,v.offsetY),4);};renderWithFlamethrowerShake(host,()=>false);assert.equal(calls,1);assert.deepEqual(camera.view,prior);assert.equal(camera.aspect,aspect);assert.deepEqual(camera.projectionMatrix.toArray(),projection);
 host.renderPipeline.render=()=>{throw Error('intentional-render-refusal');};assert.throws(()=>renderWithFlamethrowerShake(host,()=>false),/intentional/);assert.deepEqual(camera.view,prior);assert.deepEqual(camera.projectionMatrix.toArray(),projection);
 host.renderPipeline.render=()=>assert.deepEqual(camera.projectionMatrix.toArray(),projection);renderWithFlamethrowerShake(host,()=>true);
}
console.log('[flamethrower-gesture] PASS: timed attack/release/retrigger, 16 frozen legacy packets, impact light, nozzle sparks, reduced motion and camera exception restoration. CPU only.');
