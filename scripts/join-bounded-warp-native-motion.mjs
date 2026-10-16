import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, readdir, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sha256 } from './build-provenance/identity.mjs';
const base='artifacts/bounded-warp-native-motion-2026-10-14';
const origins=['motion-matrix-r1','motion-resume-r2'];
const sourceReports=[];
for(const dataset of origins){
 const path=join(base,dataset,'report.json'),bytes=await readFile(path),report=JSON.parse(bytes);
 sourceReports.push({dataset,path,sha256:sha256(bytes),bytes,report});
}
const [first,second]=sourceReports;
assert.equal(first.report.status,'fail');assert.equal(first.report.cases.filter(c=>c.status==='pass-receipts').length,15);
assert.equal(first.report.cases.filter(c=>c.status==='fail').length,1);
assert.equal(second.report.status,'received-review-pending');assert.deepEqual(second.report.errors,[]);
const ids=JSON.parse(await readFile(join(base,'operations/remaining-case-ids.json')));
assert.deepEqual(second.report.selectionCaseIds,ids);assert.deepEqual(second.report.cases.map(c=>c.id),ids);
assert.equal(ids.length,17);
for(const key of ['buildId','sourceSha256','outputsSha256','method','pilot','scope'])assert.deepEqual(second.report[key],first.report[key]);
const receipts=[];
for(const file of ['matrix-r1-failed-wait.json','resume-r2-wait.json']){
 const path=join(base,'operations',file),bytes=await readFile(path),receipt=JSON.parse(bytes);
 assert.equal(receipt.exitCode,file.startsWith('matrix')?1:0);
 receipts.push({path,sha256:sha256(bytes),exitCode:receipt.exitCode});
}
const target=join(base,'joined-motion-r2');await mkdir(target);
const protocol=[],map=new Map(),caseOrigins=[];
for(const s of sourceReports){
 for(const p of s.report.protocol){
  assert.equal(sha256(await readFile(p.path)),p.sha256);
  const old=protocol.find(x=>x.path===p.path);if(old)assert.equal(old.sha256,p.sha256);else protocol.push(p);
 }
 for(const c of s.report.cases){
  if(c.status!=='pass-receipts')continue;
  assert.deepEqual(c.errors,[]);assert(!map.has(c.id));map.set(c.id,c);
  const from=join(base,s.dataset,c.id),to=join(target,c.id);await mkdir(to);
  const raw=await readFile(join(from,'report.json'));assert.deepEqual(JSON.parse(raw),c);
  assert.equal(sha256(await readFile(join(from,c.video.file))),c.video.sha256);
  for(const file of ['report.json',c.video.file]){await copyFile(join(from,file),join(to,file));assert.equal(sha256(await readFile(join(to,file))),sha256(await readFile(join(from,file))));}
  caseOrigins.push({id:c.id,dataset:s.dataset,reportSha256:sha256(raw)});
 }
}
const expected=[];for(const quality of ['safe','balanced'])for(const recipe of ['torche','animated-jet'])for(const scheme of ['semi-lagrangian','maccormack'])for(const f1 of [false,true])for(const bounded of [false,true])
 expected.push([quality,recipe,scheme,f1?'life':'off',bounded?'bounded':'original'].join('-'));
assert.equal(map.size,32);const cases=expected.map(id=>{assert(map.has(id));return map.get(id);});
const report={...second.report,startedAt:first.report.startedAt,method:first.report.method,protocol,cases,selectionCaseIds:expected,
 status:'received-review-pending',errors:[],aggregation:{method:'native-motion-received-cases-after-terminal-bootstrap-failure-v1',createdAt:new Date().toISOString(),
 originalFailedReportPreserved:true,sourceReports:sourceReports.map(s=>({dataset:s.dataset,path:s.path,sha256:s.sha256,status:s.report.status,successfulCases:s.report.cases.filter(c=>c.status==='pass-receipts').length})),
 terminalReceipts:receipts,caseOrigins,failedCase:{dataset:first.dataset,id:first.report.cases.find(c=>c.status==='fail').id,errors:first.report.errors},
 noFailedCasePromoted:true,noVideoRetiming:true}};
for(const s of sourceReports)assert.equal(sha256(await readFile(s.path)),s.sha256);
await writeFile(join(target,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({status:report.status,cases:cases.length,origins:report.aggregation.sourceReports,target}));
