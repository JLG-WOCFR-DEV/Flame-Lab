// Independent received-PNG review. Metrics describe pixels, not physical truth.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {sha256} from './build-provenance/identity.mjs';
const root=resolve(process.argv[2]),report=JSON.parse(await readFile(join(root,'report.json'),'utf8'));
assert.equal(report.status,'pass');assert.deepEqual(report.errors,[]);assert.equal(report.sourceBefore.value,report.sourceAfter.value);
const review={method:'jet-offset-received-png-metrics-v1',reportSha256:sha256(await readFile(join(root,'report.json'))),interpretation:'Output-referred 8-bit pixels; temporal MAD is seed variation at frozen fields, Laplacian combines grain and real detail. Neither is an aesthetic or physical oracle.',cases:[]};
const modes=['current','centered-040','centered-020','midpoint'];
for(const c of report.cases){
 assert.deepEqual(c.fieldHashesBefore,c.fieldHashesAfter);assert.equal(c.originalOffsetRestored,true);assert.equal(c.loopRestored,true);assert.equal(c.scratch.allocated,c.scratch.destroyed);assert(c.scratch.bytes<=32*1024*1024);
 const decoded=new Map();for(const r of c.records){const data=await readFile(join(root,r.png.file)),p=utilsBundle.PNG.sync.read(data);assert.equal(sha256(data),r.png.sha256);assert.equal(sha256(p.data),r.png.pixelSha256);assert.equal(p.width,1280);assert.equal(p.height,640);assert(r.renderCalls>=3);decoded.set(r,p);}
 for(const bg of [...new Set(c.records.map(r=>r.background))]){
  const records=c.records.filter(r=>r.background===bg),empty=decoded.get(records.find(r=>r.mode==='empty')),current=decoded.get(records.find(r=>r.mode==='current'&&!r.repeat&&r.seed===101)),w=current.width,h=current.height,mask=new Uint8Array(w*h);let count=0,minX=w,minY=h,maxX=-1,maxY=-1;
  for(let i=0;i<w*h;i++)if(Math.max(...[0,1,2].map(k=>Math.abs(current.data[4*i+k]-empty.data[4*i+k])))>4){mask[i]=1;count++;const x=i%w,y=Math.floor(i/w);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}assert(count>100);
  const plate=new utilsBundle.PNG({width:4*512,height:256});
  const row={quality:c.quality,steps:c.steps,background:bg,fixedMaskPixels:count,bounds:[minX,minY,maxX,maxY],modes:[]};
  for(const [m,mode]of modes.entries()){
   const rs=records.filter(r=>r.mode===mode&&!r.repeat),first=decoded.get(rs[0]),repeat=decoded.get(records.find(r=>r.mode===mode&&r.repeat));assert.equal(sha256(first.data),sha256(repeat.data),'Received A/A');
   const luma=p=>{const a=new Float64Array(w*h);for(let i=0;i<a.length;i++)a[i]=.2126*(p.data[i*4]-empty.data[i*4])+.7152*(p.data[i*4+1]-empty.data[i*4+1])+.0722*(p.data[i*4+2]-empty.data[i*4+2]);return a;},a=luma(first),ref=luma(current);let mean=0,lap=0,lapN=0,drift=0,temporal=0,saturated=0;
   for(let i=0;i<a.length;i++)if(mask[i]){mean+=a[i];drift+=Math.abs(a[i]-ref[i]);if([0,1,2].every(k=>first.data[i*4+k]>=245))saturated++;if(i%w>0&&i%w<w-1&&i>=w&&i<w*(h-1)){lap+=Math.abs(4*a[i]-a[i-1]-a[i+1]-a[i-w]-a[i+w]);lapN++;}}
   for(const r of rs.slice(1)){const b=luma(decoded.get(r));for(let i=0;i<a.length;i++)if(mask[i])temporal+=Math.abs(a[i]-b[i]);}
   row.modes.push({mode,receivedAAExact:true,meanContribution:mean/count,laplacianMAD:lap/lapN,changeFromCurrentMAD:drift/count,seedVariationMAD:temporal/count/(rs.length-1),saturatedFraction:saturated/count});
   // Fixed crop, actual 1:1 source pixels; no sharpen or image editing.
   for(let y=0;y<256;y++)for(let x=0;x<512;x++){const sx=256+x,sy=256+y;first.data.copy(plate.data,4*(y*plate.width+m*512+x),4*(sy*w+sx),4*(sy*w+sx)+4);}
  }
  const file=`contact-${c.quality}-${c.steps}-${bg.slice(1)}.png`;await writeFile(join(root,file),utilsBundle.PNG.sync.write(plate));row.contact={file,order:modes,crop:[256,256,512,256]};review.cases.push(row);
 }
}
await writeFile(join(root,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify(review.cases.map(c=>({quality:c.quality,steps:c.steps,bg:c.background,modes:c.modes.map(m=>({id:m.mode,mean:+m.meanContribution.toFixed(3),lap:+m.laplacianMAD.toFixed(3),seedMAD:+m.seedVariationMAD.toFixed(3),delta:+m.changeFromCurrentMAD.toFixed(3)}))})),null,2));
