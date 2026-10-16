import{readFile,writeFile,mkdir}from'node:fs/promises';import{resolve,join}from'node:path';import{pathToFileURL}from'node:url';import{chromium}from'playwright';
const root=resolve('artifacts/plan-codex-2026-10-16/4.1'),out=join(root,'boards');await mkdir(out,{recursive:true});
const before=JSON.parse(await readFile(join(root,'before-fixed/report.json'),'utf8')),after=JSON.parse(await readFile(join(root,'candidate-4/report.json'),'utf8'));
const style='*{box-sizing:border-box}body{margin:0;padding:20px;width:1320px;background:#141416;color:#eee;font:14px system-ui}h1{font-size:24px;margin:0 0 8px}p{color:#bbb;margin:0 0 18px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}figure{margin:0}figcaption{padding:8px 0}img{display:block;width:100%;height:auto}';
const pages=[];
for(const kind of['floor','object','film']){
 const label={floor:'Sol',object:'Objet',film:'Nappe froide'}[kind],cells=[];
 for(const phase of['held','released'])for(const[folder,data]of[['before-fixed',before],['candidate-4',after]]){
  const t=data.targets.find(t=>t.kind===kind),time=t[phase].records.at(-1).time;
  cells.push(`<figure><figcaption>${folder==='before-fixed'?'Avant':'Après'} · ${phase==='held'?'clic maintenu':'après relâchement'} · ${time.toFixed(3)} s</figcaption><img src="../${folder}/${kind}-${phase}.png"></figure>`);
 }
 const file=`target-${kind}`;pages.push(file);await writeFile(join(out,file+'.html'),`<!doctype html><meta charset="utf-8"><style>${style}</style><h1>Lance · ${label}</h1><p>Vrais gestes sur trois cibles, Fluide/DPR1. Préparations indépendantes ; temps réels des traces CPU proches de la capture, aucune retouche des images. Sources Bois et Nappe désactivées par leur timeline ; la nappe est froide avant chaque appui.</p><div class="grid">${cells.join('')}</div>`);
}
try{const refs=JSON.parse(await readFile(join(root,'references/report.json'),'utf8'));if(refs.result==='PASS')for(const scene of['default','bois','torche']){
 const cells=[3,6].flatMap(time=>[false,true].map(enhanced=>{const c=refs.scenes.find(r=>r.scene===scene&&r.enhanced===enhanced).captures.find(c=>c.time===time);return `<figure><figcaption>${enhanced?'Après':'Jet historique'} · ${time.toFixed(3)} s</figcaption><img src="../references/${c.file}"></figure>`;}));
 const file=`reference-${scene}`;pages.push(file);await writeFile(join(out,file+'.html'),`<!doctype html><meta charset="utf-8"><style>${style}</style><h1>Référence ${scene} · Lance actif</h1><p>Fluide 1280×900, DPR1, caméra fixe et mêmes recettes historiques redémarrées à zéro. Jet tenu de 2 à 6 s ; ancien chemin optionnel contre enveloppe nouvelle, sans tremblement. Les champs évoluent avec les entrées du jet.</p><div class="grid">${cells.join('')}</div>`);
}}catch(e){if(e.code!=='ENOENT')throw e;}
const browser=await chromium.launch({channel:'chrome',headless:true});try{const page=await browser.newPage({viewport:{width:1320,height:1000},deviceScaleFactor:1});for(const file of pages){await page.goto(pathToFileURL(join(out,file+'.html')).href);await page.locator('img').evaluateAll(images=>Promise.all(images.map(i=>i.decode())));await page.screenshot({path:join(out,file+'.png'),fullPage:true});}}finally{await browser.close();}console.log('[flamethrower-boards] '+pages.length+' sheets rendered.');
