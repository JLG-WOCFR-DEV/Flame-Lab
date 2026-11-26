/** C44: paired C17 GPU, C21 adaptive studio and C22 image startup.
 * One visible page/device at a time; machine-wide lock; Portly-only servers.
 * The existing C21 sampler and C22 image detector keep their original rules.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve, basename, posix, dirname } from 'node:path';
import os from 'node:os';
import { gzipSync } from 'node:zlib';
import * as vm from 'node:vm';
import { chromium } from 'playwright';
import { acquireCampaignLock, competingFlameServers } from './flame-server-guard.mjs';
import { installClock } from '../recipes/capture.mjs';
import { IDS, VIEWPORT } from '../recipes/config.mjs';
import { installStudioSampler, summarizeStudio } from './studio-measurement.mjs';
import { capture, analyze, initObserver } from './first-pixel-measurement.mjs';
import { summarize } from './trace-analysis.mjs';
import { ENGINES, pairOrder, studioCell, pairedSummary, admitTrace } from './engine-protocol.mjs';
import { writeEngineReport } from './engine-report.mjs';
import { waitCalm, watch, heldPair, CALM_LOAD, MAX_ATTEMPTS, PAUSE_CAP_MS } from './calm-gate.mjs';
const ROOT = resolve(import.meta.dirname, '../..');
const activeContexts=new Set();
const PROJECT = `Flame ${basename(ROOT)}`;
const json = value => JSON.stringify(value, null, 2) + '\n';
const hash = value => createHash('sha256').update(value).digest('hex');
const command = (file, args) => execFileSync(file, args, {cwd:ROOT,encoding:'utf8',timeout:30000,maxBuffer:16*1024*1024}).trim();
const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
const status = () => JSON.parse(command('portly',['status','--json']));
const servers = s => [...s.projects.flatMap(p => p.servers), ...(s.temporaryServers ?? [])];
async function sourceHashes() {
  const files = command('git',['ls-files','--cached','--others','--exclude-standard','src','crates/flame-core','crates/flame-wasm','public','scripts/refonte','scripts/recipes','vite.config.ts','package.json','package-lock.json','Cargo.lock']).split('\n').filter(Boolean).sort();
  return Object.fromEntries(await Promise.all(files.map(async file => [file,hash(await readFile(join(ROOT,file)))])));
}
async function treeHashes(dir, prefix='') {
  const result = {};
  for (const entry of (await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))) {
    const name=join(prefix,entry.name), path=join(dir,entry.name);
    if(entry.isDirectory()) Object.assign(result,await treeHashes(path,name));
    else result[name]=hash(await readFile(path));
  }
  return result;
}
async function startServer(name, port, serverCommand) {
  assert.ok(Number.isInteger(port) && port>=5200 && port<=65535);
  const initial=status(), project=initial.projects.find(p=>p.name===PROJECT);
  if(project) assert.equal(project.root,ROOT); else command('portly',['add-project','--name',PROJECT,'--path',ROOT,'--json']);
  const existing=project?.servers.find(s=>s.name===name);
  if(existing) { assert.equal(existing.port,port); assert.equal(existing.command,serverCommand); }
  else { command('portly',['port',String(port),'--json']); command('portly',['add-server','--project',PROJECT,'--name',name,'--port',String(port),'--command',serverCommand,'--json']); }
  if(existing?.state!=='running') command('portly',['start',`${PROJECT}/${name}`,'--json']);
  for(let i=0;i<60;i++) {
    const server=servers(status()).find(s=>s.projectName===PROJECT && s.name===name);
    if(server?.state==='running' && server.healthy) return server;
    await delay(500);
  }
  throw Error(`Serveur ${name} non sain.`);
}
export function observeIdentity() {
  const core=window.__FLAME_CORE__;
  // C45 exposes engineId on the bench/wasm. The unchanged production TSL
  // studio is identified by its actual Three WebGPU renderer, never the URL.
  return core && { engine:core.engineId ?? (core.renderer?.isWebGPURenderer === true ? 'tsl' : null),
    constructor:core.constructor.name, preset:core.presetId, tier:core.gridTier,
    camera:core.getCameraPose(), quality:structuredClone(core.quality), render:structuredClone(core.renderParams),
    visible:!document.hidden, devices:window.__C44_GPU__?.devices, maps:window.__C44_GPU__?.maps };
}
function installCounters() {
  const counts=window.__C44_GPU__={devices:0,maps:0};
  const request=GPUAdapter.prototype.requestDevice, map=GPUBuffer.prototype.mapAsync;
  GPUAdapter.prototype.requestDevice=async function(...args){const device=await request.apply(this,args);counts.devices++;return device;};
  GPUBuffer.prototype.mapAsync=function(...args){counts.maps++;return map.apply(this,args);};
}
async function identity(page,engine,preset) {
  const value=await page.evaluate(observeIdentity);
  assert.equal(value?.engine,engine,'Moteur réellement instancié incorrect.');
  assert.equal(value.preset,preset);assert.equal(value.tier,'M');assert.equal(value.visible,true);assert.equal(value.devices,1);
  return value;
}
async function ready(page,engine,preset) {
  await page.waitForFunction(()=>window.__FLAME_CORE__?.isRunning || document.querySelector('.studio')?.dataset.phase==='error' || /Impossible|GPU perdu/.test(document.querySelector('#status')?.textContent??''),null,{timeout:120000});
  return identity(page,engine,preset);
}
async function withChrome(out,report,action) {
  const profile=await mkdtemp(join(out,'.profile-'));
  let context;
  try {
    context=await chromium.launchPersistentContext(profile,{channel:'chrome',headless:false,viewport:VIEWPORT,deviceScaleFactor:1,reducedMotion:'no-preference',
      args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist','--window-position=0,0','--window-size=1280,900'],
      ignoreDefaultArgs:['--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']});
    activeContexts.add(context);
    const browser=context.browser();report.browser=browser.version();
    const info=await browser.newBrowserCDPSession();
    report.gpu??=(await info.send('SystemInfo.getInfo')).gpu;
    const processes=await info.send('SystemInfo.getProcessInfo');await info.detach();
    await context.addInitScript(installCounters);
    const page=context.pages()[0];await page.bringToFront();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{if(message.type()==='error' && !message.location().url?.endsWith('/favicon.ico'))errors.push(message.text());});
    return await action(page,context,{errors,browserPid:processes.processInfo.find(p=>p.type==='browser')?.id,profileToken:basename(profile)});
  } finally {activeContexts.delete(context);await context?.close();await rm(profile,{recursive:true,force:true});}
}
/** Exactly 600 images at identical simulated steps; synthetic rAF timestamps
 * control states only. These trace intervals MUST NOT qualify display cadence. */
