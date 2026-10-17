import assert from 'node:assert/strict';
import { createAuthoredFlowForce, parseAuthoredFlowForces, flowForceDelta, flowForceTimeGain, FLOW_FORCE_MAX_DELTA_SPEED } from '../src/volume/authoredFlowForces.ts';
import {createServer} from 'vite';
const wind=createAuthoredFlowForce('wind','wind-1');wind.radius=100;wind.center=[0,0,0];wind.strength=2;
assert.deepEqual(flowForceDelta([wind],[0,0,0],.25,.25),[.5,0,0]);
let integral=0;for(let i=1;i<=120;i++)integral+=flowForceDelta([wind],[0,0,0],i/120,1/120)[0];
assert(Math.abs(integral-2)<1e-12);wind.start=.1;wind.duration=.2;
assert.equal(flowForceTimeGain(wind,.1,.05),0);assert(Math.abs(flowForceTimeGain(wind,.125,.05)-.025)<1e-12);
assert.equal(flowForceTimeGain(wind,1,.1),0);
const vortex=createAuthoredFlowForce('vortex','vortex-1');vortex.center=[0,0,0];vortex.radius=2;
const right=flowForceDelta([vortex],[1,0,0],1,1/120),left=flowForceDelta([vortex],[-1,0,0],1,1/120);
assert(right[2]<0&&left[2]>0);assert(Math.abs(right[0])<1e-14);assert.deepEqual(flowForceDelta([vortex],[2,0,0],1,1/120),[0,0,0]);
const impulse=createAuthoredFlowForce('impulse','impulse-1');impulse.start=.5;
for(const dt of [1/120,1/240,1/60]){let time=0,hits=0;for(let i=0;i<240;i++){time+=dt;hits+=flowForceTimeGain(impulse,time,dt);}assert.equal(hits,1,'floating clocks fire once');}
impulse.start=0;assert.equal(flowForceTimeGain(impulse,1/120,1/120),1);assert.equal(flowForceTimeGain(impulse,2/120,1/120),0);assert.equal(flowForceTimeGain(impulse,1,0),0);
assert.deepEqual(flowForceDelta([impulse],impulse.center,1/120,1/120),[0,0,0]);
const stack=Array.from({length:8},(_,i)=>({...impulse,id:'force-'+i,strength:20}));
assert(Math.hypot(...flowForceDelta(stack,[.1,2,0],1/120,1/120))<=FLOW_FORCE_MAX_DELTA_SPEED);
const named={...vortex,name:'Vortex large '};assert.equal(parseAuthoredFlowForces([named])[0].name,'Vortex large ','editing names preserves spaces');
const parsed=parseAuthoredFlowForces([vortex]);parsed[0].center[0]=10;assert.equal(vortex.center[0],0);
const mutations=[f=>f.method='future',f=>f.axis=[0,0,0],f=>f.radius=0,f=>f.strength=NaN,f=>f.start=-1,f=>f.duration=0,f=>f.center=[1,2],f=>f.enabled=1,f=>f.name=' ',f=>f.id='a/b',f=>f.unversioned=true];
for(const mutate of mutations){const f=structuredClone(vortex);mutate(f);assert.throws(()=>parseAuthoredFlowForces([f]));}
assert.throws(()=>parseAuthoredFlowForces([vortex,vortex]));assert.throws(()=>parseAuthoredFlowForces(Array.from({length:9},(_,i)=>({...vortex,id:'force-'+i}))));
const vite=await createServer({appType:'custom',logLevel:'silent',server:{middlewareMode:true}});
try {
 const {DEFAULT_VOLUME_CONTROLS:defaults}=await vite.ssrLoadModule('/src/components/volumeControlConfig.ts');
 const {sanitizeVolumeSceneDocument}=await vite.ssrLoadModule('/src/scene/sceneDocument.ts');
 const {VolumeSceneHistory}=await vite.ssrLoadModule('/src/scene/sceneHistory.ts');
 const {encodeVolumeSceneBundle,decodeVolumeSceneBundle,loadVolumeSceneAutosave,saveVolumeSceneAutosave,clearVolumeSceneAutosave}=await vite.ssrLoadModule('/src/scene/scenePersistence.ts');
 const base={kind:'flame-lab-volume-scene',schemaVersion:7,appVersion:'0.6.6-alpha.3',quality:'safe',controls:{...defaults,flowForces:[vortex]},emitters:[],simulationTime:0,fieldMigrationMode:'reset'};
 const doc=sanitizeVolumeSceneDocument(base,defaults);assert.deepEqual(doc.controls.flowForces,[vortex]);
 for(let version=1;version<=6;version++){const old=sanitizeVolumeSceneDocument({...base,schemaVersion:version},defaults);assert.equal(old.schemaVersion,10);assert.deepEqual(old.controls.flowForces,[],'legacy reserved field stays inert');}
 const history=new VolumeSceneHistory();history.push(doc,{label:'forces'});doc.controls.flowForces[0].center[0]=999;
 assert.equal(history.peekUndo().controls.flowForces[0].center[0],0,'history clones force vectors');
 const storage=new Map();globalThis.localStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)};
 storage.set('flame-lab:volume-scene:v6',JSON.stringify({...base,schemaVersion:6}));
 const migrated=loadVolumeSceneAutosave(defaults);assert.equal(migrated.schemaVersion,10);assert.deepEqual(migrated.controls.flowForces,[]);
 assert.equal(saveVolumeSceneAutosave(history.peekUndo()),true);assert(storage.has('flame-lab:volume-scene:v10'));assert(!storage.has('flame-lab:volume-scene:v6'));
 clearVolumeSceneAutosave();assert.equal(storage.size,0);
 const bundle=await encodeVolumeSceneBundle({document:history.peekUndo(),assets:[]},{includeFields:false});
 const decoded=await decodeVolumeSceneBundle(bundle,defaults);assert.deepEqual(decoded.document.controls.flowForces,[vortex]);
 const bytes=await bundle.arrayBuffer(),view=new DataView(bytes),headerSize=view.getUint32(12,true);
 // Bundle corruption checks elsewhere cover checksums. Here mutate the new
 // document field before allocation; rebuild only the header length/payload.
 const prefix=new Uint8Array(bytes,0,16),header=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,16,headerSize)));
 header.scene.controls.flowForces[0].method='future';const text=new TextEncoder().encode(JSON.stringify(header)),changed=new Uint8Array(prefix.length+text.length+bytes.byteLength-16-headerSize);
 changed.set(prefix);new DataView(changed.buffer).setUint32(12,text.length,true);changed.set(text,16);changed.set(new Uint8Array(bytes,16+headerSize),16+text.length);
 await assert.rejects(()=>decodeVolumeSceneBundle(new Blob([changed]),defaults),/Force de scène invalide/);
} finally {await vite.close();}
console.log('[authored-flow-forces] analytic direction/falloff, capped sum, segmented clocks, one-shot timing, strict fields, v1-v6 migration, history isolation, bundle roundtrip/corruption PASS; CPU only');
