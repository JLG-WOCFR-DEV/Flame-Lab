#!/usr/bin/env node
/** Check the received campaign files and reject damaged evidence; no GPU execution. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {gunzipSync} from 'node:zlib';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {sha256} from './build-provenance/identity.mjs';
import {evaluateGuided} from './lib/flame-guided-campaign.mjs';
const path=resolve(process.argv[2]||'output/playwright/flame-guided/roadmap-2026-10-10-r2/report.json');
const report=JSON.parse(await readFile(path,'utf8'));
assert.equal(evaluateGuided(report).status,'pass');
let fields=0,images=0;
for(const item of report.cases)for(const r of item.records){
 for(const field of Object.values(r.fields)){
  const bytes=await readFile(join(dirname(path),field.file));assert.equal(bytes.length,field.archiveBytes);
  assert.equal(sha256(bytes),field.archiveSha256);const raw=gunzipSync(bytes);
  assert.equal(raw.length,field.bytes);assert.equal(sha256(raw),field.sha256);fields++;
 }
 const bytes=await readFile(join(dirname(path),r.image.file));assert.equal(sha256(bytes),r.image.sha256);
 const image=utilsBundle.PNG.sync.read(bytes);assert.equal(image.width,r.image.width);assert.equal(image.height,r.image.height);
 assert.equal(sha256(image.data),r.image.rgbaSha256);images++;
}
for(const mutate of [
 r=>r.cases.pop(),r=>r.cases[0].records.pop(),r=>r.sourceAfter.value='0'.repeat(64),
 r=>r.cases[0].records[0].scene.emitters[0].floorFilmStockFraction=0,
 r=>r.cases[0].records[0].emitting=false,r=>r.cases[0].cleanup.restoration.fieldsRestored=false,
 r=>r.cases[2].records[0].collision.status='dirty',r=>r.cases[0].records[0].stats.temperatureMin=-1,
 r=>r.cases[0].records[0].fields.dye.bytes=4,
]){const damaged=structuredClone(report);mutate(damaged);assert.equal(evaluateGuided(damaged).status,'fail');}
console.log(JSON.stringify({result:'PASS',images,fields,corruptionCases:9,scope:'received evidence and CPU gate only; no new GPU proof'}));
