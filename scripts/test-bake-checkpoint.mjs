import assert from 'node:assert/strict';
import {BakeGpuCheckpoint, bakeCheckpointBytes, MAX_BAKE_CHECKPOINT_BYTES} from '../src/volume/bakeCheckpoint.ts';
globalThis.GPUTextureUsage={COPY_SRC:1,COPY_DST:2};globalThis.GPUBufferUsage={COPY_SRC:1,COPY_DST:2};
class Texture {
 constructor(w=3,h=4,d=5,format='rgba16float',levels=1){Object.assign(this,{width:w,height:h,depthOrArrayLayers:d,format,dimension:'3d',mipLevelCount:levels,sampleCount:1,usage:3,destroyCalls:0});this.mips=Array.from({length:levels},(_,i)=>new Uint8Array([w,h,d].reduce((a,n)=>a*Math.max(1,Math.floor(n/2**i)),format==='r32float'?4:8)));this.data=this.mips[0];}
 destroy(){this.destroyCalls++;}
}
class Buffer {
 constructor(size=32){this.size=size;this.usage=3;this.data=new Uint8Array(size);this.destroyCalls=0;}
 destroy(){this.destroyCalls++;}
 mapAsync(){throw new Error('A GPU checkpoint must not map a buffer');}
}
function device(){const d={owned:[],submissions:0,scopeErrors:[],wait:async()=>{},
 createTexture({size,format,mipLevelCount}){const t=new Texture(...size,format,mipLevelCount);this.owned.push(t);return t;},
 createBuffer({size}){const b=new Buffer(size);this.owned.push(b);return b;},
 pushErrorScope(){},async popErrorScope(){return this.scopeErrors.shift()??null;},
 createCommandEncoder(){const actions=[];return {copyTextureToTexture(a,b){actions.push(()=>b.texture.mips[b.mipLevel??0].set(a.texture.mips[a.mipLevel??0]));},copyBufferToBuffer(a,ao,b,bo,n){actions.push(()=>b.data.set(a.data.subarray(ao,ao+n),bo));},finish(){return actions;}};}};
 d.queue={submit(commands){d.submissions++;commands.flat().forEach(f=>f());},onSubmittedWorkDone:()=>d.wait()};return d;}
const resources=()=>({textures:[{key:'dyeA',texture:new Texture()},{key:'flameA',texture:new Texture(3,4,5,'r32float')}],buffers:[{key:'atomic',buffer:new Buffer()}]});
let cases=0;
const r=resources(),gpu=device();r.textures.forEach((v,i)=>v.texture.data.fill(77+i));r.buffers[0].buffer.data.fill(31);
const checkpoint=new BakeGpuCheckpoint(gpu,r);assert.equal(checkpoint.bytes,3*4*5*12+32);await checkpoint.capture();
const expected=[...r.textures.map(v=>v.texture.data.slice()),r.buffers[0].buffer.data.slice()];
r.textures.forEach(v=>v.texture.data.fill(0));r.buffers[0].buffer.data.fill(0);await checkpoint.restore(r);
[...r.textures.map(v=>v.texture.data),r.buffers[0].buffer.data].forEach((v,i)=>assert.deepEqual(v,expected[i]));
assert.equal(checkpoint.receipt().restored,true);assert.equal(checkpoint.receipt().perFrameReadback,false);checkpoint.dispose();checkpoint.dispose();assert(gpu.owned.every(v=>v.destroyCalls===1));cases++;
for(const mutate of [
 r=>r.textures[0].texture.format='rgba8unorm',r=>r.textures[0].texture.usage=1,
 r=>r.textures[0].texture.width=0,r=>r.textures[0].texture.sampleCount=4,
 r=>r.textures[0].texture.mipLevelCount=99,r=>r.buffers[0].buffer.size=3,
 r=>r.buffers[0].buffer.usage=2,r=>r.buffers[0].key=r.textures[0].key,
]){const bad=resources();mutate(bad);const d=device();assert.throws(()=>new BakeGpuCheckpoint(d,bad));assert.equal(d.owned.length,0);cases++;}
const oversized=resources();oversized.textures[0].texture.width=MAX_BAKE_CHECKPOINT_BYTES;assert.throws(()=>bakeCheckpointBytes(oversized),/512/);cases++;
const mismatch=resources(),d=device(),saved=new BakeGpuCheckpoint(d,mismatch);await saved.capture();const targets=resources();targets.textures[1].texture.width++;
const count=d.submissions;await assert.rejects(()=>saved.restore(targets),/domaine/);assert.equal(d.submissions,count);saved.dispose();cases++;
const partial=device();const create=partial.createBuffer;partial.createBuffer=()=>{throw new Error('Allocation failed');};const partialCheckpoint=new BakeGpuCheckpoint(partial,resources());await assert.rejects(()=>partialCheckpoint.capture(),/Allocation/);partialCheckpoint.dispose();assert(partial.owned.every(v=>v.destroyCalls===1));partial.createBuffer=create;cases++;
const invalid=device(),badGpu=new BakeGpuCheckpoint(invalid,resources());invalid.scopeErrors=[{message:'Rejected copy'}];await assert.rejects(()=>badGpu.capture(),/refusée/);badGpu.dispose();assert(invalid.owned.every(v=>v.destroyCalls===1));cases++;
const late=device();let unblock;late.wait=()=>new Promise(r=>unblock=r);const pending=new BakeGpuCheckpoint(late,resources()),capture=pending.capture();pending.dispose();unblock();await assert.rejects(()=>capture,/libéré/);assert.equal(pending.receipt().captured,false);assert(late.owned.every(v=>v.destroyCalls===1));cases++;
await assert.rejects(()=>pending.restore(resources()),/libéré/);cases++;
const mipGpu=device(),mipTexture=new Texture(4,8,16,'rgba16float',3),mipResources={textures:[{key:'mip-test',texture:mipTexture}],buffers:[]};mipTexture.mips.forEach((v,i)=>v.fill(10+i));const mipSaved=new BakeGpuCheckpoint(mipGpu,mipResources);await mipSaved.capture();mipTexture.mips.forEach(v=>v.fill(0));await mipSaved.restore(mipResources);mipTexture.mips.forEach((v,i)=>assert(v.every(x=>x===10+i)));assert.equal(mipSaved.bytes,mipTexture.mips.reduce((a,b)=>a+b.byteLength,0));mipSaved.dispose();cases++;
console.log(`[bake-checkpoint] PASS ${cases} byte-exact copy/bounds/atomic-preflight/allocation/error/late-dispose cases; CPU mock only.`);

