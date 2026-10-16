import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
const root=resolve('artifacts/plan-codex-2026-10-16/2.3');
const out=resolve(process.env.FLAME_QA_OUTPUT??join(root,'native-r5'));
const browser=await chromium.launch({channel:'chrome',headless:true});
const records=[];
try{
  const page=await browser.newPage();
  for(const scene of ['default','bois','torche'])for(const time of [3,6]){
    const paths=[join(root,'legacy-isolation-r2',`${scene}-${time}s-off.png`),join(out,`${scene}-${time}s-neutral.png`)];
    const inputs=await Promise.all(paths.map(async path=>'data:image/png;base64,'+(await readFile(path)).toString('base64')));
    const diff=await page.evaluate(async urls=>{
      const images=await Promise.all(urls.map(url=>new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=reject;i.src=url;})));
      const pixels=images.map(i=>{const canvas=document.createElement('canvas');canvas.width=i.width;canvas.height=i.height;
        const c=canvas.getContext('2d');c.drawImage(i,0,0);return c.getImageData(0,0,i.width,i.height).data;});
      if(images[0].width!==images[1].width||images[0].height!==images[1].height)throw Error('PNG sizes differ');
      let maxAbs=0,sum=0,channels=0;const first=[];
      for(let i=0;i<pixels[0].length;i++){const d=Math.abs(pixels[0][i]-pixels[1][i]);if(d){channels++;sum+=d;maxAbs=Math.max(maxAbs,d);
        if(first.length<12)first.push({x:Math.floor(i/4)%images[0].width,y:Math.floor(i/4/images[0].width),channel:i%4,a:pixels[0][i],b:pixels[1][i]});}}
      return{width:images[0].width,height:images[0].height,maxAbs,sum,channels,first};
    },inputs);
    records.push({scene,time,...diff});
  }
}finally{await browser.close();}
await writeFile(join(out,'neutral-pixel-review.json'),JSON.stringify(records,null,2)+'\n');
console.log(JSON.stringify(records));
