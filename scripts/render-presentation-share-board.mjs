/** Review decoded native media, without running the simulation or altering the files. */
import assert from 'node:assert/strict';import{mkdir,readFile,writeFile}from'node:fs/promises';import{join,resolve}from'node:path';import{createHash}from'node:crypto';import{chromium}from'playwright';
const root=resolve('artifacts/plan-codex-2026-10-16/4.9'),stage=process.env.FLAME_QA_STAGE??'after',out=join(root,`review-${stage}`);await mkdir(out,{recursive:true});
const url=async(path,type='image/png')=>`data:${type};base64,${(await readFile(path)).toString('base64')}`;
const browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1500,height:1500},deviceScaleFactor:1});
const report={method:'native-share-media-review-v1',photos:[],frames:[]};
try{
 for(const scene of['default','bois','torche']){
  const src=await url(join(root,'after',`${scene}-photo.png`));
  const decoded=await page.evaluate(src=>new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>{const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const x=c.getContext('2d');x.drawImage(i,0,0);const d=x.getImageData(0,0,c.width,c.height).data;let nonblack=0,max=0;for(let p=0;p<d.length;p+=4){const v=Math.max(d[p],d[p+1],d[p+2]);max=Math.max(max,v);if(v>20)nonblack++;}resolve({width:i.width,height:i.height,nonblack,max});};i.onerror=reject;i.src=src;}),src);
  assert(decoded.width>1000&&decoded.height>800);assert(decoded.nonblack>1000);report.photos.push({scene,...decoded});
 }
 await page.setContent('<video muted playsinline></video>');
 const video=await url(join(root,stage,'clip.webm'),'video/webm');
 report.video=await page.evaluate(src=>new Promise((resolve,reject)=>{const v=document.querySelector('video');v.onloadeddata=()=>resolve({width:v.videoWidth,height:v.videoHeight,duration:Number.isFinite(v.duration)?v.duration:null});v.onerror=()=>reject(Error(v.error?.message??'Video decode failed'));v.src=src;v.load();}),video);
 for(const time of[.05,.8,2.4,4.7]){
  const frame=await page.evaluate(time=>new Promise((resolve,reject)=>{const v=document.querySelector('video');v.onseeked=()=>{try{const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;const x=c.getContext('2d');x.drawImage(v,0,0);const d=x.getImageData(0,0,c.width,c.height).data;let nonblack=0,max=0;for(let p=0;p<d.length;p+=4){const value=Math.max(d[p],d[p+1],d[p+2]);max=Math.max(max,value);if(value>20)nonblack++;}resolve({time:v.currentTime,width:c.width,height:c.height,nonblack,max,png:c.toDataURL('image/png').split(',')[1]});}catch(e){reject(e);}};v.currentTime=time;}),time);
  const bytes=Buffer.from(frame.png,'base64');delete frame.png;frame.requestedTime=time;frame.sha256=createHash('sha256').update(bytes).digest('hex');frame.file=`clip-${time}.png`;await writeFile(join(out,frame.file),bytes);report.frames.push(frame);
 }
 await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
 const cell=async(path,label)=>`<figure><img src="${await url(path)}"><figcaption>${label}</figcaption></figure>`;
 const style='<style>body{margin:0;padding:22px;background:#0c0c0f;color:#f4f4f5;font:16px system-ui}h1{font-size:24px}main{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}figure{margin:0}img{width:100%;display:block}figcaption{padding:6px 0;color:#aaa}h2{grid-column:1/-1;margin:16px 0 0;font-size:18px}</style>';
 let html=style+'<h1>Photo / clip — trois scènes fixes</h1><p>Mêmes champs et caméras, à 3 s. Les photos HQ utilisent le chemin existant à 96 pas.</p><main>';
 for(const scene of['default','bois','torche']){html+=`<h2>${scene}</h2>`;html+=await cell(join(root,'before',`${scene}-3s.png`),'Avant');html+=await cell(join(root,'after',`${scene}-3s.png`),'Après : rendu exact');html+=await cell(join(root,'after',`${scene}-photo.png`),'Photo PNG téléchargée');}html+='</main>';await page.setContent(html);await page.locator('img').evaluateAll(images=>Promise.all(images.map(i=>i.decode())));await page.screenshot({path:join(out,'photos.png'),fullPage:true});await writeFile(join(out,'photos.html'),html);
 let motion=style+'<h1>Clip natif — quatre images décodées</h1><main>';for(const frame of report.frames)motion+=await cell(join(out,frame.file),`${frame.time.toFixed(2)} s · ${frame.nonblack} pixels >20`);motion+='</main>';await page.setContent(motion);await page.locator('img').evaluateAll(images=>Promise.all(images.map(i=>i.decode())));await page.screenshot({path:join(out,'clip.png'),fullPage:true});await writeFile(join(out,'clip.html'),motion);
 assert(report.frames.every(f=>f.nonblack>1000),'The clip must contain the scene, not a black canvas');
 assert(report.frames.every(f=>Math.abs(f.time-f.requestedTime)<.1),'The clip must reach every requested decode time through 4.7 seconds');
 assert(new Set(report.frames.map(f=>f.sha256)).size>1,'The running scene must produce distinct video frames');
 console.log(JSON.stringify({result:'PASS',video:report.video,frames:report.frames.map(({png,...f})=>f)}));
}finally{await browser.close();}
