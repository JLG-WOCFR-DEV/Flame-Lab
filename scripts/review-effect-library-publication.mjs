/** Publication changes media, hence the full runtime hash; code and source assets must stay exact. */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile, readdir, lstat, copyFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { EFFECT_LIBRARY } from '../src/workbench/effectLibrary.ts';
import { EFFECT_RECIPE_FRAMING } from '../src/workbench/effectRecipeFraming.ts';
import { RUNTIME_FINGERPRINT_TARGETS, canonicalJson, fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';
const root=process.cwd(),out=resolve(process.env.FLAME_QA_OUTPUT??'artifacts/plan-codex-2026-10-16/3.3/release');await mkdir(out,{recursive:true});
const json=async p=>JSON.parse(await readFile(p,'utf8'));
const onlyArg=process.argv.find(arg=>arg.startsWith('--only=')),onlyIds=onlyArg?onlyArg.slice(7).split(','):null;
const refreshed=EFFECT_LIBRARY.filter(e=>onlyIds?onlyIds.includes(e.id):e.id!=='bougie');
if(onlyIds){assert(refreshed.length>0);assert.deepEqual(refreshed.map(e=>e.id).toSorted(),onlyIds.toSorted());assert(!onlyIds.includes('bougie'),'The accepted Candle receipt is retained.');}
const refreshedIds=new Set(refreshed.map(e=>e.id));
const media=['sidecar.json',...EFFECT_LIBRARY.flatMap(e=>[`${e.id}.webp`,`${e.id}-atlas.webp`]),'README.md'];
async function files(){const rows=[];async function visit(path){const stat=await lstat(resolve(root,path));assert(!stat.isSymbolicLink());if(stat.isDirectory()){for(const e of(await readdir(resolve(root,path))).sort())await visit(`${path}/${e}`);}else{const bytes=await readFile(resolve(root,path));rows.push({path,bytes:bytes.length,sha256:sha256(bytes)});}}for(const path of RUNTIME_FINGERPRINT_TARGETS)await visit(path);return rows.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);}
if(process.argv[2]==='--snapshot'){
  const source=await fingerprintRuntimeSource(root),rows=await files();assert.equal(sha256(canonicalJson(rows)),source.value);
  const before=join(out,'public-before');await mkdir(before,{recursive:true});for(const f of media)await copyFile(join(root,'public/effect-library',f),join(before,f));
  await writeFile(join(out,'source-before.json'),JSON.stringify({source,files:rows},null,2)+'\n');console.log(JSON.stringify({result:'SNAPSHOT',sourceSha256:source.value}));
}else{
  assert.equal(process.argv[2],'--verify');const shoot=resolve(process.argv[3]),staging=join(shoot,'optimized');
  const before=await json(join(out,'source-before.json')),source=await fingerprintRuntimeSource(root),after=await files();assert.equal(sha256(canonicalJson(after)),source.value);
  assert.deepEqual(after.map(f=>f.path),before.files.map(f=>f.path));
  const allowed=new Set(['public/effect-library/sidecar.json','public/effect-library/README.md',...refreshed.flatMap(e=>[`public/effect-library/${e.id}.webp`,`public/effect-library/${e.id}-atlas.webp`])]);
  const changed=[];for(let i=0;i<after.length;i++)if(after[i].sha256!==before.files[i].sha256){assert(allowed.has(after[i].path),`Unexpected runtime change: ${after[i].path}`);changed.push(after[i].path);}
  const sidecar=await json(join(staging,'sidecar.json')),old=await json(join(out,'public-before/sidecar.json'));
  assert.equal(sidecar.latestCaptureBuild.identity.sourceSha256,before.source.value);assert.notEqual(source.value,before.source.value);
  for(const e of EFFECT_LIBRARY.filter(e=>!refreshedIds.has(e.id))){
    assert.deepEqual(sidecar.entries.find(p=>p.id===e.id),old.entries.find(p=>p.id===e.id));
    for(const suffix of['.webp','-atlas.webp'])assert.deepEqual(await readFile(join(root,'public/effect-library',e.id+suffix)),await readFile(join(out,'public-before',e.id+suffix)));
  }
  const native=await json(join(out,'native/report.json')),legacy=await json(join(out,'legacy/report.json'));
  for(const r of[native,legacy]){assert.equal(r.result,'PASS');assert.deepEqual(r.errors,[]);assert.equal(r.source.value,source.value);assert.equal(r.sourceAfter.value,source.value);}
  assert.equal(native.recipes.length,7);assert.equal(legacy.legacy.length,6);for(const c of legacy.legacy){assert(c.aa.pixels.identical);assert.equal(c.aa.hashA,c.expected);}
  assert.equal(native.economyCard.id,'foyer');assert.equal(native.economyCard.bloomPass,false);assert.equal(native.economyCard.hasPass,false);assert.equal(native.economyCard.denoise,false);
  let bytes=0;
  for(const e of EFFECT_LIBRARY){
    const n=native.recipes.find(n=>n.id===e.id),p=sidecar.entries.find(p=>p.id===e.id);assert(n&&p);assert(n.nativeImport);if(e.id!=='bougie')assert(n.history);
    const dir=join(out,'native',e.id),configBytes=await readFile(join(dir,'flame-lab.config.json')),config=JSON.parse(configBytes),bundle=await readFile(join(dir,'scene.flame-scene'));
    assert.equal(config.schemaVersion,1);assert.equal(config.bundle.schemaVersion,2);assert.equal(bundle.readUInt32LE(8),2);assert.equal(sha256(bundle),config.bundle.sha256);assert.equal(sha256(bundle),n.bundleSha256);assert.equal(sha256(configBytes),n.jsonSha256);
    const header=JSON.parse(bundle.subarray(16,16+bundle.readUInt32LE(12)).toString('utf8'));
    if(refreshedIds.has(e.id)){
      assert.equal(p.captureBuild.identity.buildId,sidecar.latestCaptureBuild.identity.buildId);assert.equal(p.recipeSource.id,`effect-${e.id}-v1`);
      assert.equal(p.recipeSource.kind,EFFECT_RECIPE_FRAMING[e.id]?.reference?'imported':'ground-flame');assert.deepEqual(p.recipeSource.transform,header.scene.emitters[0].transform);
      for(const k of['temperature','smokeDensity','surfaceEmissionRate'])assert.equal(p.recipeSource.settings[k],n.controls[k]);
    }
    assert.equal(p.frames.length,48);assert.equal(p.atlas.distinctFrames,48);
    for(const [name,info]of [[`${e.id}.webp`,p],[`${e.id}-atlas.webp`,p.atlas]]){const b=await readFile(join(root,'public/effect-library',name));assert.equal(b.length,info.byteLength);assert.equal(sha256(b),info.sha256);bytes+=b.length;if(refreshedIds.has(e.id)){assert.deepEqual(b,await readFile(join(staging,name)));assert(changed.includes(`public/effect-library/${name}`));}}
  }
  assert.deepEqual(await readFile(join(root,'public/effect-library/sidecar.json')),await readFile(join(staging,'sidecar.json')));assert.equal(bytes,sidecar.totalByteLength);
  const perf=native.playback;assert(perf.medianFps>=55&&perf.p95<=20||perf.mean<=native.static.mean*1.1);
  const result={result:'PASS',captureBuildId:sidecar.latestCaptureBuild.identity.buildId,captureSourceSha256:before.source.value,publishedSourceSha256:source.value,
    changedPaths:changed,codeAndSourceAssetsUnchanged:true,mediaRefreshed:refreshed.length*2,refreshedIds:[...refreshedIds],untouchedMediaAndReceiptsUnchanged:true,candleMediaAndReceiptUnchanged:true,recipes:7,historyPairs:6,historicalAa:6,bytes,performance:{before:native.static,after:perf,canvas:native.canvas},
    scope:'Published local first-party media, decoded configurations/bundles and native paths; not a global realism, physics or Windows qualification.'};
  await writeFile(join(out,'review.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}
