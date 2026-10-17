import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { EFFECT_LIBRARY } from '../src/workbench/effectLibrary.ts';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';

const root=process.cwd(),out=resolve('artifacts/plan-codex-2026-10-16/3.3');
const shoot=resolve(process.argv[2]);
const json=async path=>JSON.parse(await readFile(path,'utf8'));
const native=await json(join(out,'native-final/report.json')),legacy=await json(join(out,'legacy-final/report.json'));
assert.equal(native.result,'PASS');assert.deepEqual(native.errors,[]);
assert.equal(native.recipes.length,7);assert.equal(legacy.result,'PASS');assert.deepEqual(legacy.errors,[]);assert.equal(legacy.legacy.length,6);
const source=await fingerprintRuntimeSource(root);assert.equal(source.value,native.source.value);assert.equal(source.value,native.sourceAfter.value);
const sidecar=await json(join(shoot,'optimized/sidecar.json'));
assert.equal(sidecar.latestCaptureBuild.identity.sourceSha256,source.value);
let publicFiles=0,stagedFiles=0;
for(const file of ['sidecar.json',...EFFECT_LIBRARY.flatMap(e=>[`${e.id}.webp`,`${e.id}-atlas.webp`])]){
  assert.deepEqual(await readFile(join(root,'public/effect-library',file)),await readFile(join(out,'before',file)),`Public media must remain unchanged: ${file}`);publicFiles++;
}
for(const entry of EFFECT_LIBRARY){
  const receipt=native.recipes.find(r=>r.id===entry.id),folder=join(out,'native-final',entry.id);
  assert(receipt);const configBytes=await readFile(join(folder,'flame-lab.config.json')),config=JSON.parse(configBytes),bundle=await readFile(join(folder,'scene.flame-scene'));
  assert.equal(sha256(configBytes),receipt.jsonSha256);assert.equal(sha256(bundle),receipt.bundleSha256);
  assert.equal(sha256(bundle),config.bundle.sha256);assert.equal(config.bundle.bytes,bundle.length);
  assert.equal(config.schemaVersion,1);assert.equal(config.bundle.schemaVersion,2);assert.equal(bundle.readUInt32LE(8),2);
  assert.equal(receipt.nativeImport,true);if(entry.id!=='bougie')assert.equal(receipt.history,true);
  if(entry.id==='bougie')continue;
  const capture=sidecar.entries.find(e=>e.id===entry.id);
  assert.equal(capture.captureBuild.identity.buildId,sidecar.latestCaptureBuild.identity.buildId);
  assert.equal(capture.recipeSource.id,`effect-${entry.id}-v1`);assert(capture.recipeSource.selectedPrimitiveIds.length>0);
  for(const key of ['temperature','smokeDensity','surfaceEmissionRate'])assert.equal(capture.recipeSource.settings[key],receipt.controls[key]);
  assert.equal(capture.frames.length,48);assert.equal(capture.atlas.distinctFrames,48);
  for(const [file,expected]of [[`${entry.id}.webp`,capture],[`${entry.id}-atlas.webp`,capture.atlas]]){
    const bytes=await readFile(join(shoot,'optimized',file));assert.equal(bytes.length,expected.byteLength);assert.equal(sha256(bytes),expected.sha256);stagedFiles++;
  }
}
for(const take of legacy.legacy){assert(take.aa.pixels.identical);assert.equal(take.aa.hashA,take.expected);}
const review={result:'PASS',scope:'Recipe loading, real exports/readers/imports, command-palette history and staged media receipts; visual promotion NO_GO.',
  sourceSha256:source.value,buildId:sidecar.latestCaptureBuild.identity.buildId,publicFilesUnchanged:publicFiles,stagedMedia:stagedFiles,
  recipes:7,historyPairs:6,historicalAa:6,performance:{static:native.static,playback:native.playback,canvas:native.canvas},
  reports:{native:sha256(await readFile(join(out,'native-final/report.json'))),legacy:sha256(await readFile(join(out,'legacy-final/report.json')))}};
await writeFile(join(out,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify(review));
