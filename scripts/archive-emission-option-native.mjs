import assert from 'node:assert/strict';
import { mkdir,readdir,readFile,copyFile,writeFile,lstat } from 'node:fs/promises';
import { join,resolve,dirname } from 'node:path';
import { verifyBuildManifest,fingerprintRuntimeSource,sha256 } from './build-provenance/identity.mjs';
const root=process.cwd(),base=resolve('artifacts/emission-option-native-2026-10-12'),destination=join(base,'evidence-qualified-r1');
assert.equal(await lstat(destination).then(()=>true,()=>false),false,'Archive already exists');
const manifest=JSON.parse(await readFile('dist/flame-lab-build.json','utf8'));await verifyBuildManifest(root,resolve('dist'),manifest.recipe);
const native=JSON.parse(await readFile(join(base,'campaign-r3/review.json'),'utf8')),cost=JSON.parse(await readFile(join(base,'cost-r1/review.json'),'utf8'));
const narrow=JSON.parse(await readFile(join(base,'narrow-r1/report.json'),'utf8'));
assert.equal(native.status,'pass');assert.equal(native.cells.length,14);assert.equal(native.pngCount,168);assert.equal(native.pairs,84);
assert.equal(cost.status,'pass-measured-no-promotion');assert.equal(cost.windowCount,24);assert.equal(cost.rounds,4);assert.equal(narrow.status,'pass');
for(const report of [native,cost,narrow]){assert.equal(report.buildId,manifest.identity.buildId);assert.equal(report.sourceSha256,manifest.source.value);}
assert.equal(native.readerSha256,sha256(await readFile('scripts/review-emission-option-native.mjs')));
assert.equal(cost.readerSha256,sha256(await readFile('scripts/review-emission-option-native-cost.mjs')));
await mkdir(destination,{recursive:true});const records=[];
async function copy(source,path){
  const stat=await lstat(source);assert(!stat.isSymbolicLink());
  if(stat.isDirectory()){for(const name of (await readdir(source)).sort())await copy(join(source,name),join(path,name));return;}
  assert(stat.isFile());const data=await readFile(source),target=join(destination,path);await mkdir(dirname(target),{recursive:true});await copyFile(source,target);
  assert.equal(sha256(await readFile(target)),sha256(data));records.push({path,bytes:data.length,sha256:sha256(data)});
}
for(const target of manifest.source.targets)await copy(resolve(target),join('runtime',target));await copy(resolve('dist'),'dist');
for(const name of (await readdir(base)).sort())if(name!=='evidence-qualified-r1')await copy(join(base,name),join('native-evidence',name));
for(const path of ['README.md','AGENTS.md','project-status.json','MANIFEST.sha256',
 'docs/QUALIFICATION_NATIVE_LISSAGE_EMISSION_R2_2026_10_12.md','docs/OPTION_LISSAGE_EMISSION_R2_2026_10_12.md',
 'docs/BILAN_ET_ROADMAP_FIREPRO_HOUDINI_2026_10_12.md','docs/ROADMAP_ACTIVE.md','docs/HANDOFF_GROK.md',
 'scripts/run-emission-option-native.mjs','scripts/run-emission-option-native-cost.mjs','scripts/run-emission-option-native-narrow.mjs',
 'scripts/review-emission-option-native.mjs','scripts/review-emission-option-native-cost.mjs','scripts/archive-emission-option-native.mjs',
 'scripts/test-look-collision-readiness.mjs','scripts/test-look-comparison-capture.mjs'])await copy(resolve(path),join('protocol',path));
assert.equal((await fingerprintRuntimeSource(join(destination,'runtime'))).value,manifest.source.value);
await verifyBuildManifest(join(destination,'runtime'),join(destination,'dist'),manifest.recipe);
records.sort((a,b)=>a.path.localeCompare(b.path,'en'));for(const record of records)assert.equal(sha256(await readFile(join(destination,record.path))),record.sha256);
const index={method:'flame-lab-native-emission-option-evidence-v1',generatedAt:new Date().toISOString(),status:'pass-scoped',buildId:manifest.identity.buildId,
 sourceSha256:manifest.source.value,outputsSha256:manifest.outputs.value,nativeCells:14,receivedPng:168,aaPairs:84,costWindows:24,exactRafIntervals:cost.intervalCount,
 costDefaultPromotion:false,defaultEnabled:false,standalonePackage:false,snapshotBeforeFinalReceipt:true,
 priorGpuEvidenceArchive:'artifacts/emission-reconstruction-option-2026-10-12/evidence-qualified-r1',windowsNvidiaGateSatisfied:false,files:records};
const data=JSON.stringify(index,null,2)+'\n';await writeFile(join(destination,'INDEX.json'),data);
const receipt={status:'pass',folder:'artifacts/emission-option-native-2026-10-12/evidence-qualified-r1',indexSha256:sha256(data),filesVerified:records.length,
 buildId:manifest.identity.buildId,sourceSha256:manifest.source.value,runtimeAndOutputsVerified:true,standalonePackage:false};
await writeFile(join(base,'operations/archive-result.json'),JSON.stringify(receipt,null,2)+'\n');console.log('[native-emission-archive]',JSON.stringify(receipt));
