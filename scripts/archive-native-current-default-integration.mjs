import assert from 'node:assert/strict';
import {mkdir,readdir,readFile,writeFile,copyFile,lstat} from 'node:fs/promises';
import {dirname,join,relative,resolve} from 'node:path';
import {sha256,verifyBuildManifest,fingerprintRuntimeSource,fingerprintBuildOutputs} from './build-provenance/identity.mjs';

const root=process.cwd(),base=resolve('artifacts/native-current-default-integration-2026-10-13'),destination=join(base,'evidence-qualified-r1');
const json=async path=>JSON.parse(await readFile(path,'utf8'));
assert.equal(await lstat(destination).then(()=>true,()=>false),false,'Archive already exists');
const manifest=await json(resolve('dist/flame-lab-build.json'));
await verifyBuildManifest(root,resolve('dist'),manifest.recipe);
const terminal=await json(join(base,'operations/successor-wait.json'));
assert.equal(terminal.id,'tmp_6ea35950');assert.equal(terminal.exitCode,0);
const shared=await json(join(base,'shared-full-r1/report.json')),sharedReview=await json(join(base,'shared-full-r1/review.json'));
const compiled=await json(join(base,'compiled-full-r1/report.json')),compiledReview=await json(join(base,'compiled-full-r1/review.json'));
for(const [folder,report,review,reader] of [
  ['shared-full-r1',shared,sharedReview,'review-native-alpha-integration.mjs'],
  ['compiled-full-r1',compiled,compiledReview,'review-native-alpha-compiled-matrix.mjs'],
]){
  assert.equal(report.status,'pass');assert.deepEqual(report.errors,[]);assert.deepEqual(report.sourceBefore,report.sourceAfter);
  assert.equal(report.sourceBefore.runtime.value,manifest.source.value);assert.equal(report.cases.length,35);
  assert.equal(review.result,'pass');assert.equal(review.readerSha256,sha256(await readFile(resolve('scripts',reader))));
  assert.equal(review.reportSha256,sha256(await readFile(join(base,folder,'report.json'))));
  for(const file of report.sourceBefore.files)assert.equal(sha256(await readFile(resolve(file.path))),file.sha256);
}
assert.deepEqual(shared.expectedNativeBuild,{buildId:manifest.identity.buildId,runtime:manifest.source.value,outputs:manifest.outputs.value});
assert.equal(sharedReview.cases,35);assert.equal(sharedReview.gpuFieldHashPairs,245);assert.equal(sharedReview.images.length,175);
assert.equal(sharedReview.AApairs,70);assert.equal(sharedReview.replayPixelPairs,35);
for(const image of sharedReview.images)assert.equal(sha256(await readFile(join(base,'shared-full-r1',image.file))),image.sha256);
assert.equal(compiledReview.consumerCount,35);assert.equal(compiledReview.downloads,70);assert.equal(compiledReview.images,140);
assert.equal(compiledReview.compiledOutputSha256,(await fingerprintBuildOutputs(resolve(compiled.compiledDirectory))).value);
const route=await json(join(base,'operations/compiled-route.json'));assert.equal(route.status,'pass');
assert.equal(route.htmlSha256,sha256(await readFile(join(base,'compiled-r1/examples/threejs-integration/index.html'))));
assert.deepEqual(await fingerprintBuildOutputs(resolve(compiled.compiledDirectory)),compiled.sourceBefore.compiled);
const singleReaderSha=sha256(await readFile(resolve('scripts/review-native-alpha-integration-example.mjs')));
for(const c of compiled.cases){
  const folder=join(base,'compiled-full-r1',c.caseDirectory),report=await json(join(folder,'report.json')),review=await json(join(folder,'review.json'));
  assert.equal(review.result,'pass');assert.equal(review.readerSha256,singleReaderSha);assert.equal(review.sceneSchema,9);assert.equal(review.receivedPairs,2);
  assert.equal(review.sourceBuildId,manifest.identity.buildId);assert.equal(sha256(await readFile(join(folder,'report.json'))),c.reportSha256);
  assert.equal(sha256(await readFile(join(folder,'review.json'))),c.reviewSha256);
  for(const file of report.downloads){const data=await readFile(join(folder,file.name));assert.equal(data.length,file.bytes);assert.equal(sha256(data),file.sha256);}
  for(const image of review.pngs)assert.equal(sha256(await readFile(join(folder,image.file))),image.sha256);
}
const status=await json(resolve('project-status.json')),node=status.validation.currentDefaultNativeIntegration20261013;
assert.equal(node.status,'pass');assert.equal(node.currentIntegrationQualified,true);assert.equal(node.sharedCases,35);assert.equal(node.compiledConsumers,35);
assert.equal(status.planning.currentNativeIntegration,'validation.currentDefaultNativeIntegration20261013');
assert.equal(node.buildId,manifest.identity.buildId);

