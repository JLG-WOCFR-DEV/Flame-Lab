/** C54: isolated render-pass GPU costs in visible Chrome, TSL vs wasm on one restored field. 47391 covers the whole campaign. */
import {execFileSync} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';import os from 'node:os';import {basename,resolve} from 'node:path';
import {acquireCampaignLock,competingFlameServers} from '../refonte/flame-server-guard.mjs';
const ROOT=resolve(import.meta.dirname,'../..'),PROJECT=`Flame ${basename(ROOT)}`,PORT=Number(process.env.C54_PORT??5363);
const OUT=resolve(process.argv.find(a=>a.startsWith('--out='))?.slice(6)??'artifacts/refonte/C54/profile');
// Smoke runs may shrink the campaign; the defaults are the brief's protocol.
const RECIPES=(process.env.C54_RECIPES??'bois,brasier,bougie,torche,lance,fumee').split(','),ROUNDS=process.env.C54_ROUNDS?{}:{bois:10,brasier:10},OTHER=Number(process.env.C54_ROUNDS??3);
const WARMUP=Number(process.env.C54_WARMUP??60),FRAMES=Number(process.env.C54_FRAMES??300),PASSES=['occupancy','light','raymarch','temporal','bloom','composite'];
const command=(file,args)=>execFileSync(file,args,{cwd:ROOT,encoding:'utf8',timeout:30000,maxBuffer:16*1024*1024}).trim();
const status=()=>JSON.parse(command('portly',['status','--json']));
const servers=s=>[...s.projects.flatMap(p=>p.servers),...(s.temporaryServers??[])];
const save=(path,data)=>writeFile(path,typeof data==='string'||Buffer.isBuffer(data)?data:JSON.stringify(data,null,2)+'\n');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const median=a=>{const s=a.toSorted((x,y)=>x-y);return (s[(s.length-1)>>1]+s[s.length>>1])/2;};
const conditions=()=>({at:new Date().toISOString(),load:os.loadavg(),freeMemory:os.freemem(),
  servers:servers(status()).filter(s=>s.state==='running').map(({projectName,name,port,directory})=>({projectName,name,port,directory}))});
async function startServer(){
  const initial=status(),project=initial.projects.find(p=>p.name===PROJECT),cmd='node scripts/rust/profile-serve.mjs';
  if(!project)command('portly',['add-project','--name',PROJECT,'--path',ROOT,'--json']);
  const existing=project?.servers.find(s=>s.name==='profile');
  if(existing){if(existing.port!==PORT||existing.command!==cmd)throw Error('Serveur profile incohérent.');}
  else{command('portly',['port',String(PORT),'--json']);command('portly',['add-server','--project',PROJECT,'--name','profile','--port',String(PORT),'--command',cmd,'--json']);}
  if(existing?.state!=='running')command('portly',['start',`${PROJECT}/profile`,'--json']);
  for(let i=0;i<60;i++){const s=servers(status()).find(s=>s.projectName===PROJECT&&s.name==='profile');if(s?.state==='running'&&s.healthy)return;await delay(500);}
  throw Error('Serveur profile non sain.');
}
let release,browser;
for(let i=0;!release;i++){try{release=await acquireCampaignLock('C54 isolated render passes');}catch(error){if(i>=1800)throw error;if(i%60===0)console.log(error.message);await delay(1000);}}
const report={schema:1,kind:'C54-isolated-passes',method:'one engine per page; restored RGBA16F field at 8 s; each sample submitted then awaited; union of the pass intervals per sample; median of samples per page; ratio wasm/TSL per round, then median of ratios',
  warmup:WARMUP,frames:FRAMES,raySteps:96,renderScale:0.5,resolution:[1280,900],dpr:1,commit:command('git',['rev-parse','HEAD']),dirty:command('git',['status','--porcelain']),
  machine:{cpu:os.cpus()[0]?.model,release:os.release(),shared:true},startedAt:new Date().toISOString(),errors:[],rounds:[]};
