import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
const input=resolve(process.argv[2]),report=JSON.parse(await readFile(join(input,'report.json'),'utf8')),out=join(input,'boards');await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
  const page=await browser.newPage({viewport:{width:1320,height:900},deviceScaleFactor:1});
  for(const record of report.cases){
    const cells=[];
    const opticalPatch=record.candidatePatch??report.candidatePatch??{};
    for(const target of [3,6])for(const side of ['before','after']){
      const image=(await readFile(join(input,`${record.id}-${target}s-${side}.png`))).toString('base64'),take=record.captures.find(c=>c.target===target);
      cells.push(`<figure><figcaption>${side==='before'?'Avant':'Candidate'} · ${take.time.toFixed(3)} s</figcaption><img src="data:image/png;base64,${image}"></figure>`);
    }
    for(const side of ['before','after']){
      const image=(await readFile(join(input,`${record.id}-6s-${side}.png`))).toString('base64');
      cells.push(`<figure><figcaption>${side==='before'?'Avant':'Candidate'} · détail du cœur à 6 s</figcaption><div class="crop"><img src="data:image/png;base64,${image}"></div></figure>`);
    }
    const html=join(out,`${record.id}.html`);
    await writeFile(html,`<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;padding:16px;width:1320px;background:#141416;color:#eee;font:16px system-ui}h1{font-size:24px;margin:0 0 8px}p{color:#bbb;margin:0 0 16px;overflow-wrap:anywhere}.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}figure{margin:0}figcaption{padding:4px 0 8px}img{width:100%;display:block}.crop{height:240px;overflow:hidden;position:relative}.crop img{width:200%;max-width:none;position:relative;left:-50%;top:-300px}</style><h1>${record.label} · éclat et teinte</h1><p>Fluide, viewport 1280×900, DPR1. ${record.candidateCamera?`Champs et temps figés ; caméra modifiée dans la candidate : ${JSON.stringify(record.candidateCamera)}.`:"Champs et caméra figés dans chaque paire."} Éclat ${record.initialGain} → ${record.candidateGain}${report.zeroHue?' ; teinte candidate 0°':''}${Object.keys(opticalPatch).length?` ; réglages : ${JSON.stringify(opticalPatch)}`:''}. Dernière ligne : recadrage des mêmes PNG.</p><div class="grid">${cells.join('')}</div>`);
    await page.goto(pathToFileURL(html).href);await page.locator('img').evaluateAll(images=>Promise.all(images.map(i=>i.decode())));await page.screenshot({path:join(out,`${record.id}.png`),fullPage:true});
  }
}finally{await browser.close();}
console.log(out);
