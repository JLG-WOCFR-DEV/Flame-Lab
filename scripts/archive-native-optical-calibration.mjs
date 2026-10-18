import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, writeFile, copyFile, lstat } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { sha256, fingerprintRuntimeSource, verifyBuildManifest } from './build-provenance/identity.mjs';
const root=process.cwd(), base=resolve('artifacts/native-optical-calibration-2026-10-13'), destination=join(base,'evidence-scoped-r1');
assert.equal(await lstat(destination).then(()=>true,()=>false),false,'Archive already exists');
const json=async p=>JSON.parse(await readFile(p,'utf8'));
const m=await json(resolve('dist/flame-lab-build.json'));await verifyBuildManifest(root,resolve('dist'),m.recipe);
assert.equal(m.identity.buildId,'ace9d2ca63cdf232077475907c9fc409163116d604020b2b0f96f7989011287d');
for(const name of ['before-wait.json','pilot-wait.json','pilot-reader-wait.json','continuation-r3-wait.json','reader-wait.json','visual-wait.json','cost-wait.json','cost-reader-wait.json','final-checks-wait.json'])
 assert.equal((await json(join(base,'operations',name))).exitCode,0,name);
for(const name of ['campaign-wait.json','continuation-r2-wait.json','cost-launch-r1-wait.json'])assert.equal((await json(join(base,'operations',name))).exitCode,1);
const images=await json(join(base,'campaign-r1/review.json')),cost=await json(join(base,'cost-r1/review.json'));
assert.equal(images.status,'pass-receipts-only');assert.equal(images.png,260);assert.equal(images.pairs,130);assert.equal(images.rollbacks,20);
assert.equal(images.partialPriorCampaignFailureRetained,true);
for(const name of ['campaign-r1','pilot-r1']){const r=await json(join(base,name,'report.json'));assert.equal(r.protocol[0].sha256,sha256(await readFile(join(base,'operations/protocol-campaign-r1.mjs'))));}
const failedContinuation=await json(join(base,'continuation-r2/report.json'));assert.equal(failedContinuation.protocol[0].sha256,sha256(await readFile(join(base,'operations/protocol-continuation-r2.mjs'))));
const priorPilotReader=await json(join(base,'pilot-r1/review.json'));assert.equal(priorPilotReader.readerSha256,sha256(await readFile(join(base,'operations/pilot-reader-protocol.mjs'))));
assert.equal(cost.status,'pass-measured-no-promotion');assert.equal(cost.windowCount,30);assert.equal(cost.generalPerformanceBaseline,false);
for(const r of [images,cost]){
 assert.equal(r.buildId,m.identity.buildId);assert.equal(r.sourceSha256,m.source.value);assert.equal(r.outputsSha256,m.outputs.value);
 for(const receipt of r.receipts)assert.equal(sha256(await readFile(resolve(receipt.path))),receipt.sha256,receipt.path);
}
assert.equal(images.readerSha256,sha256(await readFile('scripts/review-native-optical-calibration.mjs')));
assert.equal(cost.readerSha256,sha256(await readFile('scripts/review-native-optical-calibration-cost.mjs')));
const visual=await json(join(base,'visual-review/index.json'));assert.equal(visual.sources.length,60);assert.equal(visual.sheets.length,10);
for(const p of [...visual.sources,...visual.sheets])assert.equal(sha256(await readFile(p.path)),p.sha256,p.path);
const status=await json(resolve('project-status.json'));assert.equal(status.currentRuntimeBuildEvidence,'validation.transportHeaderBuild20261013');
assert.equal(status.validation.nativeCompensatedOptics20261013.receivedPng,images.png);
assert.equal(status.validation.nativeCompensatedOpticsCost20261013.rafIntervals,cost.intervalCount);
await mkdir(destination);const files=[];
async function copy(source,path){
 const info=await lstat(source);assert(!info.isSymbolicLink());
 if(info.isDirectory()){
  for(const name of (await readdir(source)).sort()){
   if(path==='operations'&&['archive-start.json','archive-wait.json','archive-result.json','archive-logs.json'].includes(name))continue;
   await copy(join(source,name),join(path,name));
  }return;
 }
 assert(info.isFile());const data=await readFile(source),target=join(destination,path);await mkdir(dirname(target),{recursive:true});await copyFile(source,target);
 assert.equal(sha256(await readFile(target)),sha256(data));files.push({path,bytes:data.length,sha256:sha256(data)});
}
for(const target of m.source.targets)await copy(resolve(target),join('runtime',target));
await copy(resolve('dist'),'dist');assert.equal((await fingerprintRuntimeSource(join(destination,'runtime'))).value,m.source.value);
await verifyBuildManifest(join(destination,'runtime'),join(destination,'dist'),m.recipe);
for(const dir of ['campaign-r1','cost-r1','pilot-r1','continuation-r2','continuation-r3','visual-review'])await copy(join(base,dir),join('campaign-receipts',dir));
await copy(join(base,'operations'),'operations');
for(const path of ['README.md','AGENTS.md','project-status.json','MANIFEST.sha256','docs/ROADMAP_ACTIVE.md','docs/HANDOFF_GROK.md',
 'docs/BILAN_ET_ROADMAP_FIREPRO_HOUDINI_2026_10_12.md','docs/ABSORPTION_COMPENSEE_NATIVE_R2_2026_10_13.md','docs/EXECUTION_ROADMAP_IA_2026_10_10.md',
 'scripts/run-native-optical-calibration.mjs','scripts/review-native-optical-calibration.mjs','scripts/run-native-optical-calibration-cost.mjs',
 'scripts/review-native-optical-calibration-cost.mjs','scripts/index-native-optical-calibration.py','scripts/archive-native-optical-calibration.mjs','scripts/lib/native-source-session.mjs'])
 await copy(resolve(path),join('documents-and-protocols',path));
files.sort((a,b)=>a.path.localeCompare(b.path,'en'));for(const f of files)assert.equal(sha256(await readFile(join(destination,f.path))),f.sha256);
const index={method:'native-compensated-optics-evidence-v1',status:'pass-scoped-measurement',generatedAt:new Date().toISOString(),
 buildId:m.identity.buildId,sourceSha256:m.source.value,outputsSha256:m.outputs.value,png:images.png,aaPairs:images.pairs,rollbacks:images.rollbacks,
 windows:cost.windowCount,rafIntervals:cost.intervalCount,canvasBufferPixels:{safe:[879,779],balanced:[879,779]},
 rawGpuStateParity:false,generalPerformanceBaseline:false,visualApproval:false,defaultPromotion:false,windowsNvidia:false,
 runtimeAndOutputsVerified:true,standalonePackage:false,snapshotBeforeFinalArchiveReceipt:true,files};
const data=JSON.stringify(index,null,2)+'\n';await writeFile(join(destination,'INDEX.json'),data);
const receipt={status:index.status,folder:'artifacts/native-optical-calibration-2026-10-13/evidence-scoped-r1',indexSha256:sha256(data),filesVerified:files.length,
 buildId:m.identity.buildId,sourceSha256:m.source.value,outputsSha256:m.outputs.value,png:images.png,aaPairs:images.pairs,
 windows:cost.windowCount,rafIntervals:cost.intervalCount,standalonePackage:false,generalPerformanceBaseline:false,defaultPromotion:false};
await writeFile(join(base,'operations/archive-result.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt));
