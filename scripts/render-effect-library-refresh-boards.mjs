import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { EFFECT_LIBRARY } from '../src/workbench/effectLibrary.ts';

const out=resolve(process.env.FLAME_QA_OUTPUT??'artifacts/plan-codex-2026-10-16/3.3/boards');
const staging=resolve(process.argv[2]);
await mkdir(out,{recursive:true});
const entries=EFFECT_LIBRARY.filter(e=>e.id!=='bougie');
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
  const page=await browser.newPage({viewport:{width:1280,height:900},deviceScaleFactor:1});
  for(let pair=0;pair<3;pair++) {
    const cells=[];
    for(const entry of entries.slice(pair*2,pair*2+2))for(const [label,folder]of [
      ['Aperçu historique',resolve('artifacts/plan-codex-2026-10-16/3.3/before')],['Recette actuelle',staging]]) {
      const data=(await readFile(join(folder,`${entry.id}.webp`))).toString('base64');
      cells.push(`<figure><figcaption>${entry.label} · ${label}</figcaption><img src="data:image/webp;base64,${data}"></figure>`);
    }
    const html=join(out,`comparison-${pair+1}.html`);
    await writeFile(html,`<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;padding:16px;width:1280px;background:#141416;color:#eee;font:16px system-ui}h1{font-size:24px;margin:0 0 8px}p{color:#bbb;margin:0 0 16px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}figure{margin:0}figcaption{padding:4px 0 8px}img{width:100%;display:block}</style><h1>Bibliothèque · captures du moteur</h1><p>Recadrage et réglages actuels. Deux captures indépendantes ; aucune approbation générale du réalisme déduite.</p><div class="grid">${cells.join('')}</div>`);
    await page.goto(pathToFileURL(html).href);
    await page.locator('img').evaluateAll(images=>Promise.all(images.map(i=>i.decode())));
    await page.screenshot({path:join(out,`comparison-${pair+1}.png`),fullPage:true});
  }
}finally{await browser.close();}
console.log(out);
