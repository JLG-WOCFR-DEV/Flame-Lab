import assert from 'node:assert/strict';
import { mkdir,readdir,readFile,writeFile,copyFile,lstat } from 'node:fs/promises';
import { dirname,join,relative,resolve } from 'node:path';
import { sha256,verifyBuildManifest,fingerprintRuntimeSource } from './build-provenance/identity.mjs';
const root=process.cwd(),base=resolve('artifacts/native-current-default-exports-2026-10-13'),destination=join(base,'evidence-qualified-r1');
const json=async path=>JSON.parse(await readFile(path,'utf8'));
assert.equal(await lstat(destination).then(()=>true,()=>false),false,'Archive already exists');
const manifest=await json(resolve('dist/flame-lab-build.json'));await verifyBuildManifest(root,resolve('dist'),manifest.recipe);
const terminal=await json(join(base,'operations/successor-wait.json'));assert.equal(terminal.id,'tmp_83050234');assert.equal(terminal.exitCode,0);
const families=[['source-full-r1','review-native-alpha-source-export-matrix.mjs',20,480],['guided-full-r1','review-native-alpha-guided-export-matrix.mjs',15,960]];
let downloads=0,frames=0;
for(const [folder,reader,count,png] of families){
 const report=await json(join(base,folder,'report.json')),review=await json(join(base,folder,'review.json'));
 assert.equal(report.status,'pass');assert.deepEqual(report.errors,[]);assert.deepEqual(report.sourceBefore,report.sourceAfter);
 assert.equal(review.result,'pass');assert.equal(review.completedCases,count);assert.equal(review.nativeSequenceFrames,png);
 assert.equal(review.buildId,manifest.identity.buildId);assert.equal(review.runtimeSourceSha256,manifest.source.value);assert.equal(review.outputsSha256,manifest.outputs.value);
 assert.equal(review.readerSha256,sha256(await readFile(resolve('scripts',reader))));
 assert.equal(review.reportSha256,sha256(await readFile(join(base,folder,'report.json'))));
 assert.equal(report.cases.length,count);assert.equal(review.nativeCompletedDownloads,count*9);
 if(folder==='guided-full-r1'){assert.equal(report.reuseSafeReceipts,false);assert.equal(review.reusedNativeCases,0);assert.equal(review.newNativeCases,15);assert(report.cases.every(c=>c.reusedReceipt===null));}
 for(const receipt of review.receipts){const data=await readFile(join(base,folder,receipt.path));assert.equal(data.length,receipt.bytes);assert.equal(sha256(data),receipt.sha256);}
 downloads+=review.nativeCompletedDownloads;frames+=review.nativeSequenceFrames;
}
assert.equal(downloads,315);assert.equal(frames,1440);
const status=await json(resolve('project-status.json')),node=status.validation.currentDefaultNativeExports20261013;
assert.equal(node.status,'pass');assert.equal(node.currentDefaultExportsQualified,true);assert.equal(node.nativeCompletedDownloads,315);assert.equal(node.nativeSequencePng,1440);
assert.equal(node.buildId,manifest.identity.buildId);assert.equal(status.planning.currentNativeExports,'validation.currentDefaultNativeExports20261013');
const reference=resolve('artifacts/flame-material-rejections-2026-10-13/evidence-scoped-r1'),referenceBytes=await readFile(join(reference,'INDEX.json')),referenceIndex=JSON.parse(referenceBytes);
assert.equal(referenceIndex.restoredBuildId,manifest.identity.buildId);assert.equal(referenceIndex.restoredSourceSha256,manifest.source.value);assert.equal(referenceIndex.restoredOutputsSha256,manifest.outputs.value);
for(const file of referenceIndex.files)assert.equal(sha256(await readFile(join(reference,file.path))),file.sha256);
assert.equal((await fingerprintRuntimeSource(join(reference,'runtime'))).value,manifest.source.value);await verifyBuildManifest(join(reference,'runtime'),join(reference,'dist'),manifest.recipe);
await mkdir(destination,{recursive:true});const files=[];
async function copy(source,path){
 const info=await lstat(source);assert(!info.isSymbolicLink());
 if(info.isDirectory()){for(const name of (await readdir(source)).sort())await copy(join(source,name),join(path,name));return;}
 assert(info.isFile());const data=await readFile(source),target=join(destination,path);await mkdir(dirname(target),{recursive:true});await copyFile(source,target);
 assert.equal(sha256(await readFile(target)),sha256(data));files.push({path,bytes:data.length,sha256:sha256(data)});
}
for(const name of (await readdir(base)).sort())if(name!=='evidence-qualified-r1')await copy(join(base,name),join('native-evidence',name));
for(const path of ['README.md','AGENTS.md','project-status.json','MANIFEST.sha256','docs/EXPORTS_DEFAUT_COURANT_R5_2026_10_13.md',
 'docs/ROADMAP_ACTIVE.md','docs/HANDOFF_GROK.md','docs/BILAN_ET_ROADMAP_FIREPRO_HOUDINI_2026_10_12.md',
 'scripts/run-native-alpha-source-export-matrix.mjs','scripts/run-native-alpha-guided-export-matrix.mjs',
 'scripts/run-alpha-source-export-qa-electron.mjs','scripts/run-alpha-guided-export-qa-electron.mjs',
 'scripts/review-alpha-native-source-exports.mjs','scripts/review-alpha-native-guided-exports.mjs',
 'scripts/review-native-alpha-source-export-matrix.mjs','scripts/review-native-alpha-guided-export-matrix.mjs',
 'scripts/run-png-sequence-consumer-browser.mjs','scripts/archive-native-current-default-exports.mjs'])await copy(resolve(path),join('snapshot',path));
files.sort((a,b)=>a.path.localeCompare(b.path,'en'));for(const file of files)assert.equal(sha256(await readFile(join(destination,file.path))),file.sha256);
const index={method:'current-default-native-exports-evidence-v1',generatedAt:new Date().toISOString(),status:'pass-scoped',
 buildId:manifest.identity.buildId,sourceSha256:manifest.source.value,outputsSha256:manifest.outputs.value,nativeCases:35,nativeCompletedDownloads:315,nativeSequencePng:1440,
 freshNativeCases:35,reusedNativeCases:0,sceneSchema:9,configurationSchema:1,bundleVersion:2,emissionReconstruction:false,
 runtimeReference:{folder:relative(root,reference),index:'INDEX.json',indexSha256:sha256(referenceBytes),filesVerified:referenceIndex.files.length,runtimeAndOutputsVerified:true},
 standalonePackage:false,snapshotBeforeFinalArchiveReceipt:true,windowsNvidia:false,files};
const data=JSON.stringify(index,null,2)+'\n';await writeFile(join(destination,'INDEX.json'),data);
const receipt={status:'pass',folder:relative(root,destination),indexSha256:sha256(data),filesVerified:files.length,runtimeReferenceFilesVerified:referenceIndex.files.length,
 buildId:manifest.identity.buildId,sourceSha256:manifest.source.value,nativeCases:35,nativeCompletedDownloads:315,nativeSequencePng:1440,standalonePackage:false};
await writeFile(join(base,'operations/archive-result.json'),JSON.stringify(receipt,null,2)+'\n');console.log('[current-native-exports-archive]',JSON.stringify(receipt));
