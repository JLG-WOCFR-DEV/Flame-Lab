import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { chromium } from 'playwright';
import { sha256 } from './build-provenance/identity.mjs';
const arg=(key,fallback)=>{const i=process.argv.indexOf('--'+key);return i<0?fallback:process.argv[i+1];};
const root=process.cwd(),folder=arg('folder','artifacts/lifetime-warp-engine-loop-2026-10-14/motion-pilot-r1'),out=arg('out','artifacts/lifetime-warp-engine-loop-2026-10-14/video-pilot-r1');
await mkdir(out);const report=JSON.parse(await readFile(join(folder,'report.json')));assert.equal(report.status,'received-review-pending');
const browser=await chromium.launch({channel:'chrome',headless:true});const page=await browser.newPage();const items=[],receipts=[];
try{
 for(const c of report.cases){
  const name=c.id,path=join(folder,name,c.video.file),data=await readFile(path);assert.equal(sha256(data),c.video.sha256);
  const url='http://127.0.0.1:5199/'+path;await page.goto(url);await page.waitForFunction(()=>document.querySelector('video')?.readyState>=2);
  const samples=await page.evaluate(async()=>{
   const v=document.querySelector('video');v.pause();const canvas=document.createElement('canvas');canvas.width=canvas.height=24;
   const context=canvas.getContext('2d',{willReadFrequently:true}),points=[];
   for(let time=.08;time<v.duration-.08;time+=.16){
    const frame=await new Promise((resolve,reject)=>{const deadline=setTimeout(()=>reject(new Error('Video seek frame timeout')),4000);
     v.requestVideoFrameCallback((_now,meta)=>{clearTimeout(deadline);resolve(meta.mediaTime)});v.currentTime=time;});
    context.drawImage(v,8,8,24,24,0,0,24,24);const p=context.getImageData(6,6,12,12).data,mean=[0,0,0];
    for(let i=0;i<p.length;i+=4)for(let k=0;k<3;k++)mean[k]+=p[i+k]/144;
    const [r,g,b]=mean,phase=r>180&&b>180&&g<80?'source':g>180&&b>180&&r<80?'cut':r>180&&g>180&&b<80?'end':'idle';
    points.push({requestedSeconds:time,ptsSeconds:frame,phase,mean});
   }
   return{duration:v.duration,size:[v.videoWidth,v.videoHeight],stepSeconds:.16,points};
  });assert.deepEqual(samples.size,[1280,900]);
  const segments=[];let active=null;
  for(let i=0;i<samples.points.length;i++){
   const p=samples.points[i],previous=samples.points[i-1];
   if(p.phase==='source'&&previous?.phase!=='source'){assert.equal(active,null);active={startPts:p.ptsSeconds,startBracket:[previous?.ptsSeconds??0,p.ptsSeconds]};}
   else if(p.phase==='cut'&&active&&!active.cutPts){active.cutPts=p.ptsSeconds;active.cutBracket=[previous.ptsSeconds,p.ptsSeconds];}
   else if(p.phase==='end'&&active){assert(active.cutPts);active.endPts=p.ptsSeconds;active.endBracket=[previous.ptsSeconds,p.ptsSeconds];segments.push(active);active=null;}
  }assert.equal(active,null);assert.equal(segments.length,c.cycles.length);
  const metadata={source:path,sourceSha256:c.video.sha256,...samples,segments};const file=join(out,name+'-frame-metadata.json');
  const bytes=JSON.stringify(metadata,null,2)+'\n';await writeFile(file,bytes);receipts.push({path:file,sha256:sha256(bytes)});
  for(let i=0;i<c.cycles.length;i++){
   const cycle=c.cycles[i],s=segments[i],duration=s.endPts-s.startPts,delta=duration-cycle.observation.wallSeconds;
   assert(Math.abs(delta)<.3,name+' '+cycle.mode+' marker/trace delta '+delta);
   items.push({case:name,mode:cycle.mode,...s,source:path,sourceSha256:c.video.sha256,durationSeconds:duration,
    traceWallSeconds:cycle.observation.wallSeconds,markerVsTraceDeltaSeconds:delta,
    sampledSimulatedSeconds:cycle.observation.health.simulatedSeconds,retimed:false,reencoded:false,
    url:url+'#t='+s.startPts+','+s.endPts});
  }console.log('[native-video-index]',name,samples.points.length,'samples',segments.length,'segments');
 }
 const index={method:'native-four-cell-warp-video-visible-marker-pts-index-v1',status:'pass-derived-segments',nativeUi:true,
  buildId:report.buildId,sourceSha256:report.sourceSha256,outputsSha256:report.outputsSha256,indexerSha256:sha256(await readFile('scripts/index-bounded-warp-native-videos.mjs')),
  videos:report.cases.length,segments:items.length,samplingStepSeconds:.16,items,metadataReceipts:receipts,rawVideoBytesUnchanged:true,
  videoRetimed:false,videoReencoded:false,normalSpeedVisualApproval:false,
  limits:['Marker boundaries are sampled at 0.16 s; media-time brackets retained, no complete frame-stream claim.',
   'Browser QA video compression/cadence may hide details; held native PNGs qualify pixels separately.',
   'Normal-speed source videos remain unchanged; temporal samples do not approve continuous smoothness.']};
 await writeFile(join(out,'index.json'),JSON.stringify(index,null,2)+'\n');
}finally{await browser.close();}
