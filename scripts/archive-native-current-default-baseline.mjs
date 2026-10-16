import assert from 'node:assert/strict';
import { mkdir,readdir,readFile,writeFile,copyFile,lstat } from 'node:fs/promises';
import { dirname,join,relative,resolve } from 'node:path';
import { sha256,verifyBuildManifest,fingerprintRuntimeSource } from './build-provenance/identity.mjs';
const root=process.cwd(),base=resolve('artifacts/native-current-default-baseline-2026-10-13'),destination=join(base,'evidence-qualified-r1');
const json=async path=>JSON.parse(await readFile(path,'utf8'));
assert.equal(await lstat(destination).then(()=>true,()=>false),false,'Archive already exists');
const manifest=await json(resolve('dist/flame-lab-build.json'));await verifyBuildManifest(root,resolve('dist'),manifest.recipe);
const campaign=await json(join(base,'campaign-r1/campaign.json')),review=await json(join(base,'campaign-r1/review.json'));
const terminal=await json(join(base,'operations/campaign-wait.json'));
assert.equal(terminal.exitCode,0);assert.equal(terminal.id,'tmp_2198b1e6');assert.equal(campaign.status,'pass');assert.equal(campaign.windows.length,80);
assert.equal(campaign.sourceBefore.value,campaign.sourceAfter.value);assert.equal(review.status,'pass');assert.equal(review.measuredWindows,80);assert.equal(review.receivedJsonFiles,97);
assert.deepEqual(review.performanceIssues,[]);assert.deepEqual(review.rawSafeWindowIssues,[]);assert.equal(review.buildId,manifest.identity.buildId);
assert.equal(review.runtimeSourceSha256,manifest.source.value);assert.equal(review.outputsSha256,manifest.outputs.value);
assert.equal(review.readerSha256,sha256(await readFile('scripts/review-native-baseline-matrix.mjs')));
const status=await json(resolve('project-status.json')),baseline=status.validation.currentDefaultNativeBaseline20261013;
assert.equal(status.planning.currentNativeBaseline,'validation.currentDefaultNativeBaseline20261013');
assert.equal(baseline.status,'pass');assert.equal(baseline.qualified,true);assert.equal(baseline.buildId,manifest.identity.buildId);
assert.equal(baseline.exactRafIntervals,review.windows.reduce((n,w)=>n+w.rafSamples,0));
assert.equal(baseline.runtimeSourceSha256,manifest.source.value);
assert.equal(baseline.outputsSha256,manifest.outputs.value);
assert.equal(baseline.exclusiveMachine,false);
// Reuse the preserved identical runtime, never a differently built source tree.
const reference=resolve('artifacts/flame-material-rejections-2026-10-13/evidence-scoped-r1'),referenceIndexPath=join(reference,'INDEX.json');
const referenceIndexBytes=await readFile(referenceIndexPath),referenceIndex=JSON.parse(referenceIndexBytes);
assert.equal(referenceIndex.restoredBuildId,manifest.identity.buildId);assert.equal(referenceIndex.restoredSourceSha256,manifest.source.value);
assert.equal(referenceIndex.restoredOutputsSha256,manifest.outputs.value);
for(const file of referenceIndex.files)assert.equal(sha256(await readFile(join(reference,file.path))),file.sha256);
assert.equal((await fingerprintRuntimeSource(join(reference,'runtime'))).value,manifest.source.value);
await verifyBuildManifest(join(reference,'runtime'),join(reference,'dist'),manifest.recipe);
for(const receipt of review.receipts)assert.equal(sha256(await readFile(resolve(receipt.path))),receipt.sha256,receipt.path);
await mkdir(destination,{recursive:true});const files=[];
async function copy(source,path){
 const info=await lstat(source);assert(!info.isSymbolicLink());
 if(info.isDirectory()){for(const name of (await readdir(source)).sort())await copy(join(source,name),join(path,name));return;}
 assert(info.isFile());const data=await readFile(source),target=join(destination,path);await mkdir(dirname(target),{recursive:true});await copyFile(source,target);
 assert.equal(sha256(await readFile(target)),sha256(data));files.push({path,bytes:data.length,sha256:sha256(data)});
}
const matrixRoot=resolve('validation-artifacts/interaction-performance-baseline/v3',manifest.identity.buildId.slice(0,16)+'-'+manifest.outputs.value.slice(0,16));
await copy(matrixRoot,'matrix');await copy(join(base,'campaign-r1'),'campaign');await copy(join(base,'protocol'),'protocol');await copy(join(base,'operations'),'operations');
for(const path of ['README.md','AGENTS.md','project-status.json','MANIFEST.sha256','docs/BASELINE_DEFAUT_COURANT_R0B_2026_10_13.md',
 'docs/ROADMAP_ACTIVE.md','docs/HANDOFF_GROK.md','docs/BILAN_ET_ROADMAP_FIREPRO_HOUDINI_2026_10_12.md',
 'scripts/archive-native-current-default-baseline.mjs'])await copy(resolve(path),join('documents-and-archive-protocol',path));
files.sort((a,b)=>a.path.localeCompare(b.path,'en'));for(const file of files)assert.equal(sha256(await readFile(join(destination,file.path))),file.sha256);
const index={method:'current-default-native-baseline-evidence-v1',generatedAt:new Date().toISOString(),status:'pass-scoped',
 buildId:manifest.identity.buildId,sourceSha256:manifest.source.value,outputsSha256:manifest.outputs.value,measuredWindows:80,receivedJsonFiles:97,
 exactRafIntervals:review.windows.reduce((n,w)=>n+w.rafSamples,0),safeWindows:40,safeBudgetUnchanged:true,balancedSLA:false,
 runtimeReference:{folder:relative(root,reference),index:'INDEX.json',indexSha256:sha256(referenceIndexBytes),filesVerified:referenceIndex.files.length,
   runtimeAndOutputsVerified:true},standalonePackage:false,snapshotBeforeFinalArchiveReceipt:true,windowsNvidiaGateSatisfied:false,files};
const data=JSON.stringify(index,null,2)+'\n';await writeFile(join(destination,'INDEX.json'),data);
const receipt={status:'pass',folder:relative(root,destination),indexSha256:sha256(data),filesVerified:files.length,runtimeReferenceFilesVerified:referenceIndex.files.length,
 buildId:manifest.identity.buildId,sourceSha256:manifest.source.value,measuredWindows:80,exactRafIntervals:index.exactRafIntervals,standalonePackage:false};
await writeFile(join(base,'operations/archive-result.json'),JSON.stringify(receipt,null,2)+'\n');console.log('[current-native-baseline-archive]',JSON.stringify(receipt));