try{
  await mkdir(OUT+'/fields',{recursive:true});await mkdir('artifacts/refonte/C54/fields',{recursive:true});
  const competing=competingFlameServers(servers(status()),{root:ROOT,allowedPorts:[PORT,5199]});
  if(competing.length)throw Error('Autre lot Flame actif : '+competing.map(s=>`${s.projectName}:${s.port}`).join(', '));
  report.before=conditions();
  await startServer();
  const {chromium}=await import('playwright');
  browser=await chromium.launch({channel:'chrome',headless:false,args:['--enable-unsafe-webgpu','--disable-background-timer-throttling','--disable-renderer-backgrounding','--window-size=1280,1000']});
  report.chrome=browser.version();
  async function open(engine,recipe){
    const context=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1}),page=await context.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    await page.goto(`http://127.0.0.1:${PORT}/c54.html?engine=${engine}&recipe=${recipe}`);await page.bringToFront();
    await page.waitForFunction(()=>window.__C54__||window.__C54_ERRORS__?.length,{},{timeout:180000});
    const init=await page.evaluate(()=>({info:window.__C54__?.info,errors:window.__C54_ERRORS__}));
    if(!init.info||init.errors.length)throw Error(`${engine} ${recipe} : ${JSON.stringify(init.errors)}`);
    return {page,context,errors,info:init.info};
  }
  const close=async({page,context,errors})=>{const tail=await page.evaluate(()=>({hidden:window.__C54__.hidden(),errors:window.__C54__.errors()}));
    await page.evaluate(()=>window.__C54__.dispose());await context.close();
    if(tail.hidden||errors.length||tail.errors.length)throw Error('Capture invalide : '+JSON.stringify({hidden:tail.hidden,errors:[...errors,...tail.errors]}));return tail;};
  // 1. Reference fields from TSL at 8 s, with the volume WGSL that Three generated.
  report.fields={};
  for(const recipe of RECIPES){
    const s=await open('tsl',recipe),c=await s.page.evaluate(()=>window.__C54__.capture());await close(s);
    const bytes=Buffer.from(c.scalars,'base64');if(createHash('sha256').update(bytes).digest('hex')!==c.sha256)throw Error('Transfert de champ corrompu');
    await save(`artifacts/refonte/C54/fields/${recipe}.rgba16`,bytes);await save(`${OUT}/fields/${recipe}-tsl-volume.wgsl`,c.wgsl);
    report.fields[recipe]={sha256:c.sha256,bytes:bytes.length,simulationTime:c.simulationTime,info:s.info};console.log(`[C54] champ ${recipe} ${c.sha256.slice(0,12)}`);
  }
  // 2. Paired rounds, alternating which engine goes first.
  for(const recipe of RECIPES)for(let round=1;round<=(ROUNDS[recipe]??OTHER);round++){
    const order=round%2?['tsl','wasm']:['wasm','tsl'],row={recipe,round,order,at:new Date().toISOString(),load:os.loadavg(),engines:{}};
    for(const engine of order){
      const s=await open(engine,recipe),restored=await s.page.evaluate(()=>window.__C54__.restore());
      if(restored.sha256!==report.fields[recipe].sha256||(restored.readback&&restored.readback!==restored.sha256))throw Error(`Champ restauré différent : ${engine} ${recipe}`);
      const passes={};
      for(const pass of PASSES)passes[pass]=await s.page.evaluate(([p,w,f])=>window.__C54__.profile(p,w,f),[pass,WARMUP,FRAMES]);
      await close(s);row.engines[engine]={info:s.info,restored,passes};
    }
    row.ratio=Object.fromEntries(PASSES.map(p=>{const a=row.engines.tsl.passes[p].medianMs,b=row.engines.wasm.passes[p].medianMs;return [p,a&&b?b/a:null];}));
    report.rounds.push(row);await save(`${OUT}/rounds.json`,report.rounds);
    console.log(`[C54] ${recipe} ${round} ${order.join('→')} `+PASSES.map(p=>`${p} ${row.engines.tsl.passes[p].medianMs?.toFixed(3)}/${row.engines.wasm.passes[p].medianMs?.toFixed(3)}`).join(' · '));
  }
  report.summary=RECIPES.map(recipe=>{const rows=report.rounds.filter(r=>r.recipe===recipe);
    return {recipe,rounds:rows.length,passes:Object.fromEntries(PASSES.map(p=>{const t=rows.map(r=>r.engines.tsl.passes[p].medianMs),w=rows.map(r=>r.engines.wasm.passes[p].medianMs),q=rows.map(r=>r.ratio[p]).filter(Number.isFinite);
      return [p,{tslMs:t.every(Number.isFinite)?median(t):null,wasmMs:w.every(Number.isFinite)?median(w):null,ratio:q.length?median(q):null,ratioRange:q.length?[Math.min(...q),Math.max(...q)]:null}];}))};});
  report.complete=true;
}catch(error){report.errors.push(String(error.stack??error));process.exitCode=1;}
finally{
  await browser?.close().catch(()=>{});
  try{if(servers(status()).some(s=>s.projectName===PROJECT&&s.name==='profile'&&s.state==='running'))command('portly',['stop',`${PROJECT}/profile`,'--json']);}catch(error){report.errors.push(String(error));}
  report.after=(()=>{try{return conditions();}catch{return null;}})();report.finishedAt=new Date().toISOString();
  await mkdir(OUT,{recursive:true});await save(`${OUT}/campaign.json`,report);
  if(report.summary){const f=v=>v==null?'—':v.toFixed(3);
    await save(`${OUT}/summary.md`,`# C54 — passes isolées, TSL contre wasm\n\n${report.startedAt} → ${report.finishedAt}. Commit ${report.commit}. Chrome ${report.chrome}. ${WARMUP} échantillons de chauffe, ${FRAMES} mesurés.\n\nMédiane des médianes de page (ms) et médiane des ratios appariés wasm/TSL.\n\n| Recette | Passe | TSL ms | wasm ms | Ratio | Étendue |\n| --- | --- | ---: | ---: | ---: | --- |\n`+
      report.summary.flatMap(s=>PASSES.map(p=>{const v=s.passes[p];return `| ${s.recipe} | ${p} | ${f(v.tslMs)} | ${f(v.wasmMs)} | ${f(v.ratio)} | ${v.ratioRange?v.ratioRange.map(f).join('–'):'—'} |`;})).join('\n')+'\n');}
  release?.();
  console.log(`[C54] complete=${report.complete===true} ${OUT}`);
}
