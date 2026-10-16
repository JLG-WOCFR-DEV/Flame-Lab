import {nativeIntegrationQualification,nativeIntegrationArguments,NATIVE_INTEGRATION_PROTOCOL} from './native-integration-qualification.mjs';
const qualification=nativeIntegrationQualification();
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fingerprintRuntimeSource,fingerprintBuildOutputs,canonicalJson,sha256} from './build-provenance/identity.mjs';

const root=process.cwd();
const arg=(key,fallback)=>{const i=process.argv.indexOf('--'+key);return i<0?fallback:process.argv[i+1];};
const out=resolve(arg('out','output/playwright/native-alpha-integration-2026-10-12/compiled-full-r1'));
const profiles=arg('quality','low,safe,balanced,reference,high').split(',');
const recipes=['animated-jet','vortex','impulse','blown-smoke','nappe','bois','piece'];
const compiledDirectory=qualification.compiledDirectory;
assert(profiles.length===new Set(profiles).size);
assert(profiles.every(q=>['low','safe','balanced','reference','high'].includes(q)));
await mkdir(dirname(out),{recursive:true});await mkdir(out,{recursive:false});
const inputFor=(quality,recipe)=>join(['nappe','bois','piece'].includes(recipe)
  ?qualification.guidedRoot
  :qualification.sourceRoot,quality+'-'+recipe);
async function fingerprint(){
  const runtime=await fingerprintRuntimeSource(root),compiled=await fingerprintBuildOutputs(resolve(compiledDirectory)),files=[];
  assert.equal(runtime.value,qualification.runtime);
  for(const path of [NATIVE_INTEGRATION_PROTOCOL,'scripts/run-native-alpha-compiled-matrix.mjs','scripts/review-native-alpha-compiled-matrix.mjs','scripts/run-native-alpha-integration-example-browser.mjs','scripts/review-native-alpha-integration-example.mjs','scripts/integration-example-alpha.vite.mjs','examples/threejs-integration/index.html','examples/threejs-integration/main.js',
    ...profiles.flatMap(q=>recipes.flatMap(k=>['report.json','flame-lab.config.json','scene.flame-scene'].map(n=>join(inputFor(q,k),n))))])
    files.push({path,sha256:sha256(await readFile(path))});
  return {runtime,compiled,files,value:sha256(canonicalJson({runtime,compiled,files}))};
}
const report={method:'serial-received-native-alpha-compiled-consumer-matrix-v1',startedAt:new Date().toISOString(),profiles,recipes,compiledDirectory,sourceBefore:await fingerprint(),cases:[],errors:[],scope:{performanceBaseline:false,physicalQualification:false,windowsNvidia:false}};
try{
  for(const quality of profiles)for(const recipe of recipes){
    const key=quality+'-'+recipe,inputDirectory=inputFor(quality,recipe),caseDirectory=join('cases',key),directory=join(out,caseDirectory);
    await mkdir(directory,{recursive:true});console.log('[native-alpha-compiled-matrix]',key);
    for(const [stage,args] of [
      ['browser',['scripts/run-native-alpha-integration-example-browser.mjs','--source-pair-dir',inputDirectory,'--url',qualification.compiledUrl,'--out',directory,...nativeIntegrationArguments(qualification)]],
      ['reader',['--experimental-strip-types','scripts/review-native-alpha-integration-example.mjs',directory,...nativeIntegrationArguments(qualification)]],
    ]){
      const result=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',maxBuffer:64*1024*1024});
      await writeFile(join(directory,stage+'.stdout.log'),result.stdout??'');await writeFile(join(directory,stage+'.stderr.log'),result.stderr??'');
      if(result.error)throw result.error;
      assert.equal(result.status,0,key+' '+stage+' failed; received files retained');
    }
    const bytes=await readFile(join(directory,'report.json')),reviewBytes=await readFile(join(directory,'review.json')),review=JSON.parse(reviewBytes);
    assert.equal(review.result,'pass');assert.equal(review.recipe,recipe);assert.equal(review.quality,quality);
    assert.equal(review.compiledOutputSha256,report.sourceBefore.compiled.value);
    report.cases.push({quality,recipe,inputDirectory,caseDirectory,reportSha256:sha256(bytes),reviewSha256:sha256(reviewBytes),downloads:2,images:4});
    await writeFile(join(out,'progress.json'),JSON.stringify(report,null,2)+'\n');
  }
}catch(error){report.errors.push(error.stack??String(error));}
finally{
  report.sourceAfter=await fingerprint();if(report.sourceAfter.value!==report.sourceBefore.value)report.errors.push('Campaign sources changed');
  report.finishedAt=new Date().toISOString();report.status=report.errors.length?'fail':'pass';await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
}
console.log('[native-alpha-compiled-matrix]',report.status,report.cases.length,report.errors);
if(report.errors.length)process.exitCode=1;
