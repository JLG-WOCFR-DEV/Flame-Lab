import assert from 'node:assert/strict';
import {mkdir,readdir,readFile,writeFile,copyFile,lstat} from 'node:fs/promises';
import {join,dirname,resolve} from 'node:path';
import {sha256,fingerprintRuntimeSource,verifyBuildManifest} from './build-provenance/identity.mjs';
const root=process.cwd(),base=resolve('artifacts/look-domain-state-2026-10-13'),destination=join(base,'evidence-scoped-r1');
assert.equal(await lstat(destination).then(()=>true,()=>false),false,'Archive already exists');
const json=async p=>JSON.parse(await readFile(p,'utf8')),m=await json(resolve('dist/flame-lab-build.json'));
await verifyBuildManifest(root,resolve('dist'),m.recipe);
assert.equal(m.identity.buildId,'eb368a0fff65c2ef02ad5f288b952ec1c849baadd448c806241509abd02c9569');
for(const[file,id]of [['green-build-wait.json','tmp_279c638e'],['gpu-green-r2-wait.json','tmp_c842e06e'],['gpu-reader-r1-wait.json','tmp_2f196a25'],['native-corrected-launch-wait.json','tmp_b7604f9a'],['native-reader-and-restore-wait.json','tmp_28dfae8e']]){
  const t=await json(join(base,'operations',file));assert.equal(t.id,id);assert.equal(t.exitCode,0);
}
const gpu=await json(join(base,'gpu-green-r2/review.json')),native=await json(join(base,'native-r1/review.json')),cold=await json(join(base,'same-domain-restore/review.json'));
assert.equal(gpu.status,'pass-scoped');assert.equal(native.status,'pass-receipts-only');assert.equal(cold.status,'pass-scoped');
assert.equal(gpu.gpuPairs,280);assert.equal(gpu.floorPairs,100);assert.equal(native.pngCount,44);assert.equal(native.aaPairs,16);
for(const review of [gpu,native,cold]){assert.equal(review.sourceSha256,m.source.value);for(const r of review.receipts)assert.equal(sha256(await readFile(resolve(r.path))),r.sha256,r.path);}
assert.equal(native.buildId,m.identity.buildId);assert.equal(native.outputsSha256,m.outputs.value);
for(const[folder,reader]of [['gpu-green-r2','review-look-domain-state.mjs'],['native-r1','review-native-look-domain-state.mjs'],['same-domain-restore','review-same-domain-restore.mjs']]){
  const review=await json(join(base,folder,'review.json'));assert.equal(review.readerSha256,sha256(await readFile('scripts/'+reader)));
}
const status=await json(resolve('project-status.json'));
assert.equal(status.currentRuntimeBuildEvidence,'validation.lookDomainStateBuild20261013');
assert.equal(status.validation.lookDomainStateBuild20261013.buildId,m.identity.buildId);
assert.equal(status.validation.lookDomainStateBuild20261013.nativeDefaultPerformanceMatrixQualified,false);
assert.equal((await json(join(base,'operations/final-checks-wait.json'))).exitCode,0);
await mkdir(destination);const files=[];
async function copy(source,path){
  const info=await lstat(source);assert(!info.isSymbolicLink());
  if(info.isDirectory()){for(const name of(await readdir(source)).sort()){
    if(path==='operations'&&['archive-wait.json','archive-result.json'].includes(name))continue;
    await copy(join(source,name),join(path,name));}return;}
  assert(info.isFile());const data=await readFile(source),target=join(destination,path);
  await mkdir(dirname(target),{recursive:true});await copyFile(source,target);assert.equal(sha256(await readFile(target)),sha256(data));
  files.push({path,bytes:data.length,sha256:sha256(data)});
}
for(const target of m.source.targets)await copy(resolve(target),join('runtime',target));
await copy(resolve('dist'),'dist');
assert.equal((await fingerprintRuntimeSource(join(destination,'runtime'))).value,m.source.value);
await verifyBuildManifest(join(destination,'runtime'),join(destination,'dist'),m.recipe);
for(const name of ['gpu-green-r2','native-r1','same-domain-restore'])await copy(join(base,name),join('accepted-receipts',name));
for(const name of ['gpu-red-r1','gpu-green-r1','before-fix','failed-protocol-green-r1'])await copy(join(base,name),join('prior-observations-and-protocols',name));
await copy(join(base,'operations'),'operations');
for(const path of ['README.md','AGENTS.md','project-status.json','MANIFEST.sha256','docs/ROADMAP_ACTIVE.md','docs/HANDOFF_GROK.md',
  'docs/BILAN_ET_ROADMAP_FIREPRO_HOUDINI_2026_10_12.md','docs/PRESERVATION_ETAT_CAPTURES_LOOK_R0A_2026_10_13.md',
  'scripts/test-look-domain-state.mjs','scripts/test-look-domain-camera.mjs','scripts/run-look-domain-state-browser.mjs',
  'scripts/fixtures/look-domain-state-probes.mjs','scripts/review-look-domain-state.mjs','scripts/run-native-look-domain-state.mjs',
  'scripts/review-native-look-domain-state.mjs','scripts/lib/native-source-session.mjs','scripts/run-same-domain-restore-browser.mjs',
  'scripts/review-same-domain-restore.mjs','scripts/archive-look-domain-state.mjs'])await copy(resolve(path),join('documents-and-protocols',path));
files.sort((a,b)=>a.path.localeCompare(b.path,'en'));for(const f of files)assert.equal(sha256(await readFile(join(destination,f.path))),f.sha256);
const index={method:'look-domain-state-preservation-evidence-v1',status:'pass-scoped',generatedAt:new Date().toISOString(),
  buildId:m.identity.buildId,sourceSha256:m.source.value,outputsSha256:m.outputs.value,gpuParityPairs:280,cpuFloorParityPairs:100,
  gpuRawPayloads:490,cpuFloorRawPayloads:175,developmentPng:25,nativePng:44,nativeAaPairs:16,nativeAbPairs:4,nativeStills:4,
  sameMetricRestoreDecodedGpuPayloads:6,sameMetricRestoreCpuPayloads:10,
  compiledNativeRawFieldParity:false,visualApproval:false,performanceBaseline:false,physicalQualification:false,windowsNvidia:false,
  runtimeAndOutputsVerified:true,standalonePackage:false,snapshotBeforeFinalArchiveReceipt:true,files};
const data=JSON.stringify(index,null,2)+'\n';await writeFile(join(destination,'INDEX.json'),data);
const receipt={status:'pass-scoped',folder:'artifacts/look-domain-state-2026-10-13/evidence-scoped-r1',indexSha256:sha256(data),filesVerified:files.length,
  buildId:m.identity.buildId,sourceSha256:m.source.value,outputsSha256:m.outputs.value,gpuParityPairs:280,cpuFloorParityPairs:100,nativePng:44,
  nativeAaPairs:16,standalonePackage:false,visualApproval:false,performanceBaseline:false};
await writeFile(join(base,'operations/archive-result.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt));
