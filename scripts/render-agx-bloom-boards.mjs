/** Assemble unmodified native captures; decode them only for explicit bloom QA. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve, relative } from 'node:path';
import { chromium } from 'playwright';
const root=resolve(process.env.FLAME_QA_OUTPUT??'artifacts/plan-codex-2026-10-16/2.4/native-final');
const report=JSON.parse(await readFile(join(root,'report.json'),'utf8'));
const labels={default:'Flamme au sol',bois:'Foyer de bois',torche:'Torche'};
const style='<style>*{box-sizing:border-box}body{margin:0;padding:20px;width:1320px;background:#141416;color:#eee;font:14px system-ui}h1{margin:0 0 8px;font-size:24px}p{color:#bbb;margin:0 0 14px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}figure{margin:0}figcaption{padding:8px 0}img{display:block;width:100%;height:auto}</style>';
const cells=captures=>captures.flatMap(c=>['before','tone'].map(mode=>`<figure><figcaption>${mode==='before'?'ACES · avant':'AgX · candidat, émission ×2,5'} · ${c.actualTime.toFixed(3)} s</figcaption><img src="${c.scene}-${c.target}s-${mode}.png"></figure>`)).join('');
for(const scene of Object.keys(labels)){
  await writeFile(join(root,`board-${scene}.html`),`<!doctype html><meta charset="utf-8">${style}<h1>${labels[scene]} · ACES / AgX</h1><p>Fluide, 1280 × 900, champs et caméra identiques. AgX : exposition ${scene==='default'?'1':'0,9'}, contraste 1, halo 0,05 / seuil 0,6. Candidat à juger, recettes inchangées.</p><div class="grid">${cells(report.scenes.filter(c=>c.scene===scene))}</div>`);
}
await writeFile(join(root,'overview.html'),`<!doctype html><meta charset="utf-8">${style}<h1>Lot 2.4 · choix du rendu</h1><p>À gauche : ACES actuel. À droite : AgX recalé, halo du volume seul. Même état simulé dans chaque paire ; couleurs 2.3 neutres. Les nouvelles valeurs restent un candidat.</p><div class="grid">${cells(report.scenes.filter(c=>c.target===6))}</div>`);
const origin='http://127.0.0.1:5199/'+relative(resolve('.'),root).replaceAll('\\','/');
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
  const page=await browser.newPage({viewport:{width:1320,height:1000},deviceScaleFactor:1});
  for(const name of (process.argv.includes('--pixels-only')?[]:[...Object.keys(labels).map(s=>'board-'+s),'overview'])){
    await page.goto(`${origin}/${name}.html`);
    await page.locator('img').evaluateAll(images=>Promise.all(images.map(image=>image.decode())));
    await page.screenshot({path:join(root,`${name}.png`),fullPage:true});
  }
  await page.goto(`${origin}/overview.html`);
  const bloom=[];
  for(const c of report.scenes){
    const result=await page.evaluate(async({stem,origin})=>{
      const decode=async suffix=>{const image=new Image();image.src=`${origin}/${stem}-${suffix}.png`;await image.decode();
        const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
        const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);return {w:image.width,h:image.height,data:ctx.getImageData(0,0,image.width,image.height).data};};
      const a=await decode('tone'),b=await decode('no-bloom');let max=0,changed=0,farMax=0;
      for(let y=0;y<a.h;y++)for(let x=0;x<a.w;x++)for(let k=0;k<3;k++){
        const index=(y*a.w+x)*4+k,d=Math.abs(a.data[index]-b.data[index]);max=Math.max(max,d);if(d)changed++;
        if((x>=40&&x<100&&y>=a.h-100&&y<a.h-40)||(x>=a.w-130&&x<a.w-70&&y>=100&&y<160))farMax=Math.max(farMax,d);
      }return {max,changed,farMax};
    },{stem:`${c.scene}-${c.target}s`,origin});
    bloom.push({scene:c.scene,target:c.target,...result,remoteWithinOneCode:result.farMax<=1});
  }
  await writeFile(join(root,'bloom-pixels.json'),JSON.stringify({method:'explicit-png-bloom-roi-v1',bloom},null,2)+'\n');
  console.log(JSON.stringify({boards:4,bloom}));
  assert(bloom.every(row=>row.remoteWithinOneCode),'remote one-code QA guard exceeded; inspect recorded PNG differences');
}finally{await browser.close();}
