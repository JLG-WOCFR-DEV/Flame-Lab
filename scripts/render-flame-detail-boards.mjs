/** Render the local comparison sheets without changing the captured source images. */
import { chromium } from 'playwright';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFile, writeFile } from 'node:fs/promises';
const root=resolve(process.env.FLAME_QA_OUTPUT ?? 'artifacts/plan-codex-2026-10-16/2.2/native-coarse');
const report=JSON.parse(await readFile(join(root,'report.json'),'utf8'));
for(const scene of ['default','bois','torche']){
  const captures=report.scenes.filter(c=>c.scene===scene);
  const cells=captures.flatMap(c=>['before','after'].map(mode=>`<figure><figcaption>${mode==='before'?'Avant':'Détail visuel 0,35'} · ${c.actualTime.toFixed(3)} s</figcaption><img src="${scene}-${c.target}s-${mode}.png"></figure>`));
  cells.push(...['before','after'].map(mode=>`<figure><figcaption>Détail · ${mode==='before'?'avant':'détail visuel'} · ${captures[0].actualTime.toFixed(3)} s</figcaption><div class="detail"><img src="${scene}-${captures[0].target}s-${mode}.png"></div></figure>`));
  const label={default:'Flamme au sol',bois:'Foyer de bois',torche:'Torche'}[scene];
  await writeFile(join(root,`board-${scene}.html`),`<!doctype html><meta charset="utf-8"><title>${label} — lot 2.2</title><style>*{box-sizing:border-box}body{margin:0;padding:20px;background:#141416;color:#eee;font:14px system-ui;width:1320px}h1{margin:0 0 8px;font-size:24px}p{color:#bbb;margin:0 0 18px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}figure{margin:0}figcaption{padding:8px 0}img{display:block;width:100%;height:auto}.detail{height:300px;overflow:hidden;position:relative;background:#111}.detail img{width:1280px;max-width:none;position:absolute;left:-320px;top:-220px}</style><h1>${label} · langues de flamme · détail visuel</h1><p>Fluide, champs figés identiques au sein de chaque paire. Les temps sont ceux des bundles capturés ; comparaison du rendu VFX.</p><div class="grid">${cells.join('')}</div>`);
}
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
  const page=await browser.newPage({viewport:{width:1320,height:1450},deviceScaleFactor:1});
  for(const scene of ['default','bois','torche']){
    await page.goto(pathToFileURL(join(root,`board-${scene}.html`)).href);
    await page.locator('img').evaluateAll(images=>Promise.all(images.map(image=>image.decode())));
    await page.screenshot({path:join(root,`board-${scene}.png`),fullPage:true});
  }
}finally{await browser.close();}
