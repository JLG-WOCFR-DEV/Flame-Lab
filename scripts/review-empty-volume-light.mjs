#!/usr/bin/env node
// Independent received-pixel review. No import from the renderer or fixture.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import utilsBundle from 'playwright-core/lib/utilsBundle';
const sha=b=>createHash('sha256').update(b).digest('hex'),readerSha256=sha(await readFile(import.meta.filename));
const [redDir,greenDir,rollbackDir]=process.argv.slice(2).map(p=>resolve(p));
async function load(folder,expectedStatus){const bytes=await readFile(join(folder,'report.json')),r=JSON.parse(bytes);assert.equal(r.status,expectedStatus);assert.equal(r.sourceBefore.value,r.sourceAfter.value);assert.equal(r.environment.adapterIsFallback,false);assert.equal(r.cases.length,6);assert.equal(r.warnings.length,0);assert(r.cleanup.rendererDisposed&&r.cleanup.deviceDestroyed&&r.cleanup.ownedLoopReleased);const ids=new Set(),map=new Map();
 for(const c of r.cases){const key=c.mode+'/'+c.name;assert(!map.has(key));const images=new Map();assert.equal(c.records.length,8);
  for(const x of c.records){assert(!ids.has(x.frameId));ids.add(x.frameId);assert(x.renderCalls>=2);const raw=await readFile(join(folder,x.png.file)),png=utilsBundle.PNG.sync.read(raw);assert.equal(sha(raw),x.png.sha256);assert.equal(sha(png.data),x.png.pixelSha256);assert.equal(png.width,480);assert.equal(png.height,320);images.set(x.phase+(x.repeat?'-repeat':''),png);}
  for(const phase of ['none-before','zero','none-after','lit'])assert.deepEqual(images.get(phase).data,images.get(phase+'-repeat').data);assert.deepEqual(images.get('none-before').data,images.get('none-after').data);map.set(key,{c,images});
 }
 return {folder,report:r,reportSha256:sha(bytes),map};}
const red=await load(redDir,'fail'),green=await load(greenDir,'pass'),rollback=await load(rollbackDir,'pass');assert.equal(red.report.errors.length,3);assert(red.report.errors.every(x=>x.includes('no-light equals zero-intensity light')));assert.deepEqual(green.report.errors,[]);assert.deepEqual(rollback.report.errors,[]);assert.equal(rollback.report.rollbackRequested,true);assert.equal(green.report.sourceBefore.runtime.value,rollback.report.sourceBefore.runtime.value);
let unchangedImages=0;const rows=[];
function roi(png){const rgb=[0,0,0];let n=0;for(let y=140;y<180;y++)for(let x=220;x<260;x++){for(let k=0;k<3;k++)rgb[k]+=png.data[(y*png.width+x)*4+k];n++;}return rgb.map(v=>v/n);}
for(const [key,g]of green.map){const r=red.map.get(key),b=rollback.map.get(key);const empty=g.c.records.find(x=>x.phase==='none-before'&&!x.repeat);if(g.c.mode==='transmittance'){assert.equal(r.c.records[0].modelBuilds.start,0);assert(empty.modelBuilds.start>0);assert.deepEqual(g.images.get('none-before').data,g.images.get('zero').data);assert.notDeepEqual(r.images.get('none-before').data,r.images.get('zero').data);assert.equal(b.c.records[0].modelBuilds.start,0);}
 for(const x of g.c.records){if(g.c.mode==='legacy'||x.light.visible){const phase=x.phase+(x.repeat?'-repeat':'');assert.deepEqual(r.images.get(phase).data,g.images.get(phase).data,`Unchanged path ${key}/${phase}`);unchangedImages++;}const phase=x.phase+(x.repeat?'-repeat':'');assert.deepEqual(r.images.get(phase).data,b.images.get(phase).data,`Rollback ${key}/${phase}`);}
 rows.push({case:key,redCenter:roi(r.images.get('none-before')),greenCenter:roi(g.images.get('none-before')),zeroCenter:roi(g.images.get('zero')),noLightFirstBuilds:empty.modelBuilds});
}
const centers=Object.fromEntries(rows.map(r=>[r.case,r.greenCenter]));assert(centers['transmittance/empty'].every(v=>v>0));assert(centers['transmittance/dark-smoke'][0]<centers['transmittance/empty'][0]);assert(centers['transmittance/emissive-gas'][0]>centers['transmittance/empty'][0]);assert.equal(unchangedImages,36);
assert.equal(sha(await readFile(import.meta.filename)),readerSha256);const review={method:'empty-light-received-material-regression-review-v1',status:'pass',readerSha256,runtimeBefore:red.report.sourceBefore.runtime.value,runtimeAfter:green.report.sourceBefore.runtime.value,receivedPngs:144,exactAAPairs:72,unchangedLitAndLegacyImages:unchangedImages,rollbackImagesExact:48,reports:[red,green,rollback].map(r=>({folder:r.folder,reportSha256:r.reportSha256})),rows,scope:{syntheticMaterialOnly:true,native:false,cost:false,physical:false,allDefaultScenesQualified:false}};await writeFile(join(greenDir,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,receivedPngs:review.receivedPngs,exactAAPairs:review.exactAAPairs,unchangedImages,rows}));
