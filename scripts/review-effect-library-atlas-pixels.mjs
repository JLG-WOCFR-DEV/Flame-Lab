/** Decode the delivered WebP pixels, independently of the bake's raw-frame hashes. */
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { chromium } from 'playwright';
import { EFFECT_LIBRARY } from '../src/workbench/effectLibrary.ts';
const folder=resolve(process.argv[2]??'public/effect-library'),out=resolve(process.env.FLAME_QA_OUTPUT??'artifacts/plan-codex-2026-10-16/3.3/release');await mkdir(out,{recursive:true});
const rows=[],browser=await chromium.launch({channel:'chrome',headless:true});
try{const page=await browser.newPage();for(const e of EFFECT_LIBRARY){
  const load=async name=>{try{return await readFile(join(folder,name));}catch(error){if(error.code!=='ENOENT'||e.id!=='bougie')throw error;return readFile(join('public/effect-library',name));}};
  const poster=await load(`${e.id}.webp`),atlas=await load(`${e.id}-atlas.webp`);
  const pixels=await page.evaluate(async({poster,atlas})=>{
    const image=async data=>{const i=new Image();i.src=`data:image/webp;base64,${data}`;await i.decode();return i;},p=await image(poster),a=await image(atlas);
    const canvas=document.createElement('canvas');canvas.width=a.width;canvas.height=a.height;const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(a,0,0);
    const hashes=[];let minAlpha=255;
    for(let f=0;f<48;f++){const data=ctx.getImageData(f%8*256,Math.floor(f/8)*256,256,256).data;let h=2166136261;for(let n=0;n<data.length;n++){h=Math.imul(h^data[n],16777619);if(n%4===3)minAlpha=Math.min(minAlpha,data[n]);}hashes.push(h>>>0);}
    return {poster:[p.width,p.height],atlas:[a.width,a.height],distinctDecodedFrames:new Set(hashes).size,minAlpha,hashes,hashMethod:'fnv1a32-over-decoded-RGBA8'};
  },{poster:poster.toString('base64'),atlas:atlas.toString('base64')});
  assert.deepEqual(pixels.poster,[640,640]);assert.deepEqual(pixels.atlas,[2048,1536]);assert(pixels.distinctDecodedFrames>=40,`${e.id}: compressed atlas must still animate`);assert.equal(pixels.minAlpha,255);
  assert(poster.length<=102400&&atlas.length<=1048576);rows.push({id:e.id,posterBytes:poster.length,atlasBytes:atlas.length,...pixels});
}}finally{await browser.close();}
const report={result:'PASS',method:'decoded-webp-library-pixels-v1',scope:'Actual compressed media pixels; distinct raw engine frames are attested separately before the four-frame loop dissolve.',recipes:rows};
await writeFile(join(out,'atlas-pixels.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({result:'PASS',recipes:rows.map(e=>({id:e.id,distinctDecodedFrames:e.distinctDecodedFrames}))}));