async function verifyReference(path,expectedHash,restored=false){
  const folder=resolve(path),bytes=await readFile(join(folder,'INDEX.json')),index=JSON.parse(bytes);
  if(expectedHash)assert.equal(sha256(bytes),expectedHash);
  assert.equal(restored?index.restoredBuildId:index.buildId,manifest.identity.buildId);assert.equal(restored?index.restoredSourceSha256:index.sourceSha256,manifest.source.value);
  assert.equal(restored?index.restoredOutputsSha256:index.outputsSha256,manifest.outputs.value);
  for(const file of index.files)assert.equal(sha256(await readFile(join(folder,file.path))),file.sha256);
  return {folder:relative(root,folder),index:'INDEX.json',indexSha256:sha256(bytes),filesVerified:index.files.length};
}
const inputReference=await verifyReference('artifacts/native-current-default-exports-2026-10-13/evidence-qualified-r1',node.inputArchiveIndexSha256);
const runtimeReference=await verifyReference('artifacts/flame-material-rejections-2026-10-13/evidence-scoped-r1','5beef007935393cb0c45cb123199f0a68c216ba9a8861cac45f1383051127b9b',true);
const runtimeFolder=resolve(runtimeReference.folder);
assert.equal((await fingerprintRuntimeSource(join(runtimeFolder,'runtime'))).value,manifest.source.value);
await verifyBuildManifest(join(runtimeFolder,'runtime'),join(runtimeFolder,'dist'),manifest.recipe);

await mkdir(destination,{recursive:true});const files=[];
async function copy(source,path){
  const info=await lstat(source);assert(!info.isSymbolicLink());
  if(info.isDirectory()){for(const name of (await readdir(source)).sort())await copy(join(source,name),join(path,name));return;}
  assert(info.isFile());const data=await readFile(source),target=join(destination,path);await mkdir(dirname(target),{recursive:true});await copyFile(source,target);
  assert.equal(sha256(await readFile(target)),sha256(data));files.push({path,bytes:data.length,sha256:sha256(data)});
}
for(const name of (await readdir(base)).sort())if(name!=='evidence-qualified-r1')await copy(join(base,name),join('integration-evidence',name));
for(const path of ['README.md','AGENTS.md','project-status.json','MANIFEST.sha256','docs/INTEGRATION_DEFAUT_COURANT_R5C_2026_10_13.md',
  'docs/ROADMAP_ACTIVE.md','docs/HANDOFF_GROK.md','docs/BILAN_ET_ROADMAP_FIREPRO_HOUDINI_2026_10_12.md',
  'scripts/native-integration-qualification.mjs','scripts/run-native-alpha-integration-browser.mjs','scripts/review-native-alpha-integration.mjs',
  'scripts/run-native-alpha-compiled-matrix.mjs','scripts/review-native-alpha-compiled-matrix.mjs',
  'scripts/run-native-alpha-integration-example-browser.mjs','scripts/review-native-alpha-integration-example.mjs',
  'scripts/fixtures/native-alpha-integration.html','scripts/integration-example-alpha.vite.mjs',
  'examples/threejs-integration/index.html','examples/threejs-integration/main.js','scripts/archive-native-current-default-integration.mjs'])
  await copy(resolve(path),join('snapshot',path));
files.sort((a,b)=>a.path.localeCompare(b.path,'en'));
for(const file of files)assert.equal(sha256(await readFile(join(destination,file.path))),file.sha256);
const index={method:'current-default-native-integration-evidence-v1',generatedAt:new Date().toISOString(),status:'pass-scoped',
  buildId:manifest.identity.buildId,sourceSha256:manifest.source.value,outputsSha256:manifest.outputs.value,
  compiledOutputSha256:compiledReview.compiledOutputSha256,sharedCases:35,gpuFieldHashPairs:245,sharedPng:175,
  compiledConsumers:35,compiledDownloads:70,compiledPng:140,sceneSchema:9,configurationSchema:1,bundleVersion:2,
  emissionReconstruction:false,inputReference,runtimeReference,rawGpuPayloadsRetained:false,fieldMipLevel:0,
  standalonePackage:false,snapshotBeforeFinalArchiveReceipt:true,windowsNvidia:false,files};
const bytes=JSON.stringify(index,null,2)+'\n';await writeFile(join(destination,'INDEX.json'),bytes);
const receipt={status:'pass',folder:relative(root,destination),indexSha256:sha256(bytes),filesVerified:files.length,
  inputReferenceFilesVerified:inputReference.filesVerified,runtimeReferenceFilesVerified:runtimeReference.filesVerified,
  buildId:manifest.identity.buildId,sourceSha256:manifest.source.value,compiledOutputSha256:compiledReview.compiledOutputSha256,
  sharedCases:35,gpuFieldHashPairs:245,sharedPng:175,compiledConsumers:35,compiledDownloads:70,compiledPng:140,standalonePackage:false};
await writeFile(join(base,'operations/archive-result.json'),JSON.stringify(receipt,null,2)+'\n');
console.log('[current-native-integration-archive]',JSON.stringify(receipt));
