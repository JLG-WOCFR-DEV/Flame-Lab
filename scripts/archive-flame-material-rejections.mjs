import assert from 'node:assert/strict';
import {mkdir,readdir,readFile,writeFile,copyFile,lstat} from 'node:fs/promises';
import {join,dirname,resolve} from 'node:path';
import {sha256,fingerprintRuntimeSource,verifyBuildManifest} from './build-provenance/identity.mjs';
const root=process.cwd(),base=resolve('artifacts/flame-material-rejections-2026-10-13'),dest=join(base,'evidence-scoped-r1');
const json=async p=>JSON.parse(await readFile(p,'utf8'));
assert.equal(await lstat(dest).then(()=>true,()=>false),false,'Archive already exists');
assert.equal((await json(join(base,'operations/final-checks-wait.json'))).exitCode,0);
const m=await json(resolve('dist/flame-lab-build.json'));await verifyBuildManifest(root,resolve('dist'),m.recipe);
assert.equal(m.identity.buildId,'ace9d2ca63cdf232077475907c9fc409163116d604020b2b0f96f7989011287d');
assert.equal((await fingerprintRuntimeSource(root)).value,m.source.value);
const studies=[{name:'lifetime-radiance',reader:'scripts/review-lifetime-radiance-pilot.mjs',runs:['pilot-r1'],png:24,aaPairs:12,returns:4,numeric:332},
 {name:'flame-palette-coordinate',reader:'scripts/review-flame-palette-coordinate.mjs',runs:['pilot-r1','campaign-r1'],png:240,aaPairs:120,returns:40,numeric:432}];
for(const s of studies){s.base=resolve('artifacts/'+s.name+'-2026-10-13');s.review=await json(join(s.base,'review.json'));
 assert.equal(s.review.png,s.png);assert.equal(s.review.aaPairs,s.aaPairs);assert.equal(s.review.returns,s.returns);
 assert.equal(s.review.numeric??s.review.gpuNumericCases,s.numeric);assert.equal(s.review.readerSha256,sha256(await readFile(s.reader)));
 for(const p of s.review.receipts){const data=await readFile(p.path);assert.equal(data.length,p.bytes);assert.equal(sha256(data),p.sha256,p.path);}
 for(const wait of ['before','contracts','pilot','reader',...(s.runs.length>1?['campaign','visual']:[])])assert.equal((await json(join(s.base,'operations/'+wait+'-wait.json'))).exitCode,0);
 s.rollback=await json(join(s.base,'operations/runtime-rollback.json'));assert.equal(s.rollback.files.length,4);
 for(const p of s.rollback.files)assert.equal(sha256(await readFile(p.path)),p.sha256,p.path);
 for(const run of s.runs){const report=await json(join(s.base,run,'report.json'));assert.equal(report.sourceBefore.value,s.review.sourceSha256);
  for(const p of report.protocol)assert.equal(sha256(await readFile(join(s.base,'operations/protocol-r1',p.path))),p.sha256,p.path);}
}
const visual=await json(resolve('artifacts/flame-palette-coordinate-2026-10-13/visual-review/index.json'));
assert.equal(visual.sources.length,54);assert.equal(visual.sheets.length,6);
for(const p of [...visual.sources,...visual.sheets])assert.equal(sha256(await readFile(p.path)),p.sha256,p.path);
await mkdir(dest);const entries=new Map();
async function copy(source,path){const info=await lstat(source);assert(!info.isSymbolicLink(),source);
 if(info.isDirectory()){for(const name of (await readdir(source)).sort())await copy(join(source,name),join(path,name));return;}
 assert(info.isFile());const data=await readFile(source),target=join(dest,path);await mkdir(dirname(target),{recursive:true});await copyFile(source,target);
 assert.equal(sha256(await readFile(target)),sha256(data));entries.set(path,{path,bytes:data.length,sha256:sha256(data)});}
for(const target of m.source.targets)await copy(resolve(target),join('runtime',target));await copy(resolve('dist'),'dist');
await verifyBuildManifest(join(dest,'runtime'),join(dest,'dist'),m.recipe);
for(const s of studies){const target='candidate-'+s.name+'-runtime';await copy(join(dest,'runtime'),target);
 for(const p of s.rollback.files)await copy(join(s.base,'operations/candidate-files',p.path),join(target,p.path));
 assert.equal((await fingerprintRuntimeSource(join(dest,target))).value,s.review.sourceSha256);
 await copy(s.base,join('studies',s.name));}
for(const path of ['README.md','AGENTS.md','project-status.json','MANIFEST.sha256','docs/ROADMAP_ACTIVE.md','docs/HANDOFF_GROK.md',
 'docs/BILAN_ET_ROADMAP_FIREPRO_HOUDINI_2026_10_12.md','docs/RADIANCE_REFERENCE_DUREE_VIE_R2_2026_10_13.md','docs/COORDONNEE_PALETTE_FLAMME_R2_2026_10_13.md',
 'docs/EXECUTION_ROADMAP_IA_2026_10_10.md',...studies.map(s=>s.reader),'scripts/index-flame-palette-coordinate.py','scripts/archive-flame-material-rejections.mjs'])await copy(resolve(path),join('documents-and-protocols',path));
await copy(join(base,'operations'),'operations');
const files=[...entries.values()].sort((a,b)=>a.path.localeCompare(b.path,'en'));for(const f of files)assert.equal(sha256(await readFile(join(dest,f.path))),f.sha256);
const index={method:'rejected-flame-material-prototypes-evidence-v1',status:'pass-scoped-look-not-retained-runtime-restored',generatedAt:new Date().toISOString(),
 restoredBuildId:m.identity.buildId,restoredSourceSha256:m.source.value,restoredOutputsSha256:m.outputs.value,
 candidates:studies.map(s=>({name:s.name,sourceSha256:s.review.sourceSha256,png:s.png,aaPairs:s.aaPairs,returns:s.returns,numeric:s.numeric})),
 runtimeAndOutputsVerified:true,candidateRuntimeSourcesVerified:true,wholeGpuStateParity:false,nativeUi:false,normalSpeedVisualApproval:false,
 performanceBaseline:false,defaultPromotion:false,windowsNvidia:false,standalonePackage:false,snapshotBeforeFinalArchiveReceipt:true,files};
const data=JSON.stringify(index,null,2)+'\n';await writeFile(join(dest,'INDEX.json'),data);
const receipt={status:index.status,folder:'artifacts/flame-material-rejections-2026-10-13/evidence-scoped-r1',indexSha256:sha256(data),filesVerified:files.length,
 restoredBuildId:index.restoredBuildId,restoredSourceSha256:index.restoredSourceSha256,candidateRuntimeSourcesVerified:true,candidates:index.candidates,standalonePackage:false,defaultPromotion:false};
await writeFile(join(base,'operations/archive-result.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt));
