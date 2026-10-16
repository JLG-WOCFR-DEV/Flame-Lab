import assert from 'node:assert/strict';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { sha256 } from './build-provenance/identity.mjs';
const base='artifacts/temporal-mean-grain-2026-10-14',out=base+'/motion-video-r1';await mkdir(out);
const folders=[base+'/motion-pilot-r1',base+'/motion-camera-reset-r2'];const items=[],reportReceipts=[];
const browser=await chromium.launch({channel:'chrome',headless:true});const page=await browser.newPage();
try{
 for(const folder of folders){
  const bytes=await readFile(folder+'/report.json'),r=JSON.parse(bytes);assert.equal(r.status,'received-review-pending');assert.deepEqual(r.errors,[]);reportReceipts.push({path:folder+'/report.json',sha256:sha256(bytes)});
  for(const c of r.cases){
   const path=join(folder,c.id,c.video.file);assert.equal(sha256(await readFile(path)),c.video.sha256);
   await page.goto('http://127.0.0.1:5199/'+path);await page.waitForFunction(()=>document.querySelector('video')?.readyState>=2);
   const sample=await page.evaluate(async()=>{
    const v=document.querySelector('video');v.pause();const canvas=document.createElement('canvas');canvas.width=canvas.height=24;
    const ctx=canvas.getContext('2d',{willReadFrequently:true}),points=[];
    for(let t=.08;t<v.duration-.08;t+=.08){
     const pts=await new Promise((resolve,reject)=>{const deadline=setTimeout(()=>reject(Error('Seek timeout')),4000);v.requestVideoFrameCallback((_now,m)=>{clearTimeout(deadline);resolve(m.mediaTime);});v.currentTime=t;});
     ctx.drawImage(v,8,8,24,24,0,0,24,24);const p=ctx.getImageData(6,6,12,12).data,mean=[0,0,0];
     for(let i=0;i<p.length;i+=4)for(let k=0;k<3;k++)mean[k]+=p[i+k]/144;
     const [r,g,b]=mean,phase=r>180&&b>180&&g<80?'source':r>180&&g>80&&g<180&&b<80?'camera':g>180&&b>180&&r<80?'cut':g>180&&r<80&&b<80?'end':'idle';
     points.push({requestedSeconds:t,ptsSeconds:pts,phase,mean});
    }
    return{duration:v.duration,size:[v.videoWidth,v.videoHeight],points};
   });assert.deepEqual(sample.size,[1280,900]);
   const segments=[];let current=null;
   for(const [i,p]of sample.points.entries()){
    if(p.phase!==current?.phase){if(current){current.endBracket=[sample.points[i-1].ptsSeconds,p.ptsSeconds];segments.push(current);}current={phase:p.phase,startBracket:[sample.points[i-1]?.ptsSeconds||0,p.ptsSeconds],startPts:p.ptsSeconds};}
    current.endPts=p.ptsSeconds;
   }
   if(current){current.endBracket=[current.endPts,sample.duration];segments.push(current);}
   const active=segments.filter(s=>s.phase!=='idle');assert.deepEqual(active.map(s=>s.phase),['source','camera','source','cut','end']);
   const phaseLengths=[c.source.wallSeconds,c.camera.wallSeconds,c.resume.wallSeconds,c.cut.wallSeconds];
   for(let i=0;i<4;i++)assert(Math.abs((active[i].endBracket[1]-active[i].startPts)-phaseLengths[i])<.3,c.id+' marker/trace duration');
   const metadata={source:path,sourceSha256:c.video.sha256,...sample,segments};const file=out+'/'+c.id+'-metadata.json',data=JSON.stringify(metadata,null,2)+'\n';await writeFile(file,data);
   items.push({case:c.id,mode:c.mode,source:path,sourceSha256:c.video.sha256,metadata:{path:file,sha256:sha256(data)},activeSegments:active,traceWallSeconds:phaseLengths,videoRetimed:false,videoReencoded:false});
   console.log('[temporal-video]',c.id,sample.points.length,'samples');
  }
 }
 const index={method:'temporal-grain-motion-visible-marker-pts-index-v1',status:'pass-derived-video-markers',indexerSha256:sha256(await readFile(import.meta.filename)),
  reportReceipts,items,videos:items.length,samplingStepSeconds:.08,videoRetimed:false,videoReencoded:false,normalSpeedVisualApproval:false,continuousMotionQualified:false};
 await writeFile(out+'/index.json',JSON.stringify(index,null,2)+'\n');
}finally{await browser.close();}
