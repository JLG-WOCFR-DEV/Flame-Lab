import assert from 'node:assert/strict';
import { readFile,writeFile } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
const base=resolve('artifacts/native-ramp-luminance-2026-10-13'),receipts=[];
async function bytes(path){const data=await readFile(path);receipts.push({path,bytes:data.length,sha256:sha256(data)});return data;}
const json=async p=>JSON.parse(await bytes(p));
const specs=[['pilot-r1','4116a03d681d7e141df207ca2ded0c38f6f6eab67087a121ecba044059e2741d',4],['pilot-r2','495651dfc8011b4a97c43781657ae70f9d381d821c850c324adcd6ea48b96122',6]];
const palettePatches={source:{},stock:{fireColorMode:'ramp'},warm:{fireColorMode:'ramp',fireStartColor:'#fff4dd',fireMidColor:'#ffcc55',fireEndColor:'#b8230e'},clear:{fireColorMode:'ramp',fireStartColor:'#fffbe3',fireMidColor:'#fff0b3',fireEndColor:'#ffb347'}};
let png=0,aa=0,returns=0,gpuSamples=0,fieldPairs=0;const pilots=[];
for(const[run,source,modes]of specs){
 const root=join(base,run),r=await json(join(root,'report.json'));assert.equal(r.status,'pass-receipts');assert.deepEqual(r.errors,[]);assert.equal(r.pilot,true);assert.equal(r.sourceBefore.value,source);assert.equal(r.sourceAfter.value,source);
 for(const p of r.protocol){const frozen=join(base,'operations',run+'-protocols',p.path);assert.equal(sha256(await readFile(frozen)),p.sha256,p.path);}
 assert.equal(sha256(await readFile(r.reference.path)),r.reference.sha256);assert.equal(r.cases.length,1);assert.equal(r.cases[0].quality,'safe');assert.equal(r.cases[0].recipe,'animated-jet');
 const c=r.cases[0];assert.equal(c.environment.adapterIsFallback,false);assert.equal(c.status,'pass-receipts');assert.equal(c.prepared.defaultUniform,0);assert.equal(c.prepared.controls.raySteps,128);assert.equal(c.prepared.controls.renderScale,.42);assert.deepEqual(c.targets,[3]);assert.equal(c.series.length,1);
 assert.equal(r.numeric.records.length,14);assert.equal(r.numeric.temporaryPassDisposed,true);assert.equal(r.numeric.temporaryStorageDestroyed,true);
 for(const sample of r.numeric.records){const input=sample.input.map(v=>typeof v==='number'?Math.fround(v):NaN);
  const valid=input.every(v=>Number.isFinite(v)&&v>=0&&v<=65504),y=input[0]*.2126+input[1]*.7152+input[2]*.0722;
  const expected=valid?input.map(v=>v/Math.max(y,1e-4)):[0,0,0];assert.equal(sample.result.length,3);
  for(let i=0;i<3;i++)assert(Number.isFinite(sample.result[i])&&Math.abs(sample.result[i]-expected[i])<2e-6);gpuSamples++;
 }
 const s=c.series[0];assert(Math.abs(s.clock-3)<1e-10);assert.equal(s.rollbackUniform,0);assert.equal(s.originalLoopRestored,true);assert.deepEqual(s.errors,[]);assert.deepEqual(s.cameraBefore,s.cameraAfter);assert.deepEqual(s.fieldHashesBefore,s.fieldHashesAfter);
 assert.deepEqual(Object.keys(s.fieldHashesBefore).sort(),['velocityA','velocityB','dyeA','dyeB','flameA','flameB','flameSource'].sort());for(const h of Object.values(s.fieldHashesBefore))assert.match(h,/^[a-f0-9]{64}$/);fieldPairs+=7;
 assert.equal(s.records.length,8*modes);let previousFrame=-1;const comparisons=[];
 for(const shot of s.records){assert(shot.frame>previousFrame);previousFrame=shot.frame;assert(shot.renderCalls>=3);assert.equal(shot.clock,s.clock);assert.deepEqual(shot.canvas,[879,779]);
  assert.deepEqual(shot.patch,palettePatches[shot.palette]);assert.deepEqual(shot.controls,{...s.controls,...shot.patch});assert.equal(shot.optics.fieldAvailable,true);assert.equal(shot.optics.active,shot.context==='compensated');
  assert.deepEqual(shot.optics.options,{enabled:shot.context==='compensated',opacity:.1125,brightness:32,reconstruction:'linear',depthMode:'historical'});
  const expectedUniform=shot.mode.startsWith('unit-cooling')?2:shot.mode.startsWith('unit')?1:0;assert.equal(shot.uniform,expectedUniform);
  assert.match(shot.png.file,/^[a-zA-Z0-9_.-]+\.png$/);const data=await bytes(join(root,shot.png.file));assert.equal(data.length,shot.png.bytes);assert.equal(sha256(data),shot.png.sha256);const p=utilsBundle.PNG.sync.read(data);
  assert.equal(sha256(p.data),shot.png.pixelSha256);assert.deepEqual([p.width,p.height],[879,779]);png++;
 }
 for(const context of ['current','compensated'])for(const palette of ['source','stock','warm','clear']){
  const records=s.records.filter(p=>p.context===context&&p.palette===palette);assert.equal(records.length,modes);
  const [off,unit,repeat]=records,returned=records.at(-1);assert.equal(unit.png.pixelSha256,repeat.png.pixelSha256);aa++;
  assert.equal(off.png.pixelSha256,returned.png.pixelSha256);aa++;returns++;
  if(palette==='source')assert.equal(off.png.pixelSha256,unit.png.pixelSha256);else assert.notEqual(off.png.pixelSha256,unit.png.pixelSha256);
  if(modes===6){const [cooled,cooledRepeat]=records.slice(3,5);assert.equal(cooled.png.pixelSha256,cooledRepeat.png.pixelSha256);aa++;if(palette==='source')assert.equal(off.png.pixelSha256,cooled.png.pixelSha256);
   comparisons.push({context,palette,offEqualsUnit:off.png.pixelSha256===unit.png.pixelSha256,unitEqualsCooled:unit.png.pixelSha256===cooled.png.pixelSha256});
  }
 }
 assert.deepEqual(r.cleanup,[{disposed:true,deviceDestroyed:true}]);pilots.push({run,source,receivedPng:8*modes,clock:s.clock,fieldHashes:s.fieldHashesBefore,comparisons});
}
assert.equal(png,80);assert.equal(aa,40);assert.equal(returns,16);assert.equal(gpuSamples,28);assert.equal(fieldPairs,14);
const review={method:'received-ramp-luminance-pilots-review-v1',status:'pass-scoped-receipts-look-no-go',readerSha256:sha256(await readFile('scripts/review-ramp-luminance-experiment.mjs')),png,aa,returns,gpuSamples,fieldPairs,
 sameSevenFieldHashesAcrossPilots:JSON.stringify(pilots[0].fieldHashes)===JSON.stringify(pilots[1].fieldHashes),pilots,receipts,
 nativeUi:false,rawGpuPayloadsRetained:false,wholeGpuStateParity:false,performanceBaseline:false,normalSpeedVisualApproval:false,defaultPromotion:false,windowsNvidia:false};
await writeFile(join(base,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,png,aa,returns,gpuSamples,fieldPairs,sameSevenFieldHashesAcrossPilots:review.sameSevenFieldHashesAcrossPilots}));
