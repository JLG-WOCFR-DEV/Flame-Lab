import assert from 'node:assert/strict';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
const base='artifacts/temporal-mean-grain-2026-10-14',out=base+'/motion-video-r1';
const indexBytes=await readFile(out+'/index.json'),index=JSON.parse(indexBytes),imageBytes=await readFile(out+'/image-review.json'),pictures=JSON.parse(imageBytes);
assert.equal(index.status,'pass-derived-video-markers');assert.equal(index.videos,4);assert.equal(index.samplingStepSeconds,.08);
assert.equal(index.indexerSha256,sha256(await readFile('scripts/index-temporal-grain-motion-videos.mjs')));
assert.equal(pictures.status,'pass-derived-illustrations');assert.equal(pictures.videoIndexSha256,sha256(indexBytes));
assert.equal(pictures.producerSha256,sha256(await readFile(base+'/operations/create-motion-stills.py')));
for(const v of [index,pictures]){assert.equal(v.videoRetimed,false);assert.equal(v.videoReencoded,false);}assert.equal(pictures.exactDecodedIllustrationPtsClaimed,false);
const reports=[];for(const f of index.reportReceipts){const b=await readFile(f.path);assert.equal(sha256(b),f.sha256);const r=JSON.parse(b);assert.equal(r.status,'received-review-pending');reports.push(...r.cases);}
assert.deepEqual(index.items.map(x=>x.mode),['original','mean','after-image','mean-camera-reset']);
let markerSamples=0,imageCount=0,segments=0;
for(const item of index.items){
 const c=reports.find(c=>c.id===item.case);assert(c);assert.equal(item.sourceSha256,c.video.sha256);assert.equal(sha256(await readFile(item.source)),c.video.sha256);
 const bytes=await readFile(item.metadata.path);assert.equal(sha256(bytes),item.metadata.sha256);const meta=JSON.parse(bytes);assert.deepEqual(meta.size,[1280,900]);assert.equal(meta.source,item.source);
 let previous=-1;for(const p of meta.points){assert(Number.isFinite(p.ptsSeconds)&&p.ptsSeconds>=previous);assert(p.mean.every(Number.isFinite));assert.equal(p.mean.length,3);previous=p.ptsSeconds;}markerSamples+=meta.points.length;
 assert.deepEqual(item.activeSegments.map(s=>s.phase),['source','camera','source','cut','end']);segments+=item.activeSegments.length;
 for(const [i,s]of item.activeSegments.entries()){assert(s.startPts<=s.endPts);assert(s.startBracket[0]<=s.startPts&&s.startBracket[1]===s.startPts);assert(s.endBracket[0]===s.endPts);if(i<4)assert(Math.abs(s.endBracket[1]-s.startPts-item.traceWallSeconds[i])<.3);}
 const illustrations=pictures.cases.find(x=>x.case===item.case);assert(illustrations);assert.equal(illustrations.frames.length,9);
 for(const f of illustrations.frames){assert.equal(f.actualDecodedPtsSeconds,null);const b=await readFile(f.path),p=utilsBundle.PNG.sync.read(b);assert.equal(sha256(b),f.sha256);assert.deepEqual([p.width,p.height],[1280,900]);imageCount++;}
 assert.equal(sha256(await readFile(illustrations.board.path)),illustrations.board.sha256);
}
assert.equal(imageCount,36);assert.equal(imageCount,pictures.images);assert.equal(segments,20);
const walls=[];
for(const c of reports){
 const folder=c.mode==='mean-camera-reset'?base+'/motion-camera-reset-r2':base+'/motion-pilot-r1';
 const a=utilsBundle.PNG.sync.read(await readFile(join(folder,c.id,'history-current.png'))),b=utilsBundle.PNG.sync.read(await readFile(join(folder,c.id,'instantaneous-control.png')));
 let max=0,sum=0;for(let y=0;y<180;y++)for(let x=0;x<879;x++)for(let k=0;k<3;k++){const i=(y*879+x)*4+k,d=Math.abs(a.data[i]-b.data[i]);max=Math.max(max,d);sum+=d;}
 walls.push({mode:c.mode,bounds:[0,0,879,180],maxRgbCodeDelta:max,meanAbsoluteRgbCodeDelta:sum/(879*180*3)});
}
assert.equal(walls.find(x=>x.mode==='mean').maxRgbCodeDelta,15);assert(walls.find(x=>x.mode==='mean-camera-reset').maxRgbCodeDelta<=1);
const review={method:'received-temporal-motion-video-markers-illustrations-and-wall-residual-review-v1',status:'pass-scoped-derived-video-receipts',
 readerSha256:sha256(await readFile(import.meta.filename)),indexSha256:sha256(indexBytes),imageReviewSha256:sha256(imageBytes),counts:{videos:4,segments,markerSamples,illustrations:imageCount,boards:4},walls,
 scope:{videoRetimed:false,videoReencoded:false,exactDecodedIllustrationPts:false,normalSpeedVisualApproval:false,continuousMotionQualified:false,nativeUi:false,costMeasured:false,defaultPromoted:false}};
await writeFile(out+'/review.json',JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,counts:review.counts,walls}));
