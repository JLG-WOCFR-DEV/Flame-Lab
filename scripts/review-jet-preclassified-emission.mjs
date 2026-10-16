// Independent read of received pixels and timing receipts. No aesthetic oracle.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {sha256} from './build-provenance/identity.mjs';
const root=resolve(process.argv[2]),bytes=await readFile(join(root,'report.json')),report=JSON.parse(bytes);
assert.equal(report.status,'pass');assert.deepEqual(report.errors,[]);assert.equal(report.sourceBefore.value,report.sourceAfter.value);
assert.equal(report.sourceBefore.runtime.value,'44658c3cadf09bb288e77435af9c536103d54048fc6dcc3a1e5d786a93cfa577');
assert(report.cleanup.every(c=>c.disposed&&c.deviceDestroyed));
const modes=['current','preclassified-linear','preclassified-quadratic','preclassified-half'];
const review={method:'jet-preclassified-emission-received-evidence-review-v1',phase:report.phase,reportSha256:sha256(bytes),
  interpretation:'Output-referred 8-bit pixels. Seed variation at frozen fields and Laplacian combine grain and real detail. Queue spans include submission gaps; no automatic aesthetic ranking, physical validation, pure GPU cost or native FPS claim.',cases:[]};
if(report.phase==='probe') {
  for(const c of report.cases) {
    assert.equal(c.cases.length,3);assert.equal(c.independentCpuEmissionOracle,false);assert.equal(c.owned.textureDisposeEvents,1);assert.equal(c.owned.bufferDestroyed,true);
    let comparisons=0,maxError=0;
    for(const p of c.cases){assert.equal(p.records.length,32);assert.equal(p.stats.alphaZero,true);assert(Number.isFinite(p.stats.min)&&Number.isFinite(p.stats.max));assert(p.pattern==='cold'?p.stats.nonzero===0:p.stats.nonzero>100);
      for(const r of p.records){assert([...r.direct,...r.filtered,...r.quantized].every(Number.isFinite));r.errors.forEach((v,k)=>{assert(Math.abs(v-Math.abs(r.filtered[k]-r.quantized[k]))<1e-12);assert(v<=r.limits[k]);maxError=Math.max(maxError,v);comparisons++;});}}
    review.cases.push({grid:c.grid,patterns:c.cases.length,scalarComparisons:comparisons,maxAbsoluteError:maxError,independentCpuEmissionOracle:false});
  }
} else if(report.phase==='sequence') {
  for(const c of report.cases){
    assert.equal(c.windows.length,5);assert.equal(c.volumeReadbackAtReplayBoundariesOnly,true);assert.equal(c.continuousAnimationFpsQualified,false);assert.equal(c.originalEmissionRestored,true);assert.equal(c.loopRestored,true);assert.equal(c.emissionField.disposeEvents,1);
    const decoded=new Map(),originals=new Map();
    for(const window of c.windows){assert.equal(window.records.length,25);assert.deepEqual(window.startHashes,c.windows[0].startHashes);assert.deepEqual(window.endHashes,c.windows[0].endHashes);assert.equal(window.emissionDispatches,window.mode.startsWith('current')?1:24);
      const seen=new Map();for(const record of window.records){assert.equal(record.steps,360+15*record.index);assert(record.renderCalls>=3);const data=await readFile(join(root,record.png.file)),png=utilsBundle.PNG.sync.read(data);assert.equal(png.width,1280);assert.equal(png.height,640);assert.equal(sha256(data),record.png.sha256);assert.equal(sha256(png.data),record.png.pixelSha256);decoded.set(window.mode+'-'+record.index,png);
        if(record.repeat)assert.equal(record.png.pixelSha256,seen.get(record.index));else seen.set(record.index,record.png.pixelSha256);
        if(window.mode==='current')originals.set(record.index,record.png.pixelSha256);if(window.mode==='current-replay')assert.equal(record.png.pixelSha256,originals.get(record.index));
      }
    }
    const selected=[0,4,8,12,16,20],plate=new utilsBundle.PNG({width:4*512,height:selected.length*256});
    for(const [row,index]of selected.entries())for(const [column,mode]of modes.entries()){const source=decoded.get(mode+'-'+index);for(let y=0;y<256;y++)for(let x=0;x<512;x++){const offset=4*((256+y)*source.width+256+x);source.data.copy(plate.data,4*((row*256+y)*plate.width+column*512+x),offset,offset+4);}}
    const file=`motion-contact-${c.quality}.png`;await writeFile(join(root,file),utilsBundle.PNG.sync.write(plate));
    review.cases.push({quality:c.quality,receivedImages:125,exactAAPairs:5,exactOriginalReplayPairs:24,simulationBoundaryFieldHashPairs:56,snapshotSteps:[360,705],contact:{file,columns:modes,rows:selected.map(i=>(360+15*i)/120),crop:[256,256,512,256]},continuousAnimationFpsQualified:false});
  }
} else if(report.phase==='cost') {
  for(const c of report.cases) {
    assert.equal(c.markersDisposed,true);assert.equal(c.perFrameReadback,false);assert.deepEqual(c.memoryBefore,c.memoryAfter);assert.equal(c.samples.length,20);assert.equal(c.emissionField.disposeEvents,1);assert.equal(c.emissionField.disposed,true);assert.equal(c.emissionField.frameDispatchesIncludedInQueueSpan,true);
    const state=c.samples[0].stateAfter;
    for(const s of c.samples){assert.equal(s.frames.length,30);assert.equal(s.stateAfter.simulationTime,state.simulationTime);assert.deepEqual(s.stateAfter.fieldHashes,state.fieldHashes);assert.deepEqual(s.stateAfter.errors,[]);assert.equal(s.stateAfter.emissionFrameDispatches,s.mode.startsWith('current-')?0:30);if(!s.mode.startsWith('current-')){assert.equal(s.stateAfter.emissionStats.alphaZero,true);assert(s.stateAfter.emissionStats.nonzero>100);}
      for(const f of s.frames){assert.equal(f.gpuMs,Number(BigInt(f.queueMarkersNs[1])-BigInt(f.queueMarkersNs[0]))/1e6);assert(f.gpuMs>0&&f.renderCalls>=3);}
      assert(Math.abs(s.gpuMeanMs-s.frames.reduce((n,f)=>n+f.gpuMs,0)/s.frames.length)<1e-12);}
    const median=a=>{const sorted=[...a].sort((a,b)=>a-b);return (sorted[(sorted.length-1)>>1]+sorted[sorted.length>>1])/2;};
    const rows=modes.map(mode=>{const windows=c.samples.filter(s=>mode==='current'?s.mode.startsWith('current-'):s.mode===mode);return {mode,windows:windows.length,frames:windows.reduce((n,s)=>n+s.frames.length,0),windowMeanQueueMs:windows.map(s=>s.gpuMeanMs),medianWindowMeanQueueMs:median(windows.map(s=>s.gpuMeanMs))};});
    const pairs=[];
    for(let round=0;round<4;round++){
      const windows=c.samples.filter(s=>s.round===round),baseline=windows.filter(s=>s.mode.startsWith('current-'));
      assert.equal(baseline.length,2);assert.deepEqual(baseline[0].stateAfter.memory,baseline[1].stateAfter.memory);
      const baselineMean=baseline.reduce((n,s)=>n+s.gpuMeanMs,0)/2;
      pairs.push({round,baselineMeanQueueMs:baselineMean,candidates:windows.filter(s=>!s.mode.startsWith('current-')).map(s=>({mode:s.mode,meanQueueMs:s.gpuMeanMs,ratioToBracketedOriginal:s.gpuMeanMs/baselineMean}))});
    }
    review.cases.push({quality:c.quality,grid:c.grid,frames:c.samples.length*30,simulationStateExactAcrossModes:true,memorySameModeExact:true,modes:rows,pairs});
  }
} else {
  for(const c of report.cases) {
    assert.deepEqual(c.fieldHashesBefore,c.fieldHashesAfter);assert.equal(c.originalEmissionRestored,true);assert.equal(c.loopRestored,true);assert.equal(c.scratch.allocated,c.scratch.destroyed);assert(c.scratch.bytes+c.emissionField.bytes<=32*1024*1024);assert.equal(c.emissionField.disposeEvents,1);assert.equal(c.emissionField.dispatches,1);assert.equal(c.emissionField.stats.alphaZero,true);assert(c.emissionField.stats.nonzero>100);assert.equal(c.records.length,54);
    const decoded=new Map();
    for(const r of c.records){const bytes=await readFile(join(root,r.png.file)),p=utilsBundle.PNG.sync.read(bytes);assert.equal(sha256(bytes),r.png.sha256);assert.equal(sha256(p.data),r.png.pixelSha256);assert.equal(p.width,1280);assert.equal(p.height,640);assert(r.renderCalls>=3);decoded.set(r,p);}
    for(const background of [...new Set(c.records.map(r=>r.background))]) {
      const records=c.records.filter(r=>r.background===background),empty=decoded.get(records.find(r=>r.mode==='empty'));
      const current=decoded.get(records.find(r=>r.mode==='current'&&!r.repeat&&!r.rollback&&r.seed===101)),w=current.width,h=current.height,mask=new Uint8Array(w*h);
      assert.equal(sha256(current.data),sha256(decoded.get(records.find(r=>r.rollback)).data),'Received rollback');
      assert.notEqual(sha256(current.data),sha256(decoded.get(records.find(r=>r.mode==='emission-zero-control')).data),'Emission positive control did not change pixels');
      let count=0,minX=w,minY=h,maxX=-1,maxY=-1;
      for(let i=0;i<w*h;i++)if(Math.max(...[0,1,2].map(k=>Math.abs(current.data[4*i+k]-empty.data[4*i+k])))>4){mask[i]=1;count++;const x=i%w,y=Math.floor(i/w);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}assert(count>100);
      for(const identity of records.filter(r=>r.mode==='emission-identity')){const original=records.find(r=>r.mode==='current'&&!r.repeat&&!r.rollback&&r.seed===identity.seed);assert.equal(sha256(decoded.get(identity).data),sha256(decoded.get(original).data),'Received emission identity');}
      const plate=new utilsBundle.PNG({width:4*512,height:256});
      const row={quality:c.quality,steps:c.steps,background,fixedMaskPixels:count,bounds:[minX,minY,maxX,maxY],modes:[]};
      const luma=p=>{const a=new Float64Array(w*h);for(let i=0;i<a.length;i++)a[i]=.2126*(p.data[i*4]-empty.data[i*4])+.7152*(p.data[i*4+1]-empty.data[i*4+1])+.0722*(p.data[i*4+2]-empty.data[i*4+2]);return a;};
      for(const [column,mode]of modes.entries()) {
        const rs=records.filter(r=>r.mode===mode&&!r.repeat&&!r.rollback),first=decoded.get(rs[0]),repeat=decoded.get(records.find(r=>r.mode===mode&&r.repeat));assert.equal(rs.length,4);assert.equal(sha256(first.data),sha256(repeat.data),'Received A/A');
        const a=luma(first),ref=luma(current);let mean=0,lap=0,lapN=0,drift=0,seedVariation=0,saturated=0;
        for(let i=0;i<a.length;i++)if(mask[i]){mean+=a[i];drift+=Math.abs(a[i]-ref[i]);if([0,1,2].every(k=>first.data[i*4+k]>=245))saturated++;if(i%w>0&&i%w<w-1&&i>=w&&i<w*(h-1)){lap+=Math.abs(4*a[i]-a[i-1]-a[i+1]-a[i-w]-a[i+w]);lapN++;}}
        for(const r of rs.slice(1)){const b=luma(decoded.get(r));for(let i=0;i<a.length;i++)if(mask[i])seedVariation+=Math.abs(a[i]-b[i]);}
        row.modes.push({mode,receivedAAExact:true,meanContribution:mean/count,laplacianMAD:lap/lapN,changeFromCurrentMAD:drift/count,seedVariationMAD:seedVariation/count/(rs.length-1),saturatedFraction:saturated/count});
        for(let y=0;y<256;y++)for(let x=0;x<512;x++){const sx=256+x,sy=256+y;first.data.copy(plate.data,4*(y*plate.width+column*512+x),4*(sy*w+sx),4*(sy*w+sx)+4);}
      }
      const file=`contact-${c.quality}-${c.steps}-${background.slice(1)}.png`;await writeFile(join(root,file),utilsBundle.PNG.sync.write(plate));row.contact={file,order:modes,crop:[256,256,512,256]};review.cases.push(row);
    }
  }
}
await writeFile(join(root,'review.json'),JSON.stringify(review,null,2)+'\n');
console.log('[jet-preclassified-review]',report.phase,review.cases.map(c=>({quality:c.quality,steps:c.steps,records:c.records,frames:c.frames,maxAbsoluteError:c.maxAbsoluteError,modes:c.modes?.map(m=>({id:m.mode,queue:m.medianWindowMeanQueueMs,lap:m.laplacianMAD,delta:m.changeFromCurrentMAD}))})));
