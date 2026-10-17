/** Boards from native images; labels distinguish independent replays from held fields. */
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
const closer=process.argv.includes('--closer'),base=resolve('artifacts/plan-codex-2026-10-16/3.1'),root=join(base,'framing-finish'),out=join(base,closer?'closer-camera-release/boards':'framing-finish/boards');await mkdir(out,{recursive:true});
const final=JSON.parse(await readFile(join(root,'final/report.json'))),heights=JSON.parse(await readFile(join(root,'final/review.json')));
const style='*{box-sizing:border-box}body{margin:0;padding:16px;width:1320px;background:#141416;color:#eee;font:16px system-ui}h1{font-size:25px;margin:0 0 8px}p{color:#bbb;margin:0 0 16px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}figure{margin:0}figcaption{padding:6px 0 9px}img{display:block;width:100%}';
const image=async(path,label)=>`<figure><figcaption>${label}</figcaption><img src="data:image/png;base64,${(await readFile(path)).toString('base64')}"></figure>`;
const files=[];
const save=async(name,title,note,cells,wide=false)=>{files.push({name,wide});await writeFile(join(out,name+'.html'),`<!doctype html><meta charset="utf-8"><style>${style}${wide?'body{width:1980px}.grid{grid-template-columns:repeat(3,1fr)}':''}</style><h1>${title}</h1><p>${note}</p><div class="grid">${cells.join('')}</div>`);};
const nine=final.scenes.filter(s=>s.kind!=='source');
const closerIds=['torche','brasier','foyer','bois'];
await save('overview','Neuf cadrages · '+(closer?'vues retenues':'état des hauteurs du lot 3.1'),'Fluide 1280×900/DPR1, rendus à 6 s ; hauteurs de la série 941a640 à 3/6 s. '+(closer?'Quatre vues rapprochées validées à champs figés ; réglages simulés inchangés. ':'')+'Braise et Fumée froide restent basses, Nappe conserve son stock fini. Couleur/détail globaux encore ouverts. Les scalaires sont visuels.',await Promise.all(nine.map(s=>image(closer&&closerIds.includes(s.id)?join(base,'closer-camera-r2',s.id+'-6s-after.png'):join(root,'final',s.id+'-6s-beauty.png'),s.label+' · moyenne '+(heights.scenes.find(h=>h.id===s.id).meanTip*100).toFixed(1)+' %'))),true);
if(closer){for(const id of closerIds)await copyFile(join(base,'closer-camera-r2/boards',id+'.png'),join(out,id+'.png'));await copyFile(join(base,'piece-camera-fov38-r2/boards/piece.png'),join(out,'piece.png'));}
for(const id of closer?[]:['brasier','animated-jet','vortex','impulse']){
 const beforeFolder=id==='brasier'?'guided-height/final':'source-order/heights',before=JSON.parse(await readFile(join(base,beforeFolder,'report.json')));
 const cells=[];
 for(const [target,view] of [[3,'beauty'],[6,'beauty'],[6,'temperature']])for(const [label,folder,report] of [['Avant',join(base,beforeFolder),before],['Après',join(root,'final'),final]]){
  const c=report.scenes.find(s=>s.id===id).captures.find(c=>c.target===target);cells.push(await image(join(folder,id+'-'+target+'s-'+view+'.png'),label+' · '+(view==='beauty'?'rendu':'Température VFX')+' · '+c.time.toFixed(3)+' s'));
 }
 await save(id,final.scenes.find(s=>s.id===id).label+' · hauteur et cadrage','Deux replays froids indépendants, mêmes source, force et caméra ; domaines ou flottabilité de recette différents. Fluide 1280×900/DPR1. Aucun modèle physique qualifié.',cells);
}
const sourceScenes=final.scenes.filter(s=>s.kind==='source');
await save('sources','Quatre Sources · état final','Trois sources chaudes recadrées. Fumée soufflée froide/horizontale inchangée ; préférence de hauteur encore en attente. Images à 6 s, moyennes 3/6 s. Couleur globale ouverte.',await Promise.all(sourceScenes.map(s=>image(join(root,'final',s.id+'-6s-beauty.png'),s.label+' · '+(heights.scenes.find(h=>h.id===s.id).meanTip*100).toFixed(1)+' %'))));
const browser=await chromium.launch({channel:'chrome',headless:true});
try{const page=await browser.newPage({deviceScaleFactor:1});for(const f of files){await page.setViewportSize({width:f.wide?1980:1320,height:900});await page.goto(pathToFileURL(join(out,f.name+'.html')).href);await page.locator('img').evaluateAll(images=>Promise.all(images.map(i=>i.decode())));await page.screenshot({path:join(out,f.name+'.png'),fullPage:true});}}finally{await browser.close();}
console.log(out);
