import {mkdir,readFile,writeFile} from'node:fs/promises';import{join,resolve}from'node:path';import{pathToFileURL}from'node:url';import{chromium}from'playwright';
const root=resolve('artifacts/plan-codex-2026-10-16/3.1-ancrage'),out=join(root,'boards');await mkdir(out,{recursive:true});
const before=JSON.parse(await readFile(join(root,'native-before-final/report.json'),'utf8')),after=JSON.parse(await readFile(join(root,'native-final/report.json'),'utf8'));
const old=JSON.parse(await readFile(resolve(root,'../2.1/before/report.json'),'utf8')),legacy=JSON.parse(await readFile(join(root,'legacy-final/report.json'),'utf8'));
const style='*{box-sizing:border-box}body{width:1320px;padding:20px;margin:0;background:#151518;color:#eee;font:14px system-ui}h1{font-size:24px;margin:0 0 8px}p{color:#bbb;margin:0 0 14px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}figure{margin:0}figcaption{padding:8px 0}img{display:block;width:100%}';
const cell=(label,path)=>`<figure><figcaption>${label}</figcaption><img src="${path}"></figure>`;
for(const target of [3,6]){
 const cells=[];
 for(const id of ['default','bois']){
  const source=old.scenes.find(s=>s.scene===(id==='bois'?'bois':id));
  if(!source)throw Error('Missing fixed reference '+id);
  const capture=source.captures.find(c=>c.target===target),receipt=legacy.legacy.find(c=>c.scene===source.scene&&c.target===target);
  if(!receipt?.aa.pixels.identical)throw Error('Missing exact legacy receipt');
  cells.push(cell(`${id==='default'?'A · Sol':'B · Foyer de bois'} · référence · ${capture.capturedAtSimulationTime.toFixed(3)} s`,`../../2.1/candidate/${source.scene}-${target}s-off.png`));
  cells.push(cell(`Même état restauré · SHA exact · ${capture.capturedAtSimulationTime.toFixed(3)} s`,`../legacy-final/${source.scene}-${target}s.png`));
 }
 for(const[folder,report,label]of[['native-before-final',before,'C · Torche · source historique'],['native-final',after,'C · Torche · source de mèche bornée']]){
  const capture=report.scenes[0].captures.find(c=>c.target===target);cells.push(cell(`${label} · ${capture.time.toFixed(3)} s`,`../${folder}/torche-${target}s-beauty.png`));
 }
 const file=join(out,`board-${target}s.html`);await writeFile(file,`<!doctype html><meta charset="utf-8"><style>${style}</style><h1>Source de mèche VFX · ancrage</h1><p>A/B conservent leurs champs et images de référence. C compare deux préparations indépendantes avec les mêmes paramètres ; seule la forme de source change. Feu encore rouge : aucune acceptation globale de réalisme.</p><div class="grid">${cells.join('')}</div>`);
}
const browser=await chromium.launch({channel:'chrome',headless:true});try{const page=await browser.newPage({viewport:{width:1320,height:900},deviceScaleFactor:1});for(const target of[3,6]){await page.goto(pathToFileURL(join(out,`board-${target}s.html`)).href);await page.locator('img').evaluateAll(images=>Promise.all(images.map(i=>i.decode())));await page.screenshot({path:join(out,`board-${target}s.png`),fullPage:true});}}finally{await browser.close();}
console.log('[surface-seed-board] PASS: A/B exact controls and wick-only comparison.');
