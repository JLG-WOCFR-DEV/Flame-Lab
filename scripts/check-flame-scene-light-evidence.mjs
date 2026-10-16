import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {sha256} from './build-provenance/identity.mjs';
import {evaluateSceneLightCampaign,evaluateSceneLightCost} from './lib/flame-scene-light-campaign.mjs';
const path=resolve(process.argv[2]||'output/playwright/flame-scene-light/roadmap-2026-10-10-r8'),bytes=await readFile(join(path,'report.json')),r=JSON.parse(bytes);
const outcome=evaluateSceneLightCampaign(r),comparisons=[];
for(const s of r.scenes){const decoded=[];
 for(const d of s.records){assert(/^[a-z0-9-]+\.png$/.test(d.image.file));const image=await readFile(join(path,d.image.file));assert.equal(sha256(image),d.image.sha256);const png=utilsBundle.PNG.sync.read(image);assert.equal(png.width,1280);assert.equal(png.height,640);decoded.push(png)}
 const [off,on,after]=decoded;assert.deepEqual(off.data,after.data);let sum=0,max=0,changed=0;
 for(let i=0;i<off.data.length;i+=4){let c=false;for(let k=0;k<3;k++){const d=Math.abs(off.data[i+k]-on.data[i+k]);sum+=d;max=Math.max(max,d);c||=d>0}if(c)changed++}
 comparisons.push({scene:s.kind,quality:s.quality,rgbCodeMeanAbsoluteDifference:sum/(off.width*off.height*3),maxChannelDifference:max,changedPixelFraction:changed/(off.width*off.height),rollbackExact:true,cost:s.cost?evaluateSceneLightCost(s.cost,s.quality):null});
}
const review={method:'received-scene-light-evidence-review-v1',reportSha256:sha256(bytes),outcome,images:30,comparisons,physicalQualification:false,appFpsCertified:false};
await writeFile(join(path,'received-review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify(review,null,2));