async function tracePass(page,url,engine,preset,rawPath) {
  await page.goto(url);await ready(page,engine,preset);
  await page.waitForFunction(()=>window.__FLAME_TRACE__);
  const camera=await page.evaluate(()=>window.__FLAME_CORE__.getCameraPose());
  await page.evaluate(installClock,{camera,regression:null});
  await page.evaluate(()=>window.__RECIPES__.advance(8));
  const before=await identity(page,engine,preset);assert.equal(before.maps,0);
  await page.evaluate(()=>window.__FLAME_TRACE__.reset());
  const end=await page.evaluate(()=>window.__RECIPES__.advance(18));
  assert.equal(end.steps,1080);assert.equal(end.visible,true);
  const beforeRead=await identity(page,engine,preset);assert.equal(beforeRead.maps,0);
  const {raw,conditions}=await page.evaluate(async()=>({raw:await window.__FLAME_TRACE__.snapshot(),conditions:window.__FLAME_TRACE__.conditions}));
  await writeFile(rawPath,json({raw,conditions,identity:before,url,valid:false,admission:'pending'}));
  admitTrace(raw,conditions,engine,600);
  assert.ok(Math.abs(raw.frames[0].simulationTime-(8+1/60))<1e-7);
  assert.ok(Math.abs(raw.frames.at(-1).simulationTime-18)<1e-7);
  raw.rafTimestampsMs=raw.frames.map(f=>f.rafMs);
  return {raw,conditions,identity:before,summary:summarize(raw),valid:true,
    clock:'C37 fixed simulated timestamps, native visible rAF scheduling; NOT display-cadence evidence'};
}
async function studioPass(page,url,engine,preset,cache,rawPath) {
  await page.goto(url);await ready(page,engine,preset);
  if(cache==='warm') {await page.reload();await ready(page,engine,preset);}
  const before=await identity(page,engine,preset);assert.equal(before.maps,0);
  assert.ok(await page.evaluate(installStudioSampler));
  await page.evaluate(()=>window.__C21_MEASURE__.begin({warmupMs:5000,measureMs:15000}));
  const raw=await page.evaluate(()=>window.__C21_MEASURE__.result());
  // Keep the raw record (with trusted pointer/key events) before judging the
  // final identity: an external click on the visible window must be provable.
  const observed=await page.evaluate(observeIdentity);
  await writeFile(rawPath,json({raw,identity:before,after:observed,url,valid:false,admission:'pending'}));
  const after=await identity(page,engine,preset);assert.equal(after.maps,0);
  const summary=summarizeStudio(raw);assert.equal(summary.valid,true,summary.invalidReasons.join('; '));
  await page.evaluate(()=>window.__C21_MEASURE__.dispose());
  return {raw,identity:before,after,summary,valid:true};
}
export async function runEngineCampaign(kind,options={}) {
  assert.ok(['trace','studio','startup','size','app'].includes(kind));
  const requested=options.engine??'paired';assert.ok([...ENGINES,'paired'].includes(requested));
  const selected=requested==='paired'?ENGINES:[requested];
  const surfaces=kind==='startup'?(options.surfaces??'studio,bench').split(','):[null];
  if(kind==='startup')assert.ok(surfaces.length>0&&new Set(surfaces).size===surfaces.length&&surfaces.every(s=>['studio','bench'].includes(s)));
  const presets=options.presets?.split(',')??IDS, rounds=Number(options.rounds??(kind==='startup'?4:10));
  assert.ok(presets.length>0 && new Set(presets).size===presets.length && presets.every(id=>IDS.includes(id)));
  assert.ok(Number.isInteger(rounds) && rounds>=1 && rounds<=40);
  if(requested==='paired') assert.equal(rounds%2,0,'Nombre pair requis pour contrebalancer.');
  // C58: calm held during the campaign, opt-in; without it the C44 protocol is unchanged.
  const hold=options['hold-calm']===true;
  if(hold) assert.equal(kind,'trace','--hold-calm est réservé à la trace.');
  const out=resolve(ROOT,options.out??`artifacts/refonte/C44/${kind}-${Date.now()}`);
  const devPort=Number(options['dev-port']??5344), buildPort=Number(options.port??5346);
  await mkdir(dirname(out),{recursive:true});await mkdir(out);
  const report={lockPort:47391,method:`C44-paired-${kind}-v1`,kind,startedAt:new Date().toISOString(),commit:command('git',['rev-parse','HEAD']),
    machine:{cpu:os.cpus()[0].model,os:os.version(),shared:true},presets,rounds,...(kind==='startup'?{surfaces}:{}),engines:selected,passes:[],errors:[],
    protocol:{viewport:VIEWPORT,dpr:1,tier:'M',order:'AB on odd pairs, BA on even pairs; each pair adjacent',
      cache:'Cold = new Chrome process/profile. Warm = repeat navigation in the same process/profile. OS/driver caches not purged.',
      trace:{warmupSteps:480,measuredSteps:600,simulatedTime:[8,18],raySteps:96,renderScale:0.5,maxSubsteps:1,bloom:'complete',cadenceMeasured:false},
      studio:{warmupMs:5000,measureMs:15000,matrix:'build/dev × cold/warm; two opposite orders per cell, first eight pairs'},
      startup:{detector:'C22 unchanged, 20% warm reference at 10 s, three consecutive frames',threshold:'paired median wasm minus TSL <= 0, per recipe/surface/cache'}},
    ...(hold?{calm:{rule:`C58 : avant chaque page, attente tant que la charge sur une minute est >= ${CALM_LOAD}, qu'une suite étrangère tourne ou qu'un autre lot Flame est actif ; relevé toutes les 5 s pendant chaque page ; une paire dont une page a vu une suite étrangère ou un lot Flame, ou qui échoue sur la garde d'horloge, est écartée entière et refaite (au plus ${MAX_ATTEMPTS} essais) ; arrêt au-delà de ${PAUSE_CAP_MS/3600000} h de pause cumulée.`,
      pauses:[],used:0,discarded:[]}}:{})};
  const save=async()=>{
    if(['trace','studio','startup'].includes(kind))report.paired=pairedSummary(report.passes,presets,rounds,kind,surfaces);
    await writeFile(join(out,'campaign.json'),json(report));
  };
  let release,interrupted=false;const owned=[];
  const abort=()=>{interrupted=true;for(const context of activeContexts)void context.close().catch(()=>{});};
  process.on('SIGINT',abort);process.on('SIGTERM',abort);
  const ancestors=new Set();
  for(let pid=process.pid;pid>1&&!ancestors.has(pid);){ancestors.add(pid);pid=Number(command('ps',['-o','ppid=','-p',String(pid)]));}
  const competing=all=>competingFlameServers(all,{root:ROOT,allowedPorts:[devPort,buildPort,5199]});
  const lots=()=>competing(servers(status()).filter(s=>!ancestors.has(s.pid))).map(s=>`${s.projectName}:${s.port}`);
  const conditions=()=>{
    assert.equal(interrupted,false,'Campagne interrompue ; aucune reprise partielle.');
    const all=servers(status()).filter(s=>!ancestors.has(s.pid));
    // Held calm: another lot pauses the campaign or discards the pair instead of stopping it.
    if(!hold)assert.deepEqual(competing(all),[],'Autre lot Flame actif.');
    return {at:new Date().toISOString(),load:os.loadavg(),freeMemory:os.freemem(),servers:all.filter(s=>s.state==='running').map(({name,projectName,port,directory,healthy})=>({name,projectName,port,directory,healthy}))};
  };
  const discard=async(pair,preset,attempt,reason,passes)=>{
    const kept=[];
    for(const pass of passes){
      report.passes.splice(report.passes.indexOf(pass),1);
      const rawFile=`${pass.id}-ecartee-${attempt}.json`;
      await rename(join(out,pass.rawFile),join(out,rawFile));kept.push({...pass,rawFile});
    }
    for(const engine of ENGINES){ // a page stopped before admission leaves only its pending raw record
      const id=`${String(pair).padStart(2,'0')}-${preset}-${engine}`;
      if(!kept.some(p=>p.engine===engine))await rename(join(out,`${id}.json`),join(out,`${id}-ecartee-${attempt}.json`)).catch(()=>{});
    }
    report.calm.discarded.push({pair,preset,attempt,reason,at:new Date().toISOString(),passes:kept});
    console.log(`[C58 calme] paire ${pair}/${preset} écartée (essai ${attempt}) : ${reason}`);
    await save();
  };
  try {
    while(kind!=='app'&&!release){try{release=await acquireCampaignLock(`C44 ${kind}`);}catch(error){if(!error.message.startsWith('Campagne GPU déjà active'))throw error;console.log(error.message);await delay(30000);}}
    report.sourceBefore=await sourceHashes();report.buildBefore=await treeHashes(join(ROOT,'dist'));report.before=conditions();
    if(kind==='studio'||kind==='app') {owned.push('recipes');await startServer('recipes',devPort,'node scripts/recipes/serve.mjs');}
    if(kind!=='app') {owned.push('production');await startServer('production',buildPort,'node scripts/refonte/serve-engines.mjs');}
    if(kind==='size') {report.sizes=await bundleInventory(out);await networkInventory(out,report,buildPort);report.valid=true;}
    else if(kind==='app') {await appCampaign(out,report,devPort,selected);report.valid=report.passes.every(p=>p.valid);}
    else for(let pair=1;pair<=rounds;pair++)for(const preset of presets)for(const surface of surfaces){
      const cell=kind==='studio'?studioCell(pair):{environment:'build',cache:kind==='trace'?'cold':null};
      const order=pairOrder(pair).filter(engine=>selected.includes(engine));
      const runPair=async({watches,passes:pairPasses})=>{for(const engine of order){
        if(hold){
          const pause=await waitCalm(lots,{label:`${String(pair).padStart(2,'0')}-${preset}-${engine}`,budget:report.calm,delay});
          if(pause){report.calm.pauses.push(pause);report.calm.used+=pause.ms;await save();}
        }
        const watcher=hold?watch(lots):null;
        try{
        const before=conditions();
        const base=`http://127.0.0.1:${cell.environment==='dev'?devPort:buildPort}`;
        const url=new URL(kind==='trace'||surface==='bench'?'/core.html':'/',base);
        for(const [k,v]of Object.entries({engine,preset,tier:'M',...(kind==='studio'?{measure:1}:{}),...(kind==='trace'?{trace:1,traceFreeze:1,traceGpu:1,traceRaySteps:96,traceRenderScale:0.5,traceMaxSubsteps:1,traceDpr:1,traceWidth:1280,traceHeight:900}:{})}))url.searchParams.set(k,String(v));
        const id=`${String(pair).padStart(2,'0')}-${preset}-${surface?`${surface}-`:''}${engine}`;
        console.log(`[C44 ${kind}] ${id} ${cell.environment}/${cell.cache??'cold+warm'}`);
        await withChrome(out,report,async(page,context,meta)=>{
          if(kind==='startup'){
            await context.addInitScript(initObserver);
            const cdp=await context.newCDPSession(page);
            try{for(const cache of ['cold','warm']){
              const key=`${id}-${cache}`,dir=join(out,key);
              const beforeCapture=conditions();
              const raw=await capture(page,cdp,url.href,dir,cache);
              const actual=await identity(page,engine,preset);
              assert.equal(actual.maps,0);
              const result=await analyze(dir,raw);
              const {frames,selected:chosen,previous,confirmation,...summary}=result;
              const pass={id:key,pair,preset,surface,engine,...cell,cache,url:url.href,identity:actual,...meta,summary,
                valid:result.valid,rawFile:`${key}/raw.json`,analysisFile:`${key}/analysis.json`,before:beforeCapture,after:conditions()};
              assert.deepEqual(meta.errors,[]);report.passes.push(pass);pairPasses.push(pass);await save();
              console.log(`[C44 startup] ${key}: ${summary.fromFirstRafMs?.toFixed(1)} ms, valid=${result.valid}`);
            }}finally{await cdp.detach();}
          }else{
            const measured=kind==='trace'?await tracePass(page,url.href,engine,preset,join(out,`${id}.json`)):await studioPass(page,url.href,engine,preset,cell.cache,join(out,`${id}.json`));
            assert.deepEqual(meta.errors,[]);
            await writeFile(join(out,`${id}.json`),json({...measured,url:url.href,...meta}));
            const {raw,...rest}=measured;
            const pass={id,pair,preset,engine,...cell,url:url.href,...rest,...meta,rawFile:`${id}.json`,before,after:conditions()};
            report.passes.push(pass);pairPasses.push(pass);await save();
            console.log(`[C44 ${kind}] ${id}: ${kind==='trace'?`GPU ${rest.summary.gpu.total.median.toFixed(4)} ms`:`${rest.summary.statistics.medianFps.toFixed(2)} fps, p95 ${rest.summary.statistics.p95IntervalMs.toFixed(2)} ms`}`);
          }
        });
        }finally{
          if(watcher){const seen=watcher.stop();watches.push(seen);const last=pairPasses.at(-1);if(last?.engine===engine)last.calmWatch=seen;}
        }
      }};
      const pairPasses=hold?await heldPair(runPair,(attempt,reason,passes)=>discard(pair,preset,attempt,reason,passes))
        :await (async()=>{const once={watches:[],passes:[]};await runPair(once);return once.passes;})();
      if(kind==='trace' && selected.length===2){
        const held=p=>Object.fromEntries(['freeze','raySteps','renderScale','maxSubsteps','pressureCycles','dpr','width','height','framingOffset','camera','simulationDt','bloomStrength','temporalBlend','bloomPasses'].map(k=>[k,p.conditions[k]]));
        assert.deepEqual(held(pairPasses[0]),held(pairPasses[1]),'Conditions GPU différentes dans la paire.');
      }
      await save();
    }
    report.sourceAfter=await sourceHashes();report.buildAfter=await treeHashes(join(ROOT,'dist'));
    assert.deepEqual(report.sourceAfter,report.sourceBefore,'Sources modifiées pendant la mesure.');
    assert.deepEqual(report.buildAfter,report.buildBefore,'Build modifié pendant la mesure.');
    report.after=conditions();
    report.complete=true;
    if(['trace','studio','startup'].includes(kind)){
      assert.equal(report.passes.length,rounds*presets.length*selected.length*(kind==='startup'?2*surfaces.length:1));
      report.valid=report.passes.every(p=>p.valid);
      report.qualifies=requested==='paired' && report.valid && pairedSummary(report.passes,presets,rounds,kind,surfaces).every(p=>p.qualifies);
    }
  }catch(error){report.complete=false;report.errors.push(error.stack);process.exitCode=1;}
  finally{
    for(const name of owned.reverse())try{command('portly',['stop',`${PROJECT}/${name}`,'--json']);}catch(error){report.errors.push(error.message);report.complete=false;process.exitCode=1;}
    report.serversAfter=servers(status()).filter(s=>s.projectName===PROJECT).map(({name,state,port})=>({name,state,port}));
    report.finishedAt=new Date().toISOString();release?.();await save();
    process.removeListener('SIGINT',abort);process.removeListener('SIGTERM',abort);
  }
  console.log(`[C44 ${kind}] complete=${report.complete} valid=${report.valid??'n/a'} qualifies=${report.qualifies??'n/a'} ${out}`);
  if(report.complete && report.valid) await writeEngineReport(out);
  if(report.valid===false)process.exitCode=1;
  return report;
}

