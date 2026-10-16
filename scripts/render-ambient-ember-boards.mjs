import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
const root=resolve('artifacts/plan-codex-2026-10-16/2.7'),out=join(root,'boards');await mkdir(out,{recursive:true});
const report=JSON.parse(await readFile(join(root,'native/report.json'),'utf8'));
const style='*{box-sizing:border-box}body{margin:0;padding:20px;width:1320px;background:#141416;color:#eee;font:14px system-ui}h1{font-size:24px;margin:0 0 8px}p{color:#bbb;margin:0 0 18px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}figure{margin:0}figcaption{padding:8px 0}img,video{display:block;width:100%;height:auto}.film{grid-template-columns:repeat(4,1fr)}';
for(const scene of ['default','bois','torche']){
  const states=report.scenes.filter(s=>s.scene===scene),label={default:'Flamme au sol',bois:'Foyer de bois',torche:'Torche'}[scene];
  const cells=states.flatMap(c=>['before','after'].map(v=>`<figure><figcaption>${v==='before'?'Sans braises':`Braises ${c.amount}`} · temps simulé ${c.time.toFixed(3)} s</figcaption><img src="../native/${scene}-${c.target}s-${v}.png"></figure>`));
  await writeFile(join(out,`board-${scene}.html`),`<!doctype html><meta charset="utf-8"><title>${label} — braises VFX</title><style>${style}</style><h1>${label} · braises ambiantes</h1><p>Champs et temps maintenus. Les braises sont des particules décoratives au temps simulé. Les anciennes scènes restent à zéro.</p><div class="grid">${cells.join('')}</div>`);
}
await writeFile(join(out,'motion.html'),`<!doctype html><meta charset="utf-8"><title>Foyer — braises, dix secondes</title><style>${style}</style><h1>Foyer neuf · dix secondes sans accélération</h1><p>Lecture à vitesse 1, environ 3–13 s simulées. La mesure de cadence est distincte de cet enregistrement.</p><video controls muted src="../native/bois-10s.webm"></video>`);
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
  const page=await browser.newPage({viewport:{width:1320,height:1080},deviceScaleFactor:1});
  for(const scene of ['default','bois','torche']){
    await page.goto(pathToFileURL(join(out,`board-${scene}.html`)).href);
    await page.locator('img').evaluateAll(images=>Promise.all(images.map(i=>i.decode())));await page.screenshot({path:join(out,`board-${scene}.png`),fullPage:true});
  }
  await page.goto('http://127.0.0.1:5199/artifacts/plan-codex-2026-10-16/2.7/boards/motion.html');
  const video=page.locator('video'),frames=[];
  await video.evaluate(video=>new Promise(resolve=>{if(video.readyState>=2)return resolve();video.addEventListener('loadeddata',resolve,{once:true});}));
  for(const time of [0,.5,1,2,3,4,5,6,7,8,9]){
    const png=await video.evaluate(async(video,time)=>{
      if(time!==video.currentTime)await new Promise(resolve=>{video.addEventListener('seeked',resolve,{once:true});video.currentTime=time;});
      const canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;
      canvas.getContext('2d').drawImage(video,0,0);return canvas.toDataURL('image/png').split(',')[1];
    },time);
    const file=`video-${String(time).replace('.','-')}.png`;await writeFile(join(out,file),Buffer.from(png,'base64'));frames.push({time,file});
  }
  const cells=frames.map(f=>`<figure><figcaption>Clip ${f.time.toFixed(1)} s</figcaption><img src="${f.file}"></figure>`);
  await writeFile(join(out,'film.html'),`<!doctype html><meta charset="utf-8"><style>${style}</style><h1>Foyer · images décodées de la prise de dix secondes</h1><p>Échantillons du film original ; aucun pixel de scène retouché.</p><div class="grid film">${cells.join('')}</div>`);
  await page.goto(pathToFileURL(join(out,'film.html')).href);await page.locator('img').evaluateAll(images=>Promise.all(images.map(i=>i.decode())));
  await page.screenshot({path:join(out,'film.png'),fullPage:true});
}finally{await browser.close();}
await writeFile(join(out,'index.json'),JSON.stringify({result:report.result,performance:report.performance,scenes:report.scenes.map(({scene,time,count,amount})=>({scene,time,count,amount}))},null,2)+'\n');
console.log('[ambient-ember-boards] three sheets, original video viewer and eleven decoded frames complete.');
