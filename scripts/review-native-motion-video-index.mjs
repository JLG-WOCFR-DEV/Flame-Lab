import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
const base='artifacts/native-option-motion-2026-10-13',folder=base+'/video-review-r2';
const r=JSON.parse(await readFile(base+'/campaign-r2/report.json')),index=JSON.parse(await readFile(folder+'/index.json')),images=JSON.parse(await readFile(folder+'/image-review.json'));
assert.equal(r.status,'pass-receipts');assert.equal(index.status,'pass-derived-segments');assert.equal(images.status,'pass-derived-images');
for(const key of ['buildId','sourceSha256','outputsSha256'])assert.equal(index[key],r[key]);
assert.equal(index.videoRetimed,false);assert.equal(index.videoReencoded,false);assert.equal(index.rawVideoBytesUnchanged,true);
assert.equal(index.indexerSha256,sha256(await readFile('scripts/index-native-motion-videos.mjs')));
assert.equal(images.producerSha256,sha256(await readFile('scripts/index-native-motion-videos.py')));
assert.equal(images.videoIndexSha256,sha256(await readFile(folder+'/index.json')));assert.equal(index.items.length,12);assert.equal(images.cases.length,12);
const receipts=[];async function bytes(path){const b=await readFile(resolve(path));receipts.push({path,bytes:b.length,sha256:sha256(b)});return b;}
let samples=0,png=0;const segments=[];
for(const [ci,c]of r.cases.entries()){
 const name=c.quality+'-'+c.recipe,metaReceipt=index.metadataReceipts[ci],data=await bytes(metaReceipt.path);assert.equal(sha256(data),metaReceipt.sha256);
 const meta=JSON.parse(data);assert.deepEqual(meta.size,[1280,900]);assert.equal(meta.stepSeconds,.16);
 assert.equal(meta.source,base+'/campaign-r2/'+name+'/native-observation.webm');assert.equal(meta.sourceSha256,c.video.sha256);
 assert.equal(sha256(await bytes(meta.source)),c.video.sha256);let prev=-1;const found=[];let active=null;
 for(const [i,p]of meta.points.entries()){
  assert(p.ptsSeconds>=prev);assert(p.requestedSeconds<=meta.duration);assert(Math.abs(p.requestedSeconds-p.ptsSeconds)<.1);prev=p.ptsSeconds;
  const [red,green,blue]=p.mean,phase=red>180&&blue>180&&green<80?'source':green>180&&blue>180&&red<80?'cut':red>180&&green>180&&blue<80?'end':'idle';assert.equal(p.phase,phase);
  const before=meta.points[i-1];
  if(phase==='source'&&before?.phase!=='source'){assert.equal(active,null);active={startPts:p.ptsSeconds,startBracket:[before?.ptsSeconds??0,p.ptsSeconds]};}
  else if(phase==='cut'&&active&&!active.cutPts){active.cutPts=p.ptsSeconds;active.cutBracket=[before.ptsSeconds,p.ptsSeconds];}
  else if(phase==='end'&&active){assert(active.cutPts);active.endPts=p.ptsSeconds;active.endBracket=[before.ptsSeconds,p.ptsSeconds];found.push(active);active=null;}
 }
 assert.equal(active,null);assert.deepEqual(found,meta.segments);assert.equal(found.length,3);samples+=meta.points.length;
 for(let mi=0;mi<3;mi++){
  const item=index.items[ci*3+mi],native=c.cycles[mi],derived=images.cases[ci*3+mi],segment=found[mi];assert.equal(item.case,name);assert.equal(item.mode,native.mode);
  for(const[k,v]of Object.entries(segment))assert.deepEqual(item[k],v);assert.equal(item.durationSeconds,item.endPts-item.startPts);
  assert.equal(item.traceWallSeconds,native.observation.wallSeconds);assert.equal(item.sampledSimulatedSeconds,native.observation.health.simulatedSeconds);
  assert(Math.abs(item.markerVsTraceDeltaSeconds)<.3);assert.equal(item.markerVsTraceDeltaSeconds,item.durationSeconds-item.traceWallSeconds);
  assert.equal(item.url,'http://127.0.0.1:5199/'+meta.source+'#t='+item.startPts+','+item.endPts);
  assert.equal(item.retimed,false);assert.equal(item.reencoded,false);assert.equal(derived.case,name);assert.equal(derived.mode,native.mode);assert.equal(derived.frames.length,8);
  for(const f of derived.frames){assert(f.ptsSeconds>item.startPts&&f.ptsSeconds<item.endPts);const data=await bytes(f.path);assert.equal(sha256(data),f.sha256);const p=utilsBundle.PNG.sync.read(data);assert.deepEqual([p.width,p.height],[1280,900]);png++;}
  segments.push({case:name,mode:native.mode,durationSeconds:item.durationSeconds,markerVsTraceDeltaSeconds:item.markerVsTraceDeltaSeconds,url:item.url});
 }
}
assert.equal(png,96);const result={method:'received-native-video-index-review-v1',status:'pass-derived-only',buildId:r.buildId,sourceSha256:r.sourceSha256,outputsSha256:r.outputsSha256,
 readerSha256:sha256(await readFile('scripts/review-native-motion-video-index.mjs')),videos:4,segments:12,sampledFrames:samples,derivedPng:96,sourceBytesUnchanged:true,
 retimed:false,reencoded:false,normalSpeedVisualApproval:false,segmentsChecked:segments,receipts};
await writeFile(folder+'/review.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({status:result.status,videos:4,segments:12,sampledFrames:samples,derivedPng:96}));
