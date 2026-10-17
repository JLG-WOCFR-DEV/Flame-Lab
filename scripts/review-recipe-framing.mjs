/** Independent half decoder over the explicit native QA receipts. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
const stage=process.env.FLAME_QA_STAGE??'candidate-1',root=resolve(process.env.FLAME_QA_OUTPUT??`artifacts/plan-codex-2026-10-16/3.1/${stage}`);
const report=JSON.parse(await readFile(join(root,'report.json'),'utf8'));
const half=b=>{const sign=b&32768?-1:1,e=(b>>10)&31,m=b&1023;return e===31?m?NaN:sign*Infinity:sign*(e===0?m*2**-24:(1024+m)*2**(e-25));};
const thresholds=[.03,.1,.25,1],scenes=[];let valuesRead=0;
for(const scene of report.scenes){
  const captures=[];
  for(const capture of scene.captures){
    const data=gunzipSync(await readFile(join(root,`${scene.id}-${capture.target}s-dye.bin.gz`)));
    assert.equal(createHash('sha256').update(data).digest('hex'),capture.sha256);
    const [nx,ny,nz]=capture.grid,pitch=capture.bytesPerRow;assert.equal(data.length,pitch*ny*nz);
    const rows=Array.from({length:ny},()=>({maxTemperature:0,maxDensity:0,density:0}));
    for(let z=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
      const offset=(z*ny+y)*pitch+x*8,channels=[0,1,2,3].map(c=>half(data.readUInt16LE(offset+c*2)));
      assert(channels.every(Number.isFinite));valuesRead+=4;
      rows[y].maxTemperature=Math.max(rows[y].maxTemperature,channels[1]);rows[y].density+=Math.max(0,channels[0]);
      rows[y].maxDensity=Math.max(rows[y].maxDensity,channels[0]);
    }
    const tips=Object.fromEntries(thresholds.map(t=>[t,rows.reduce((top,r,y)=>r.maxTemperature>=t?(y+.5)/ny:top,null)]));
    const mass=rows.reduce((sum,r)=>sum+r.density,0);let accumulated=0,density99=null;
    for(let y=0;y<ny;y++){accumulated+=rows[y].density;if(mass>0&&density99===null&&accumulated>=mass*.99)density99=(y+.5)/ny;}
    for(let y=0;y<ny;y++)assert.equal(rows[y].maxTemperature,capture.rows[y].maxTemperature);
    const peakDensity=Math.max(...rows.map(r=>r.maxDensity)),topDensity=Math.max(...rows.slice(-2).map(r=>r.maxDensity));
    for(let y=0;y<ny;y++)if(capture.rows[y].maxDensity!==undefined)assert.equal(rows[y].maxDensity,capture.rows[y].maxDensity);
    captures.push({target:capture.target,time:capture.time,tips,density99,topTemperature:Math.max(...rows.slice(-2).map(r=>r.maxTemperature)),peakDensity,topDensity,topDensityRatio:peakDensity>0?topDensity/peakDensity:0});
  }
  const metric=scene.captures[0].controls.fireIntensity>0?'temperature>=0.1':'density 99%';
  const meanTip=captures.reduce((sum,c)=>sum+(metric==='temperature>=0.1'?c.tips[.1]??0:c.density99??0),0)/captures.length;
  scenes.push({id:scene.id,label:scene.label,metric,meanTip,meanWithinTarget:meanTip>=.5&&meanTip<=.65,
    topBelowDiagnosticRed:captures.every(c=>c.topTemperature<.03),captures});
}
const result={method:'independent-half-recipe-height-review-v1',stage,result:'PASS',valuesRead,
  scope:'Explicit paused dye receipts only. Temperature is a VFX scalar; fixed thresholds are visual proxies, not physical temperatures. Look requires native images.',scenes};
await writeFile(join(root,'review.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({stage,valuesRead,scenes:scenes.map(({id,meanTip,meanWithinTarget,topBelowDiagnosticRed})=>({id,meanTip,meanWithinTarget,topBelowDiagnosticRed}))}));
