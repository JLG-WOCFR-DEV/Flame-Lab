import assert from 'node:assert/strict';
import {createServer} from 'vite';
const vite=await createServer({configFile:false,optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true},appType:'custom'});
try {
 const t=await vite.ssrLoadModule('/src/workbench/takeComparison.ts');
 const {DEFAULT_VOLUME_CONTROLS:defaults}=await vite.ssrLoadModule('/src/components/volumeControlConfig.ts');
 const {createSourceRecipeSnapshot}=await vite.ssrLoadModule('/src/workbench/sourceRecipes.ts');
 const document=createSourceRecipeSnapshot('animated-jet',defaults,'safe','test').document;document.simulationTime=2;
 const raw={schemaVersion:1,method:t.TAKE_COMPARISON_METHOD,label:'A',capturedAt:'2026-10-11T16:00:00.000Z',document,build:null,
  camera:{position:[0,4.7,7.5],target:[0,3.2,0],projection:'perspective',fovOrSize:50,near:.1,far:100},canvas:{width:880,height:782,devicePixelRatio:1},
  image:{fileName:'a.png',bytes:1000,sha256:'a'.repeat(64),width:640,height:360},protocol:t.TAKE_CAPTURE_OPTIONS,statePolicy:'images-and-logical-settings-not-a-simulation-checkpoint'};
 const a=t.parseSceneTake(raw,defaults);raw.document.emitters[0].settings.directionalSource.speed=11;assert.equal(a.document.emitters[0].settings.directionalSource.speed,10);
 const b=t.parseSceneTake({...a,label:'B',image:{...a.image,fileName:'b.png'}},defaults);
 b.document.savedAt='2026-10-12T16:00:00.000Z';assert.equal(t.compareSceneTakes(a,b).differences.length,0);assert.equal(t.takeDocumentFingerprint(a.document),t.takeDocumentFingerprint(b.document));
 b.document.emitters[0].settings.directionalSource.speed=6;
 b.document.controls.flowForces=[{...createSourceRecipeSnapshot('vortex',defaults,'safe','test').document.controls.flowForces[0]}];
 b.document.simulationTime=3;b.document.quality='balanced';b.camera.position[0]=1;b.canvas.width=600;
 const delta=t.compareSceneTakes(a,b);assert(delta.differences.some(d=>d.path.endsWith('directionalSource.speed')));assert(delta.differences.some(d=>d.path==='controls.flowForces'));
 assert.equal(delta.sameTime,false);assert.equal(delta.sameCamera,false);assert.equal(delta.sameCanvas,false);assert.equal(delta.sameProfile,false);
 const pair={schemaVersion:1,method:t.TAKE_COMPARISON_METHOD,a,b};assert.deepEqual(t.parseSceneTakePair(JSON.stringify(pair),defaults),pair);
 const corrupt=[x=>x.schemaVersion=2,x=>x.method='future',x=>x.document.schemaVersion=7,x=>x.document.controls.paused=false,x=>x.document.simulationTime=NaN,
  x=>x.image.sha256='bad',x=>x.image.bytes=t.TAKE_IMAGE_MAX_BYTES+1,x=>x.image.width=0,x=>x.label=' ',x=>x.camera.position=[0,NaN,0],x=>x.camera.far=-1,
  x=>x.canvas.devicePixelRatio=0,x=>x.protocol.seed=1,x=>x.build={method:'future'},x=>x.document.emitters[0].settings.directionalSource.method='future',x=>x.document.controls.fireIntensity=-1];
 for(const mutate of corrupt){const bad=structuredClone(a);mutate(bad);assert.throws(()=>t.parseSceneTake(bad,defaults));}
 const serialized=t.serializeSceneTakePair(a,b,defaults);assert.deepEqual(t.parseSceneTakePair(serialized.text,defaults),pair);assert(new TextEncoder().encode(serialized.text).byteLength<=t.TAKE_REPORT_MAX_BYTES);
 const huge=structuredClone(a);huge.document.emitters[0].selectedPrimitiveIds=Array.from({length:8000},(_,i)=>`${i}-`+'x'.repeat(300));assert.throws(()=>t.parseSceneTake(huge,defaults));assert.throws(()=>t.serializeSceneTakePair(huge,b,defaults));
 assert.throws(()=>t.parseSceneTakePair(' '.repeat(t.TAKE_REPORT_MAX_BYTES+1),defaults));
 assert.throws(()=>t.parseSceneTakePair(JSON.stringify({...pair,b:a}),defaults));
 console.log(`[scene-takes] immutable scene8 source/force/time/camera/profile comparisons, report1 roundtrip and ${corrupt.length+4} corruptions/limits PASS; CPU only`);
}finally{await vite.close()}
