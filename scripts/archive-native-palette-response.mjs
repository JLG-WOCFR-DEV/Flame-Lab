import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, writeFile, copyFile, lstat } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { sha256, fingerprintRuntimeSource, verifyBuildManifest } from './build-provenance/identity.mjs';
const root=process.cwd(),base=resolve('artifacts/native-palette-response-2026-10-13'),destination=join(base,'evidence-scoped-r1');
assert.equal(await lstat(destination).then(()=>true,()=>false),false,'Archive already exists');
const json=async p=>JSON.parse(await readFile(p,'utf8'));
const m=await json(resolve('dist/flame-lab-build.json'));await verifyBuildManifest(root,resolve('dist'),m.recipe);
assert.equal(m.identity.buildId,'ace9d2ca63cdf232077475907c9fc409163116d604020b2b0f96f7989011287d');
for(const name of ['before-wait.json','pilot-wait.json','pilot-reader-wait.json','pilot-r2-wait.json','pilot-r2-reader-wait.json','campaign-wait.json','reader-wait.json','light-pilot-wait.json','light-reader-wait.json','visual-wait.json','final-checks-wait.json'])assert.equal((await json(join(base,'operations',name))).exitCode,0,name);
const runs=[['pilot-r1',34,17,3],['pilot-r2',42,21,3],['campaign-r1',378,189,27],['light-pilot-r1',26,13,3]];
let allPng=0,allPairs=0,allReturns=0;
for(const [run,png,pairs,returns]of runs){
 const report=await json(join(base,run,'report.json')),review=await json(join(base,run,'review.json'));
 assert.equal(review.status,'pass-receipts-only');assert.equal(review.png,png);assert.equal(review.pairs,pairs);assert.equal(review.rollbacks,returns);
 assert.equal(review.buildId,m.identity.buildId);assert.equal(review.sourceSha256,m.source.value);assert.equal(review.outputsSha256,m.outputs.value);
 for(const receipt of review.receipts){const data=await readFile(resolve(receipt.path));assert.equal(data.length,receipt.bytes);assert.equal(sha256(data),receipt.sha256,receipt.path);}
 for(const entry of report.protocol){
  const path=run==='pilot-r1'&&entry.path==='scripts/run-native-palette-response.mjs'?join(base,'operations/pilot-r1-run-native-palette-response.mjs'):resolve(entry.path);
  assert.equal(sha256(await readFile(path)),entry.sha256,path);
 }
 const reader=run==='pilot-r1'?join(base,'operations/pilot-r1-review-native-palette-response.mjs'):resolve(run==='light-pilot-r1'?'scripts/review-native-palette-light-pilot.mjs':'scripts/review-native-palette-response.mjs');
 assert.equal(sha256(await readFile(reader)),review.readerSha256);allPng+=png;allPairs+=pairs;allReturns+=returns;
}
assert.equal(allPng,480);assert.equal(allPairs,240);assert.equal(allReturns,36);
const visual=await json(join(base,'visual-review/index.json'));assert.equal(visual.sources.length,172);assert.equal(visual.sheets.length,10);
for(const p of [...visual.sources,...visual.sheets])assert.equal(sha256(await readFile(p.path)),p.sha256,p.path);
const status=await json(resolve('project-status.json'));assert.equal(status.currentRuntimeBuildEvidence,'validation.transportHeaderBuild20261013');
assert.equal(status.validation.nativePaletteResponse20261013.receivedPng,378);assert.equal(status.validation.nativePaletteLightPilot20261013.receivedPng,26);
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
for(const [run]of runs)await copy(join(base,run),join('campaign-receipts',run));
await copy(join(base,'visual-review'),'visual-review');await copy(join(base,'operations'),'operations');
for(const path of ['README.md','AGENTS.md','project-status.json','MANIFEST.sha256','docs/ROADMAP_ACTIVE.md','docs/HANDOFF_GROK.md',
 'docs/BILAN_ET_ROADMAP_FIREPRO_HOUDINI_2026_10_12.md','docs/PALETTE_ET_REPONSE_NATIVE_R2_2026_10_13.md','docs/EXECUTION_ROADMAP_IA_2026_10_10.md',
 'scripts/run-native-palette-response.mjs','scripts/review-native-palette-response.mjs','scripts/run-native-palette-light-pilot.mjs',
 'scripts/review-native-palette-light-pilot.mjs','scripts/index-native-palette-response.py','scripts/archive-native-palette-response.mjs','scripts/lib/native-source-session.mjs'])await copy(resolve(path),join('documents-and-protocols',path));
files.sort((a,b)=>a.path.localeCompare(b.path,'en'));for(const f of files)assert.equal(sha256(await readFile(join(destination,f.path))),f.sha256);
const index={method:'native-palette-response-evidence-v1',status:'pass-receipts-only-look-no-go',generatedAt:new Date().toISOString(),
 buildId:m.identity.buildId,sourceSha256:m.source.value,outputsSha256:m.outputs.value,mainPng:404,mainAaPairs:202,mainExactReturns:30,
 allPng,allPairs,allReturns,visualSheets:10,rawGpuStateParity:false,generalPerformanceBaseline:false,visualApproval:false,
 defaultPromotion:false,windowsNvidia:false,runtimeAndOutputsVerified:true,standalonePackage:false,snapshotBeforeFinalArchiveReceipt:true,files};
const data=JSON.stringify(index,null,2)+'\n';await writeFile(join(destination,'INDEX.json'),data);
const receipt={status:index.status,folder:'artifacts/native-palette-response-2026-10-13/evidence-scoped-r1',indexSha256:sha256(data),filesVerified:files.length,
 buildId:m.identity.buildId,sourceSha256:m.source.value,outputsSha256:m.outputs.value,mainPng:404,mainAaPairs:202,mainExactReturns:30,
 allPng,allPairs,allReturns,standalonePackage:false,generalPerformanceBaseline:false,defaultPromotion:false};
await writeFile(join(base,'operations/archive-result.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt));