/** Static import graph parsed by V8; dynamic engines are explicit separate roots. */
async function bundleInventory(out) {
  const inventory=[];
  for(const name of (await readdir(join(ROOT,'dist/assets'))).sort()) {
    if(!/\.(js|wasm)$/.test(name)) continue;
    const file=`assets/${name}`,data=await readFile(join(ROOT,'dist',file));
    const imports=name.endsWith('.js')?new vm.SourceTextModule(data.toString()).dependencySpecifiers.map(specifier=>{
      assert.ok(specifier.startsWith('.'));return posix.normalize(posix.join(posix.dirname(file),specifier));
    }):[];
    inventory.push({file,bytes:data.length,gzipBytes:gzipSync(data).length,sha256:hash(data),imports});
  }
  const chunks=new Map(inventory.map(i=>[i.file,i]));
  const find=name=>{const file=inventory.find(i=>i.file.startsWith(`assets/${name}-`))?.file;assert.ok(file,`${name} absent`);return file;};
  function closure(roots){
    const seen=new Set();
    function visit(file){if(seen.has(file))return;assert.ok(chunks.has(file),file);seen.add(file);chunks.get(file).imports.forEach(visit);}
    roots.forEach(visit);const files=[...seen].sort();
    return {roots,files,bytes:files.reduce((s,f)=>s+chunks.get(f).bytes,0),gzipBytes:files.reduce((s,f)=>s+chunks.get(f).gzipBytes,0)};
  }
  const roots=[find('index'),find('mountStudio')];
  const initial=closure(roots),tslReady=closure([...roots,find('engine-tsl')]);
  const wasmRoots=inventory.filter(i=>/WasmFlameEngine|flame_wasm/.test(i.file)).map(i=>i.file);
  assert.ok(wasmRoots.some(f=>f.endsWith('.wasm')));
  const wasmReady=closure([...roots,...wasmRoots]);
  assert.ok(!tslReady.files.some(f=>wasmRoots.includes(f)),'Binding wasm chargé par TSL.');
  const result={inventory,initial,tslReady,wasmReady,gzip:'Somme des gzip par fichier, sans en-têtes HTTP ni cache.',
    initialDefinition:'Entrée index + mountStudio et leurs imports statiques, avant sélection dynamique du moteur.'};
  await writeFile(join(out,'inventory.json'),json(result));return result;
}
async function networkInventory(out,report,port) {
  for(const engine of ENGINES) await withChrome(out,report,async(page,_context,meta)=>{
    const responses=[];page.on('response',response=>responses.push({url:response.url(),status:response.status()}));
    const url=`http://127.0.0.1:${port}/?engine=${engine}&preset=bois&tier=M`;
    await page.goto(url);const actual=await ready(page,engine,'bois');
    const resources=await page.evaluate(()=>performance.getEntriesByType('resource').map(e=>e.toJSON()));
    const wasm=responses.filter(r=>/WasmFlameEngine|flame_wasm/.test(r.url));
    assert.equal(wasm.some(r=>/\.wasm(?:\?|$)/.test(r.url)),engine==='wasm');
    assert.deepEqual(meta.errors,[]);
    const pass={engine,identity:actual,url,resources,responses,...meta,valid:true};report.passes.push(pass);
    await writeFile(join(out,`network-${engine}.json`),json(pass));
  });
}
async function appCampaign(out,report,port,engines) {
  for(const engine of engines)for(const script of ['app:browser','app:studio','app:a11y']){
    const directory=join(out,engine,script.slice(4));await mkdir(directory,{recursive:true});
    let release;
    // app:a11y acquires the same machine lock itself; never nest it.
    if(script!=='app:a11y') release=await acquireCampaignLock(`C44 ${script}/${engine}`);
    try {
      console.log(`[C44 app] ${script}/${engine}`);
      const code=await new Promise((resolve,reject)=>{
        const child=spawn('npm',['run',script],{cwd:ROOT,stdio:'inherit',env:{...process.env,
          APP_URL:`http://127.0.0.1:${port}/`,APP_ARTIFACT_DIR:directory,C43_ENGINE:engine,
          NODE_OPTIONS:[process.env.NODE_OPTIONS,'--import=./scripts/rust/engine-test-setup.mjs'].filter(Boolean).join(' '),
        }});child.on('error',reject);child.on('exit',code=>resolve(code));
      });
      const observations=JSON.parse(await readFile(join(directory,'engine-observations.json'),'utf8'));
      assert.ok(observations.length>0);assert.ok(observations.every(o=>o.name===(engine==='wasm'?'WasmFlameEngine':'FlameCore')));
      report.passes.push({script,engine,exitCode:code,observations,valid:code===0});
    }finally{release?.();}
  }
}
