import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, copyFile, writeFile, lstat } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { verifyBuildManifest, fingerprintRuntimeSource, sha256, canonicalJson } from './build-provenance/identity.mjs';
const root = process.cwd(), base = resolve('artifacts/emission-reconstruction-option-2026-10-12');
const destination = join(base, 'evidence-qualified-r1');
assert.equal(await lstat(destination).then(()=>true,()=>false),false,'Archive already exists');
const manifest = JSON.parse(await readFile('dist/flame-lab-build.json','utf8'));
await verifyBuildManifest(root,resolve('dist'),manifest.recipe);
const bootstrap = JSON.parse(await readFile(join(base,'bootstrap-dist/flame-lab-build.json'),'utf8'));
await verifyBuildManifest(join(base,'bootstrap-runtime'),join(base,'bootstrap-dist'),bootstrap.recipe);
const gpuRoot = resolve('output/playwright/emission-reconstruction-option-2026-10-12/gpu-r7');
const gpu = JSON.parse(await readFile(join(gpuRoot,'report.json'),'utf8'));
const review = JSON.parse(await readFile(join(gpuRoot,'review.json'),'utf8'));
assert.equal(gpu.status,'pass');assert.equal(review.status,'pass');
assert.equal(gpu.sourceBefore.value,manifest.source.value);
await mkdir(destination,{recursive:true});
const records = [];
async function copy(source, target) {
  const info = await lstat(source);assert(!info.isSymbolicLink());
  if(info.isDirectory()){for(const name of (await readdir(source)).sort())await copy(join(source,name),join(target,name));return;}
  assert(info.isFile());const bytes=await readFile(source),path=target;
  const to=join(destination,path);await mkdir(dirname(to),{recursive:true});await copyFile(source,to);
  assert.equal(sha256(await readFile(to)),sha256(bytes));records.push({path,bytes:bytes.length,sha256:sha256(bytes)});
}
for(const target of manifest.source.targets)await copy(resolve(target),join('runtime',target));
await copy(resolve('dist'),'dist');
await copy(join(base,'bootstrap-runtime'),'bootstrap/runtime');
await copy(join(base,'bootstrap-dist'),'bootstrap/dist');
await copy(join(base,'before-runtime'),'before-runtime');
await copy(join(base,'operations'),'operations');
await copy(resolve('output/playwright/emission-reconstruction-option-2026-10-12'),'gpu-evidence');
await copy(resolve('artifacts/quality-2026-09-19/photoshoots/2e4d9bc08080d07f'),'native-previews');
for(const file of ['README.md','AGENTS.md','project-status.json','MANIFEST.sha256',
  'docs/OPTION_LISSAGE_EMISSION_R2_2026_10_12.md','docs/BILAN_ET_ROADMAP_FIREPRO_HOUDINI_2026_10_12.md',
  'docs/ROADMAP_ACTIVE.md','docs/SCENE_SERIALIZATION_AND_PROFILE_MIGRATION.md','docs/SCENE_BUNDLE_FORMAT.md',
  'docs/VOLUME3D_RUNTIME.md','docs/HANDOFF_GROK.md',
  'scripts/run-emission-reconstruction-option-browser.mjs','scripts/review-emission-reconstruction-option.mjs',
  'scripts/archive-emission-reconstruction-option.mjs','scripts/fixtures/emission-option-tsl.mjs',
  'scripts/fixtures/jet-temperature-reconstruction-probes.mjs','scripts/fixtures/jet-ray-offset-probes.mjs',
  'scripts/fixtures/source-look-calibration-probes.mjs','scripts/fixtures/flame-field-gpu.html'])await copy(resolve(file),join('protocol',file));
for(const reference of review.historicalExactPngMatches)await copy(resolve(reference.prior),join('historical-reference-pngs',reference.quality+'-'+reference.mode+'.png'));
for(const name of await readdir(join(base,'before-runtime/scripts'))) {
  const target=join('protocol/scripts',name);
  if(!records.some(r=>r.path===target))await copy(resolve('scripts',name),target);
}
await copy(resolve('output/playwright/jet-preclassified-emission-2026-10-12/capture-full-r1/report.json'),'historical-reference-report.json');
assert.equal((await fingerprintRuntimeSource(join(destination,'runtime'))).value,manifest.source.value);
await verifyBuildManifest(join(destination,'runtime'),join(destination,'dist'),manifest.recipe);
await verifyBuildManifest(join(destination,'bootstrap/runtime'),join(destination,'bootstrap/dist'),bootstrap.recipe);
records.sort((a,b)=>a.path.localeCompare(b.path,'en'));
for(const record of records)assert.equal(sha256(await readFile(join(destination,record.path))),record.sha256);
const index={method:'flame-lab-emission-reconstruction-option-evidence-v1',generatedAt:new Date().toISOString(),status:'pass-scoped',
  buildId:manifest.identity.buildId,sourceSha256:manifest.source.value,bootstrapBuildId:bootstrap.identity.buildId,
  defaultEnabled:false,nativeOptionQualified:false,nativeCostQualified:false,windowsNvidiaGateSatisfied:false,
  standalonePackage:false,snapshotBeforeFinalReceipt:true,files:records};
const bytes=JSON.stringify(index,null,2)+'\n';await writeFile(join(destination,'INDEX.json'),bytes);
const receipt={status:'pass',folder:'artifacts/emission-reconstruction-option-2026-10-12/evidence-qualified-r1',
  indexSha256:sha256(bytes),filesVerified:records.length,sourceSha256:manifest.source.value,buildId:manifest.identity.buildId,
  currentAndBootstrapRuntimeAndOutputsVerified:true,standalonePackage:false};
await writeFile(join(base,'operations/archive-result.json'),JSON.stringify(receipt,null,2)+'\n');console.log('[emission-option-archive]',canonicalJson(receipt));
