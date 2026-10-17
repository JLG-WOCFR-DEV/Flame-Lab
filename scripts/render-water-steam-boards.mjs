import{mkdir,readFile,writeFile}from'node:fs/promises';import{resolve,join}from'node:path';import{pathToFileURL}from'node:url';import{chromium}from'playwright';
const root=resolve('artifacts/plan-codex-2026-10-16/4.4'),candidate=process.env.FLAME_QA_CANDIDATE??'water-polished',out=join(root,'boards');await mkdir(out,{recursive:true});
const before=JSON.parse(await readFile(join(root,'legacy-fixed/report.json'),'utf8')),after=JSON.parse(await readFile(join(root,candidate,'report.json'),'utf8'));
if(before.result!=='PASS'||after.result!=='PASS')throw Error('Only qualified native reports can be compared');
const style='*{box-sizing:border-box}body{margin:0;padding:24px;width:1320px;background:#141316;color:#eee;font:15px system-ui}h1{font-size:26px;margin:0 0 9px}p{color:#bbb;line-height:1.5;margin:0 0 18px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:13px}figure{margin:0}img{width:100%;display:block;border:1px solid #444}figcaption{padding:7px 0;color:#ccc}';
for(const id of['default','bois','bougie']){
 const title={default:'Flamme au sol',bois:'Foyer de bois',bougie:'Bougie'}[id],cells=[];
 for(const phase of['before','early','after'])for(const[folder,report]of[['legacy-fixed',before],[candidate,after]]){
  const s=report.scenes.find(s=>s.scene===id),time=phase==='before'?'cible 3 s':`${s[phase].time.toFixed(3)} s`,label=folder==='legacy-fixed'?'Capsule et coupure historiques':'Eau et vapeur nouvelles';
  cells.push(`<figure><img src="../${folder}/${id}-${phase}.png"><figcaption>${label} · ${time}</figcaption></figure>`);
 }
 await writeFile(join(out,id+'.html'),`<!doctype html><meta charset="utf-8"><style>${style}</style><h1>Eau visuelle · ${title}</h1><p>Deux préparations indépendantes en Fluide/DPR1, fenêtre 1280×900. Première pause après 3 s, geste Eau vers 5,3 s, puis début et fin à 6 s. Contrôle historique rejoué par ses capsules et la commande moteur de coupure dans le même build ; aucune retouche des captures.</p><div class="grid">${cells.join('')}</div>`);
}
const browser=await chromium.launch({channel:'chrome',headless:true});try{const page=await browser.newPage({viewport:{width:1320,height:1800},deviceScaleFactor:1});for(const id of['default','bois','bougie']){await page.goto(pathToFileURL(join(out,id+'.html')).href);await page.locator('img').evaluateAll(images=>Promise.all(images.map(i=>i.decode())));await page.screenshot({path:join(out,id+'.png'),fullPage:true});}}finally{await browser.close();}console.log('[water-steam-boards] Three 2×3 native comparisons rendered.');
