import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve, relative } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
const arg=(key,fallback)=>{const i=process.argv.indexOf('--'+key);return i<0?fallback:process.argv[i+1];};
const root=process.cwd(),folder=resolve(arg('folder','artifacts/emission-option-native-2026-10-12/campaign-r2'));
const receipts=[];
async function bytes(path){const b=await readFile(path);receipts.push({path:relative(root,path),bytes:b.length,sha256:sha256(b)});return b;}
async function json(path){return JSON.parse(await bytes(path));}
const manifest=await json(resolve('dist/flame-lab-build.json')),report=await json(join(folder,'report.json'));
assert.equal(report.status,'pass');assert.deepEqual(report.errors,[]);assert.equal(report.buildId,manifest.identity.buildId);assert.equal(report.sourceSha256,manifest.source.value);
assert.equal(report.protocolSha256,sha256(await readFile('scripts/run-emission-option-native.mjs')));
const qualities=arg('quality','safe,balanced').split(','),recipes=arg('recipes','animated-jet,vortex,impulse,blown-smoke,nappe,bois,piece').split(',');
assert.equal(report.cases.length,qualities.length*recipes.length);
const cells=[];let pngCount=0,pairs=0,screenshots=0;
for(const quality of qualities)for(const recipe of recipes){
  const candidates=report.cases.filter(c=>c.quality===quality&&c.recipe===recipe);assert.equal(candidates.length,1);
  const c=candidates[0],caseFolder=join(folder,quality+'-'+recipe);assert.deepEqual(await json(join(caseFolder,'report.json')),c);assert.equal(c.status,'pass');
  assert.deepEqual(c.attestation.identity,manifest.identity);assert.deepEqual(c.attestation.renderer,manifest.identity);assert.equal(c.attestation.outputsSha256,manifest.outputs.value);
  assert.deepEqual(c.checks.map(x=>({action:x.action,expected:x.expected,checked:x.checked})),[true,false,true].map(expected=>({action:'focused-space',expected,checked:expected})));
  assert.equal(c.beforeDocument.schemaVersion,9);assert.equal(c.beforeDocument.controls.emissionReconstruction,false);assert.equal(c.beforeDocument.controls.paused,true);
  assert.equal(c.pairs.length,6);const original=c.pairs.find(p=>p.phase==='current').received[0].pixelSha256;
  for(const phase of ['current','linear','rollback']){
    const phasePairs=c.pairs.filter(p=>p.phase===phase);assert.equal(phasePairs.length,2);
    for(const [i,p] of phasePairs.entries()){
      assert.equal(p.i,i);assert.equal(p.pair.identicalLooks,true);assert.equal(p.pair.pixels.identical,true);assert.equal(p.pair.pixels.maxAbs,0);assert.equal(p.pair.pixels.meanAbs,0);
      assert.equal(p.received.length,2);
      for(const [side,r] of p.received.entries()){
        const b=await bytes(join(caseFolder,r.file)),png=utilsBundle.PNG.sync.read(b);
        assert.equal(sha256(b),r.sha256);assert.equal(r.sha256,side?p.pair.hashB:p.pair.hashA);assert.equal(b.length,r.bytes);
        assert.equal(sha256(png.data),r.pixelSha256);assert.equal(png.width,r.width);assert.equal(png.height,r.height);
        assert.equal(png.width,p.pair.pixels.width);assert.equal(png.height,p.pair.pixels.height);pngCount++;
      }
      assert.equal(p.received[0].pixelSha256,p.received[1].pixelSha256);assert.equal(p.received[0].pixelSha256,phasePairs[0].received[0].pixelSha256);
      if(phase!=='linear')assert.equal(p.received[0].pixelSha256,original);pairs++;
    }
    const controls=c.controls.filter(s=>s.phase===phase);assert.equal(controls.length,1);const d=controls[0].document;
    assert.equal(d.simulationTime,c.frozenTime);assert.equal(d.controls.paused,true);assert.equal(d.controls.emissionReconstruction,phase==='linear');
  }
  const changed=c.pairs.find(p=>p.phase==='linear').received[0].pixelSha256!==original;assert.equal(changed,c.imageChanged);
  if(recipe==='animated-jet')assert(changed);if(recipe==='blown-smoke')assert(!changed);
  for(const k of ['raySteps','renderScale','qualityPolicy','flowForces','domainWidth','domainHeight','domainDepth','pressureIterations','simulationSpeed'])assert.deepEqual(c.enabledDocument.controls[k],c.beforeDocument.controls[k]);
  for(const d of [c.enabledDocument,c.savedEnabledDocument,c.storedAfterReload,c.restoredDocument])assert.equal(d.controls.emissionReconstruction,true);
  for(const k of ['emissionReconstruction','raySteps','renderScale','denoise','denoiseMode','qualityPolicy'])assert.equal(c.restoredDocument.controls[k],c.savedEnabledDocument.controls[k]);
  assert.equal(c.resumed.adapter.isFallback,false);assert.equal(c.resumed.deviceLost,false);assert.equal(c.resumed.backend,'volume3d');
  for(const s of c.screenshots){const b=await bytes(join(caseFolder,s.file)),png=utilsBundle.PNG.sync.read(b);assert.equal(sha256(b),s.sha256);assert.equal(b.length,s.bytes);assert(png.width>0&&png.height>0);screenshots++;}
  if(quality==='safe'&&recipe==='animated-jet'){assert.equal(c.narrow.innerWidth,560);assert.equal(c.narrow.checked,true);assert.equal(c.narrow.name,'Lisser l’émission · expérimental');assert(c.narrow.box.x>=0&&c.narrow.box.right<=560);}
  cells.push({quality,recipe,pairs:6,png:12,imageChanged:changed,frozenTime:c.frozenTime,rollbackExact:true,persistedAndResumed:true});
}
const review={method:'received-native-emission-option-review-v1',status:'pass',buildId:report.buildId,sourceSha256:report.sourceSha256,
  readerSha256:sha256(await readFile('scripts/review-emission-option-native.mjs')),cells,pngCount,pairs,screenshots,receipts,
  limits:['Frozen images after a native warm-up; complete scene lifecycle look not qualified.','Logical restoration resets GPU fields; field continuity across reload not claimed.','No performance, export, SDK, physical or Windows qualification.']};
await writeFile(join(folder,'review.json'),JSON.stringify(review,null,2)+'\n');console.log('[native-emission-review]',JSON.stringify({status:review.status,cells:cells.length,pngCount,pairs,screenshots}));
