import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, writeFile, copyFile, lstat } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { sha256, fingerprintRuntimeSource, verifyBuildManifest } from './build-provenance/identity.mjs';
const root=process.cwd(),base=resolve('artifacts/native-option-motion-2026-10-13'),destination=join(base,'evidence-scoped-r1');
assert.equal(await lstat(destination).then(()=>true,()=>false),false);
const json=async p=>JSON.parse(await readFile(p,'utf8')),m=await json(resolve('dist/flame-lab-build.json'));
await verifyBuildManifest(root,resolve('dist'),m.recipe);assert.equal(m.identity.buildId,'ace9d2ca63cdf232077475907c9fc409163116d604020b2b0f96f7989011287d');
for(const name of ['before-wait.json','transport-build-wait.json','campaign-r2-wait.json','readers-wait.json','video-index-r2-wait.json','video-reader-wait.json','final-checks-wait.json'])assert.equal((await json(join(base,'operations',name))).exitCode,0,name);
for(const name of ['pilot-r1-wait.json','campaign-wait.json','transport-reader-wait.json','video-index-wait.json'])assert.equal((await json(join(base,'operations',name))).exitCode,1,name);
const layout=await json(join(base,'transport-layout-r2/review.json')),motion=await json(join(base,'campaign-r2/review.json')),video=await json(join(base,'video-review-r2/review.json'));
assert.equal(layout.status,'pass-scoped');assert.equal(layout.images,32);assert.equal(motion.status,'pass-receipts-only');assert.equal(motion.imageCount,72);assert.equal(motion.pairCount,36);
assert.equal(video.status,'pass-derived-only');assert.equal(video.derivedPng,96);assert.equal(video.sampledFrames,1970);
for(const review of [layout,motion,video]){
 assert.equal(review.buildId,m.identity.buildId);assert.equal(review.sourceSha256,m.source.value);assert.equal(review.outputsSha256,m.outputs.value);
 for(const r of review.receipts)assert.equal(sha256(await readFile(resolve(r.path))),r.sha256,r.path);
}
const status=await json(resolve('project-status.json'));assert.equal(status.currentRuntimeBuildEvidence,'validation.transportHeaderBuild20261013');
assert.equal(status.validation.transportHeaderBuild20261013.nativeDefaultPerformanceMatrixQualified,false);
const files=[];await mkdir(destination);
async function copy(source,path){const info=await lstat(source);assert(!info.isSymbolicLink());
 if(info.isDirectory()){for(const name of(await readdir(source)).sort()){
  if(path==='operations'&&['archive-wait.json','archive-result.json'].includes(name))continue;
  await copy(join(source,name),join(path,name));}return;}
 assert(info.isFile());const b=await readFile(source),target=join(destination,path);await mkdir(dirname(target),{recursive:true});await copyFile(source,target);
 assert.equal(sha256(await readFile(target)),sha256(b));files.push({path,bytes:b.length,sha256:sha256(b)});
}
for(const target of m.source.targets)await copy(resolve(target),join('runtime',target));await copy(resolve('dist'),'dist');
assert.equal((await fingerprintRuntimeSource(join(destination,'runtime'))).value,m.source.value);await verifyBuildManifest(join(destination,'runtime'),join(destination,'dist'),m.recipe);
for(const name of ['campaign-r2','transport-layout-r2','video-review-r2'])await copy(join(base,name),join('accepted-receipts',name));
for(const name of ['pilot-r1','campaign-r1','transport-layout-r1','video-review'])await copy(join(base,name),join('prior-observations',name));
await copy(join(base,'operations'),'operations');
for(const path of ['README.md','AGENTS.md','project-status.json','MANIFEST.sha256','docs/ROADMAP_ACTIVE.md','docs/HANDOFF_GROK.md',
 'docs/BILAN_ET_ROADMAP_FIREPRO_HOUDINI_2026_10_12.md','docs/MOUVEMENT_OPTIONS_ET_BARRE_STABLE_R1_R0A_2026_10_13.md','docs/EXECUTION_ROADMAP_IA_2026_10_10.md',
 'scripts/run-native-option-motion.mjs','scripts/review-native-option-motion.mjs','scripts/run-native-transport-layout.mjs','scripts/review-native-transport-layout.mjs',
 'scripts/index-native-motion-videos.mjs','scripts/index-native-motion-videos.py','scripts/review-native-motion-video-index.mjs','scripts/lib/native-source-session.mjs','scripts/archive-native-option-motion.mjs'])await copy(resolve(path),join('documents-and-protocols',path));
files.sort((a,b)=>a.path.localeCompare(b.path,'en'));for(const f of files)assert.equal(sha256(await readFile(join(destination,f.path))),f.sha256);
const index={method:'native-stable-transport-and-motion-evidence-v1',status:'pass-scoped',generatedAt:new Date().toISOString(),buildId:m.identity.buildId,sourceSha256:m.source.value,outputsSha256:m.outputs.value,
 nativeLayoutStates:32,nativePng:72,nativeAaPairs:36,nativeVideos:4,continuousCycles:12,cpuTraceSamples:2055,sampledVideoFrames:1970,derivedVideoPng:96,
 videoRetimed:false,videoReencoded:false,normalSpeedVisualApproval:false,performanceBaseline:false,windowsNvidia:false,standalonePackage:false,snapshotBeforeFinalArchiveReceipt:true,files};
const data=JSON.stringify(index,null,2)+'\n';await writeFile(join(destination,'INDEX.json'),data);
const receipt={status:'pass-scoped',folder:'artifacts/native-option-motion-2026-10-13/evidence-scoped-r1',indexSha256:sha256(data),filesVerified:files.length,buildId:m.identity.buildId,sourceSha256:m.source.value,outputsSha256:m.outputs.value,
 nativePng:72,nativeAaPairs:36,continuousCycles:12,nativeLayoutStates:32,normalSpeedVisualApproval:false,performanceBaseline:false};
await writeFile(join(base,'operations/archive-result.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt));
