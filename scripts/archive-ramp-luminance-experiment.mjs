import assert from 'node:assert/strict';
import { mkdir,readdir,readFile,writeFile,copyFile,lstat } from 'node:fs/promises';
import { join,dirname,resolve } from 'node:path';
import { sha256,fingerprintRuntimeSource,verifyBuildManifest } from './build-provenance/identity.mjs';
const root=process.cwd(),base=resolve('artifacts/native-ramp-luminance-2026-10-13'),dest=join(base,'evidence-scoped-r1');
assert.equal(await lstat(dest).then(()=>true,()=>false),false,'Archive already exists');
const json=async p=>JSON.parse(await readFile(p,'utf8'));
for(const name of ['before-wait.json','contracts-wait.json','pilot-wait.json','pilot-r2-wait.json','reader-wait.json','visual-wait.json','final-checks-wait.json'])assert.equal((await json(join(base,'operations',name))).exitCode,0,name);
assert.equal((await json(join(base,'operations/red-wait.json'))).exitCode,1);
const m=await json(resolve('dist/flame-lab-build.json'));await verifyBuildManifest(root,resolve('dist'),m.recipe);
assert.equal(m.identity.buildId,'ace9d2ca63cdf232077475907c9fc409163116d604020b2b0f96f7989011287d');
assert.equal((await fingerprintRuntimeSource(root)).value,m.source.value);
const review=await json(join(base,'review.json'));assert.equal(review.status,'pass-scoped-receipts-look-no-go');
assert.equal(review.png,80);assert.equal(review.aa,40);assert.equal(review.returns,16);assert.equal(review.fieldPairs,14);assert.equal(review.gpuSamples,28);assert.equal(review.sameSevenFieldHashesAcrossPilots,true);
for(const p of review.receipts){const b=await readFile(p.path);assert.equal(b.length,p.bytes);assert.equal(sha256(b),p.sha256,p.path);}
assert.equal(review.readerSha256,sha256(await readFile('scripts/review-ramp-luminance-experiment.mjs')));
const rollback=await json(join(base,'operations/runtime-rollback.json'));assert.equal(rollback.files.length,4);
for(const p of rollback.files)assert.equal(sha256(await readFile(p.path)),p.sha256,p.path);
const visual=await json(join(base,'visual-review/index.json'));assert.equal(visual.sources.length,24);assert.equal(visual.sheets.length,2);
for(const p of [...visual.sources,...visual.sheets])assert.equal(sha256(await readFile(p.path)),p.sha256,p.path);
const status=await json(resolve('project-status.json'));assert.equal(status.currentRuntimeBuildEvidence,'validation.transportHeaderBuild20261013');assert.equal(status.validation.rampLuminanceExperiment20261013.prototypeRemoved,true);
await mkdir(dest);const entries=new Map();
async function copy(source,path){
 const info=await lstat(source);assert(!info.isSymbolicLink(),source);
 if(info.isDirectory()){
  for(const name of (await readdir(source)).sort()){
   if(path==='operations'&&['archive-start.json','archive-wait.json','archive-result.json','archive-logs.json'].includes(name))continue;
   await copy(join(source,name),join(path,name));
  }return;
 }
 assert(info.isFile());const data=await readFile(source),target=join(dest,path);await mkdir(dirname(target),{recursive:true});await copyFile(source,target);
 assert.equal(sha256(await readFile(target)),sha256(data));entries.set(path,{path,bytes:data.length,sha256:sha256(data)});
}
for(const target of m.source.targets)await copy(resolve(target),join('runtime',target));
await copy(resolve('dist'),'dist');await verifyBuildManifest(join(dest,'runtime'),join(dest,'dist'),m.recipe);
assert.equal((await fingerprintRuntimeSource(join(dest,'runtime'))).value,m.source.value);
for(let n=1;n<=2;n++){
 const candidate=join(dest,'candidate-r'+n+'-runtime');await copy(join(dest,'runtime'),'candidate-r'+n+'-runtime');
 for(const p of rollback.files)await copy(join(base,'operations/candidate-r'+n+'-files',p.path),join('candidate-r'+n+'-runtime',p.path));
 const r=await json(join(base,'pilot-r'+n,'report.json'));assert.equal((await fingerprintRuntimeSource(candidate)).value,r.sourceBefore.value);
 for(const p of r.protocol)assert.equal(sha256(await readFile(join(base,'operations/pilot-r'+n+'-protocols',p.path))),p.sha256);
 await copy(join(base,'pilot-r'+n),'campaign-receipts/pilot-r'+n);
}
await copy(join(base,'operations'),'operations');await copy(join(base,'visual-review'),'visual-review');await copy(join(base,'review.json'),'review.json');
for(const path of ['README.md','AGENTS.md','project-status.json','MANIFEST.sha256','docs/ROADMAP_ACTIVE.md','docs/HANDOFF_GROK.md',
 'docs/BILAN_ET_ROADMAP_FIREPRO_HOUDINI_2026_10_12.md','docs/NORMALISATION_LUMINANCE_RAMPE_R2_2026_10_13.md','docs/EXECUTION_ROADMAP_IA_2026_10_10.md',
 'scripts/review-ramp-luminance-experiment.mjs','scripts/index-ramp-luminance-experiment.py','scripts/archive-ramp-luminance-experiment.mjs'])await copy(resolve(path),join('documents-and-protocols',path));
const files=[...entries.values()].sort((a,b)=>a.path.localeCompare(b.path,'en'));for(const f of files)assert.equal(sha256(await readFile(join(dest,f.path))),f.sha256);
const index={method:'ramp-luminance-rejected-prototypes-evidence-v1',status:'pass-scoped-receipts-look-no-go-runtime-restored',generatedAt:new Date().toISOString(),
 restoredBuildId:m.identity.buildId,restoredSourceSha256:m.source.value,restoredOutputsSha256:m.outputs.value,
 candidateSourceSha256:review.pilots.map(p=>p.source),png:80,aaPairs:40,exactReturns:16,fieldHashPairs:14,gpuNumericSamples:28,
 sameSevenFieldHashesAcrossPilots:true,runtimeAndOutputsVerified:true,candidateRuntimeSourcesVerified:true,wholeGpuStateParity:false,
 nativeUi:false,normalSpeedVisualApproval:false,performanceBaseline:false,defaultPromotion:false,windowsNvidia:false,standalonePackage:false,snapshotBeforeFinalArchiveReceipt:true,files};
const data=JSON.stringify(index,null,2)+'\n';await writeFile(join(dest,'INDEX.json'),data);
const receipt={status:index.status,folder:'artifacts/native-ramp-luminance-2026-10-13/evidence-scoped-r1',indexSha256:sha256(data),filesVerified:files.length,
 restoredBuildId:index.restoredBuildId,restoredSourceSha256:index.restoredSourceSha256,candidateSourceSha256:index.candidateSourceSha256,
 candidateRuntimeSourcesVerified:true,png:80,aaPairs:40,exactReturns:16,standalonePackage:false,defaultPromotion:false};
await writeFile(join(base,'operations/archive-result.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt));
