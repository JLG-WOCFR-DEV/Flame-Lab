import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
const stage=process.env.FLAME_QA_STAGE??'candidate-1',root=resolve('artifacts/plan-codex-2026-10-16/3.1'),out=join(root,`boards-${stage}`);await mkdir(out,{recursive:true});
const before=JSON.parse(await readFile(join(root,'before/report.json'),'utf8')),after=JSON.parse(await readFile(join(root,stage,'report.json'),'utf8'));
const style='*{box-sizing:border-box}body{margin:0;padding:20px;background:#141416;color:#eee;font:14px system-ui;width:1980px}h1{margin:0 0 8px;font-size:24px}p{color:#bbb;margin:0 0 18px}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}.pair{grid-template-columns:1fr 1fr}figure{margin:0}figcaption{padding:8px 0}img{display:block;width:100%;height:auto}';
for(const [folder,data]of [['before',before],[stage,after]]){
  const cells=data.scenes.map(s=>{const c=s.captures.find(c=>c.target===6);return `<figure><figcaption>${s.label} · ${c.time.toFixed(3)} s</figcaption><img src="../${folder}/${s.id}-6s-beauty.png"></figure>`;});
  await writeFile(join(out,`overview-${folder}.html`),`<!doctype html><meta charset="utf-8"><style>${style}</style><h1>Échelle et cadrage · ${folder==='before'?'avant':'candidat'}</h1><p>Neuf recettes natives en Fluide, viewport 1280×900 / DPR1. Les valeurs des scènes sont celles réellement exécutées ; les champs évoluent avec les nouveaux réglages.</p><div class="grid">${cells.join('')}</div>`);
}
for(const id of ['bois','torche']){
  const b=before.scenes.find(s=>s.id===id),a=after.scenes.find(s=>s.id===id);
  const cells=[3,6].flatMap(t=>[['before',b],[stage,a]].map(([folder,s])=>{const c=s.captures.find(c=>c.target===t);return `<figure><figcaption>${folder==='before'?'Avant':'Candidat'} · ${c.time.toFixed(3)} s</figcaption><img src="../${folder}/${id}-${t}s-beauty.png"></figure>`;}));
  await writeFile(join(out,`board-${id}.html`),`<!doctype html><meta charset="utf-8"><style>${style}body{width:1320px}</style><h1>${a.label} · échelle et cadrage</h1><p>Deux préparations indépendantes. Les temps simulés réels sont indiqués ; les sources et réglages de recette diffèrent.</p><div class="grid pair">${cells.join('')}</div>`);
}
const legacy=JSON.parse(await readFile(join(root,'legacy-final/report.json'),'utf8'));
const old=JSON.parse(await readFile(resolve(root,'../2.1/before/report.json'),'utf8')).scenes.find(s=>s.scene==='default');
const defaults=old.captures.flatMap(c=>['before','after'].map(side=>`<figure><figcaption>${side==='before'?'Référence':'Moteur courant, réglages neutres'} · ${c.capturedAtSimulationTime.toFixed(3)} s</figcaption><img src="${side==='before'?`../../2.1/candidate/default-${c.target}s-off.png`:`../legacy-final/default-${c.target}s.png`}"></figure>`));
await writeFile(join(out,'board-default.html'),`<!doctype html><meta charset="utf-8"><style>${style}body{width:1320px}</style><h1>Flamme au sol · contrôle historique inchangé</h1><p>Champs et caméra restaurés. Les six A/A historiques relus sont exacts (${legacy.result}) ; les nouvelles présentations ne sont pas appliquées aux anciennes scènes.</p><div class="grid pair">${defaults.join('')}</div>`);
const sources=JSON.parse(await readFile(join(root,'sources-final/report.json'),'utf8'));
await writeFile(join(out,'sources.html'),`<!doctype html><meta charset="utf-8"><style>${style}body{width:1320px}</style><h1>Quatre recettes de sources · nouveaux cadrages</h1><p>Caméras natives à 42°, repère A et présentation. Les opérateurs, forces et trajectoires de source restent inchangés ; aucune validation de hauteur générale déduite.</p><div class="grid pair">${sources.scenes.map(s=>{const c=s.captures.find(c=>c.target===6);return `<figure><figcaption>${s.label} · ${c.time.toFixed(3)} s</figcaption><img src="../sources-final/${s.id}-6s-beauty.png"></figure>`;}).join('')}</div>`);
const browser=await chromium.launch({channel:'chrome',headless:true});
try{const page=await browser.newPage({viewport:{width:1980,height:900},deviceScaleFactor:1});
  for(const file of [`overview-before`,`overview-${stage}`,'board-default','board-bois','board-torche','sources']){
    await page.setViewportSize({width:file.startsWith('overview')?1980:1320,height:900});
    await page.goto(pathToFileURL(join(out,`${file}.html`)).href);await page.locator('img').evaluateAll(images=>Promise.all(images.map(i=>i.decode())));await page.screenshot({path:join(out,`${file}.png`),fullPage:true});
  }
}finally{await browser.close();}
console.log('[recipe-framing-boards] two 3×3 sheets and native wood/torch pairs complete.');