if(process.argv.includes('--mock-only'))process.exit(0);
// Frozen, actually received WebGPU evidence. Guard tests do not rerun a shader.
const {readFileSync}=await import('node:fs');const {gunzipSync}=await import('node:zlib');
const {evaluateBakeCheckpointCampaign}=await import('./lib/bake-checkpoint-campaign.mjs');
const report=JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/bake-checkpoint-report.json.gz',import.meta.url))));
assert.equal(evaluateBakeCheckpointCampaign(report).status,'pass');
const corruptions=[
 r=>r.errors.push('Device lost'),r=>r.sourceAfter.value='0'.repeat(64),
 r=>r.environment.adapterIsFallback=true,r=>r.interpretation.perFrameReadback=true,
 r=>r.cases.pop(),r=>r.cases[1]=structuredClone(r.cases[0]),
 r=>r.cases[0].before.cpu.flameReady=false,r=>r.cases[0].before.cpu.optical=0,
 r=>r.cases[0].cases.pop(),r=>r.cases[0].cases[0].after.fields.pressureA='0'.repeat(64),
 r=>r.cases[0].cases[0].after.cpu.fuelReaction=!r.cases[0].cases[0].after.cpu.fuelReaction,
 r=>r.cases[0].cases[0].receipt.bytes=512*1024*1024+1,
 r=>r.cases[0].cases[0].receipt.released=false,
 r=>r.cases[0].cases[0].receipt.inventory.textures.pop(),
 r=>r.cases[0].cases[0].lifetime.live=1,
 r=>r.cases[0].cases[2].error.message='Wrong error',
 r=>r.cases[0].cases[4].interruptedTime=0,
 r=>r.cases[0].futureAfterBake.fields.flameA='0'.repeat(64),
 r=>r.cases[0].futureAfterBake.cpu.time+=.01,
 r=>r.cases[0].futureAfterBake.cpu.interaction.particleAt+=1,
 r=>r.cases[0].simulationReadCallsDuringBake=1,
 r=>r.cases[0].manifest.frames.pop(),r=>r.cases[0].before.payloads[0].grid[0]++,
 r=>r.cleanup[0].checkpointReleased=false,r=>r.lateDispose.receipt.released=false,
 r=>r.earlyDispose.reserved=true,
 r=>r.cases[0].actualCaptureTimes[0]+=.01,
 r=>r.cases.find(c=>c.kind==='nappe').cases[0].after.cpu.floorPresentation.position[1]+=.08,
 r=>r.cases.find(c=>c.quality==='safe'&&c.kind==='jet').before.cpu.interaction.pool.presentedColors='0'.repeat(64),
];
for(const corrupt of corruptions){const bad=structuredClone(report);corrupt(bad);assert.throws(()=>evaluateBakeCheckpointCampaign(bad));}
console.log(`[bake-checkpoint-campaign] PASS 25 frozen received cases and ${corruptions.length} corruption guards; CPU only.`);

await import('./test-directional-bake-campaign.mjs');
