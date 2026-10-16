/** Serial native export campaign. No runtime/build changes and no inferred receipts. */
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {spawn} from 'node:child_process';
import {verifyCurrentDesktopBuild} from './build-provenance/preflight.mjs';
import {sha256,canonicalJson} from './build-provenance/identity.mjs';
const root=process.cwd(),arg=(name,fallback)=>{const i=process.argv.indexOf('--'+name);return i<0?fallback:process.argv[i+1];};
const out=resolve(arg('out','artifacts/native-guided-export-matrix-2026-10-12/campaign-r1'));
const qualities=arg('quality','low,safe,balanced,reference,high').split(','),recipes=arg('scene','nappe,bois,piece').split(',');
assert(qualities.every(q=>['low','safe','balanced','reference','high'].includes(q)));assert(recipes.every(r=>['nappe','bois','piece'].includes(r)));
assert.equal(new Set(qualities).size,qualities.length);assert.equal(new Set(recipes).size,recipes.length);
await mkdir(resolve(out,'..'),{recursive:true});await mkdir(out,{recursive:false});
const build=await verifyCurrentDesktopBuild(root),helperPaths=['scripts/run-native-guided-export-matrix.mjs','scripts/run-png-guided-sequence-qa-electron.mjs','scripts/run-png-sequence-consumer-browser.mjs','scripts/review-native-guided-exports.mjs'];
async function protocol(){const files=[];for(const path of helperPaths)files.push({path,sha256:sha256(await readFile(join(root,path)))});return {files,sha256:sha256(canonicalJson(files))};}
const report={method:'serial-native-guided-export-profile-matrix-v2',startedAt:new Date().toISOString(),buildId:build.identity.buildId,runtimeSourceSha256:build.source.value,outputsSha256:build.outputs.value,sourceBefore:await protocol(),requested:{qualities,guidedScenes:recipes,profileDefaults:true,frameCount:64,sequenceSeconds:32},cases:[],errors:[],scope:{performanceBaseline:false,experimentalCache:false,windowsNvidia:false,portableCheckpoint:false,physicalQualification:false}};
async function run(script,args){await new Promise((done,fail)=>{const child=spawn(process.execPath,['--disable-warning=ExperimentalWarning','--experimental-strip-types',script,...args],{cwd:root,env:process.env,stdio:'inherit'});child.once('error',fail);child.once('exit',(code,signal)=>code===0?done():fail(new Error(script+' failed: '+code+' / '+signal)));});}
try{
 for(const quality of qualities)for(const recipe of recipes){
  const relative='cases/'+quality+'-'+recipe,directory=join(out,relative);console.log('[native-guided-matrix]',quality,recipe);
  await run('scripts/run-png-guided-sequence-qa-electron.mjs',['--out',directory,'--quality',quality,'--profile-defaults','--guided-scene',recipe]);
  await run('scripts/run-png-sequence-consumer-browser.mjs',['--out',directory]);
  await run('scripts/review-native-guided-exports.mjs',[directory,'--build-id',build.identity.buildId,'--runtime-sha',build.source.value,'--outputs-sha',build.outputs.value,'--quality',quality,'--profile-defaults','--guided-scene',recipe]);
  const nativeBytes=await readFile(join(directory,'report.json')),consumerBytes=await readFile(join(directory,'consumer-report.json')),reviewBytes=await readFile(join(directory,'received-review.json')),review=JSON.parse(reviewBytes);assert.equal(review.result,'pass');
  report.cases.push({quality,guidedScene:recipe,path:relative,nativeReportSha256:sha256(nativeBytes),consumerReportSha256:sha256(consumerBytes),receiptReviewSha256:sha256(reviewBytes),downloads:review.receipts.length,sequenceFrames:review.frames.length,grid:JSON.parse(nativeBytes).before.grid});
  await writeFile(join(out,'progress.json'),JSON.stringify({...report,sourceAfter:await protocol(),completedCases:report.cases.length,status:'running'},null,2)+'\n');
 }
 const after=await verifyCurrentDesktopBuild(root);assert.deepEqual(after.identity,build.identity);assert.equal(after.outputs.value,build.outputs.value);
}catch(e){report.errors.push(e.stack||String(e));}
finally{report.sourceAfter=await protocol();if(report.sourceAfter.sha256!==report.sourceBefore.sha256)report.errors.push('QA protocol changed during matrix');report.completedAt=new Date().toISOString();report.status=report.errors.length?'fail':'pass';await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log('[native-guided-matrix]',report.status,report.cases.length,'cases',out);process.exitCode=report.status==='pass'?0:1;
