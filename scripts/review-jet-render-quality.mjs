import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {sha256} from './build-provenance/identity.mjs';
const root=resolve(process.argv[2]),data=await readFile(join(root,'report.json')),report=JSON.parse(data);assert.equal(report.status,'pass');assert.deepEqual(report.errors,[]);assert.equal(report.sourceBefore.value,report.sourceAfter.value);
const review={method:'jet-render-quality-received-png-review-v1',reportSha256:sha256(data),interpretation:'8-bit output pixels. Dense 160-step scale-1 image is an approximate rendering reference of the same simulated fields, not a physical truth or automatic aesthetic oracle.',cases:[]};
for(const c of report.cases){assert.deepEqual(c.fieldHashesBefore,c.fieldHashesAfter);assert.equal(c.controlsRestored,true);assert.equal(c.loopRestored,true);assert.equal(c.activeComposite,'transmittance');assert.equal(c.domainBoundsWired,true);assert.equal(c.scratch.allocated,c.scratch.destroyed);assert(c.scratch.bytes<=32*1024*1024);const decoded=new Map();
 for(const r of c.records){const bytes=await readFile(join(root,r.png.file)),p=utilsBundle.PNG.sync.read(bytes);assert.equal(sha256(bytes),r.png.sha256);assert.equal(sha256(p.data),r.png.pixelSha256);assert.equal(p.width,1280);assert.equal(p.height,640);assert(r.renderCalls>=3);decoded.set(r,p);}
 for(const bg of [...new Set(c.records.map(r=>r.background))]){const records=c.records.filter(r=>r.background===bg),find=mode=>decoded.get(records.find(r=>r.mode===mode&&r.seed===101&&!r.repeat)),empty=find('empty'),ref=find('reference'),current=find('current'),w=ref.width,h=ref.height;assert.equal(sha256(current.data),sha256(find('rollback').data));
  const masks={effect:new Uint8Array(w*h),ref:new Uint8Array(w*h)};let count=0;for(let i=0;i<w*h;i++){masks.effect[i]=Math.max(...[0,1,2].map(k=>Math.max(Math.abs(ref.data[i*4+k]-empty.data[i*4+k]),Math.abs(current.data[i*4+k]-empty.data[i*4+k]))))>4?1:0;masks.ref[i]=Math.max(...[0,1,2].map(k=>Math.abs(ref.data[i*4+k]-empty.data[i*4+k])))>4?1:0;count+=masks.effect[i];}assert(count>100);
  const modes=records.filter(r=>!r.repeat&&r.seed===101&&!['empty','rollback'].includes(r.mode)).map(r=>r.mode),row={quality:c.quality,steps:c.steps,background:bg,maskPixels:count,modes:[]},plate=new utilsBundle.PNG({width:1024,height:1280});
  const luma=p=>{const a=new Float64Array(w*h);for(let i=0;i<a.length;i++)a[i]=.2126*(p.data[i*4]-empty.data[i*4])+.7152*(p.data[i*4+1]-empty.data[i*4+1])+.0722*(p.data[i*4+2]-empty.data[i*4+2]);return a;},refL=luma(ref);
  for(const [m,mode]of modes.entries()){const rs=records.filter(r=>r.mode===mode&&!r.repeat),p=find(mode),repeat=decoded.get(records.find(r=>r.mode===mode&&r.repeat));assert.equal(sha256(p.data),sha256(repeat.data));const a=luma(p);let mean=0,lap=0,lapN=0,error=0,temporal=0,outside=0,affected=0;
   for(let i=0;i<a.length;i++){const affect=Math.max(...[0,1,2].map(k=>Math.abs(p.data[i*4+k]-empty.data[i*4+k])))>4;if(affect){affected++;if(!masks.ref[i])outside++;}if(!masks.effect[i])continue;mean+=a[i];error+=Math.abs(a[i]-refL[i]);if(i%w>0&&i%w<w-1&&i>=w&&i<w*(h-1)){lap+=Math.abs(4*a[i]-a[i-1]-a[i+1]-a[i-w]-a[i+w]);lapN++;}}
   for(const r of rs.slice(1)){const b=luma(decoded.get(r));for(let i=0;i<a.length;i++)if(masks.effect[i])temporal+=Math.abs(a[i]-b[i]);}
   row.modes.push({mode,controls:rs[0].controls,receivedAAExact:true,meanContribution:mean/count,laplacianMAD:lap/lapN,referenceMAD:error/count,seedVariationMAD:temporal/count/(rs.length-1),affectedPixels:affected,outsideReferenceMaskPixels:outside});
   // Fixed 1:1 crop; 2 columns × 4 rows. No sharpen or resizing.
   const dx=(m%2)*512,dy=Math.floor(m/2)*320;for(let y=0;y<320;y++)for(let x=0;x<512;x++)p.data.copy(plate.data,4*((dy+y)*plate.width+dx+x),4*((224+y)*w+256+x),4*((224+y)*w+256+x)+4);
  }
  const file=`contact-${c.quality}-${c.steps}-${bg.slice(1)}.png`;await writeFile(join(root,file),utilsBundle.PNG.sync.write(plate));row.contact={file,order:modes,crop:[256,224,512,320],columns:2};review.cases.push(row);
 }
}
await writeFile(join(root,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify(review.cases.map(c=>({quality:c.quality,steps:c.steps,bg:c.background,modes:c.modes.map(m=>({id:m.mode,mean:+m.meanContribution.toFixed(2),lap:+m.laplacianMAD.toFixed(3),refMAD:+m.referenceMAD.toFixed(3),seedMAD:+m.seedVariationMAD.toFixed(3)}))})),null,2));
