import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { posix } from 'node:path';
const root = resolve('artifacts/plan-codex-2026-10-16/2.1');
const before = JSON.parse(await readFile(join(root, 'before/report.json'), 'utf8'));
const legacyCheck=process.argv.includes('--legacy-check');
const candidate=legacyCheck?JSON.parse(await readFile(join(root,'candidate/report.json'),'utf8')):null;
const out = process.env.FLAME_QA_OUTPUT ?? join(root, legacyCheck?'legacy-restored':'candidate'); await mkdir(out, { recursive: true });
const report = { method: 'native-held-volume-mean-candidate-v1', scenes: [], errors: [], sharedMachine: true };
if(legacyCheck){
  const source=execFileSync('git',['show',`${process.env.FLAME_QA_REFERENCE ?? before.referenceCommit}:src/volume/engine/volumeRenderOps.ts`],{encoding:'utf8'});
  const canonical=source.replace(/from (['"])(\.{1,2}\/[^'"]+)\1/g,(_all,quote,path)=>`from ${quote}${posix.resolve('/src/volume/engine',path)}${quote}`)
    .replace('const temporalActive = Boolean(controls.temporalDenoise) && !reducedMotion;', 'const temporalActive = false; // Explicit legacy rollback fixture, history disabled.');
  await writeFile(join(out,'legacy-volume-render-ops.ts'),canonical);
  report.method='legacy-render-ops-on-identical-restored-fields-v1';report.referenceCommit=process.env.FLAME_QA_REFERENCE ?? before.referenceCommit;
}
let browser, page;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  page = await context.newPage(); page.setDefaultTimeout(120_000);
  await page.addInitScript(()=>performance.setResourceTimingBufferSize(3000));
  page.on('response',response=>{if(response.url().includes('/volume/VolumeFireEngine.ts'))report.engineModuleUrl=response.url();});
  page.on('response',response=>{if(response.url().includes('/volume/render/VolumeTemporalMeanNode.ts'))report.meanModuleUrl=response.url();});
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && /WebGPU|pipeline|device.?lost|validation/i.test(m.text())) report.errors.push(m.text().slice(0,1000)); });
  const ready = async () => {
    await page.waitForFunction(() => {
    const s = window.__FLAME_LAB_TEST_API__?.getState();
    return s?.status.phase === 'error' || s?.status.phase === 'ready' && !s.sceneBusy && !document.querySelector('.volume-loading-preview');
    });
    const state = await page.evaluate(() => window.__FLAME_LAB_TEST_API__.getState());
    assert.equal(state.status.phase, 'ready', state.status.message);
  };
  const command = async label => {
    await page.keyboard.press('Meta+k');
    await page.getByRole('searchbox', { name: 'Rechercher une commande' }).fill(label);
    await page.getByRole('option').filter({ hasText: label }).click();
  };
  const frames = count => page.evaluate(count => new Promise(resolve => {
    let left=count; const tick=()=>--left<=0?resolve():requestAnimationFrame(tick); requestAnimationFrame(tick);
  }), count);
  await page.goto('http://127.0.0.1:5199/legacy.html?quality=safe', { waitUntil: 'domcontentloaded' }); await ready();
  const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();
  if(!legacyCheck){
    assert(report.meanModuleUrl,'active temporal module observed');
    await page.evaluate(async moduleUrl=>{
      const {VolumeTemporalMeanNode}=await import(moduleUrl),prepare=VolumeTemporalMeanNode.prototype.prepareFrame;
      window.__temporalTargetShape={width:0,height:0,type:0,intermediateRtt:false};
      VolumeTemporalMeanNode.prototype.prepareFrame=function(...args){
        const result=prepare.apply(this,args),s=window.__temporalTargetShape;
        s.width=this._oldRT.width;s.height=this._oldRT.height;s.type=this._oldRT.texture.type;
        s.intermediateRtt=Boolean(this.textureNode.isRTTNode);return result;
      };
    },report.meanModuleUrl);
  }
  if(legacyCheck){
    assert(report.engineModuleUrl,'actual engine module observed');
    await page.evaluate(async({engineUrl,legacyUrl})=>{
      const {VolumeFireEngine}=await import(engineUrl),{attachVolumeRenderOps}=await import(legacyUrl);
      attachVolumeRenderOps(VolumeFireEngine);
      const api=window.__FLAME_LAB_TEST_API__;await api.setQuality('low');await api.setQuality('safe');
    },{engineUrl:report.engineModuleUrl,legacyUrl:`/${posix.relative(process.cwd(),resolve(out))}/legacy-volume-render-ops.ts`});
    await ready();
  }
  await command('Mode Expert');
  for (const scene of before.scenes) for (const reference of scene.captures) {
    if (await page.locator('.app-shell[data-presentation="true"]').count()) await page.keyboard.press('Escape');
    await page.locator('.panel-category-nav [data-category="principal"]').click();
    const persistence=page.locator('.control-section').filter({has:page.locator('h3',{hasText:'Scène & persistance'})});
    if(await persistence.getAttribute('data-open')==='false')await persistence.locator('.control-section__toggle').click();
    await page.getByLabel('Importer une scène Flame Lab', { exact: true }).setInputFiles(join(root,'before',reference.bundle));
    await page.getByRole('button',{name:'Charger en pause',exact:true}).click(); await ready();
    await page.getByRole('button',{name:'Présentation',exact:true}).click(); await frames(4);
    await page.evaluate(camera => window.__FLAME_LAB_TEST_API__.applyVolumeCameraPose(camera), reference.camera); await frames(6);
    const aa = await page.evaluate(() => window.__FLAME_LAB_TEST_API__.captureLookImagePair({mode:'aa'}));
    assert.equal(aa.pixels.identical,true);
    const expectedHash=legacyCheck?candidate.scenes.find(c=>c.scene===scene.scene&&c.target===reference.target).rollbackAa.hashA:reference.aa.hashA;
    const result={scene:scene.scene,target:reference.target,actualTime:reference.capturedAtSimulationTime,
      rollbackAa:aa,referenceHash:reference.aa.hashA,rollbackMatchesReference:aa.hashA===reference.aa.hashA};
    if(legacyCheck)result.legacyMatchesCandidate=aa.hashA===expectedHash;
    report.scenes.push(result);
    const stem=`${scene.scene}-${reference.target}s`;
    await page.locator('.flame-canvas').screenshot({path:join(out,`${stem}-off.png`)});
    if(!legacyCheck){
      await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true,temporalDenoise:true,temporalDenoiseDamp:.84}));
      await frames(90); assert.deepEqual(report.errors,[]);
      result.history=await page.evaluate(()=>({...window.__temporalTargetShape}));
      assert.equal(result.history.intermediateRtt,false,'volume history must not introduce a full-viewport RTT');
      await page.locator('.flame-canvas').screenshot({path:join(out,`${stem}-mean.png`)});
    }
    if(!legacyCheck && scene.scene==='default' && reference.target===6){
      await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:false}));
      result.performance=await page.evaluate(()=>new Promise(resolve=>{
        const intervals=[];let previous;const start=performance.now();const tick=now=>{
          if(previous!==undefined)intervals.push(now-previous);previous=now;
          if(now-start<10000)return requestAnimationFrame(tick);
          const sorted=[...intervals].sort((a,b)=>a-b),p=q=>sorted[Math.floor(q*(sorted.length-1))];
          resolve({durationMs:now-start,samples:intervals.length,medianFps:1000/p(.5),intervalP95Ms:p(.95),intervalMeanMs:intervals.reduce((a,b)=>a+b,0)/intervals.length});
        };requestAnimationFrame(tick);
      }));
      await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true}));
    }
    await writeFile(join(out,'progress.json'),JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify({scene:result.scene,target:result.target,oldPixelsExact:result.rollbackMatchesReference,
      legacyMatchesCandidate:result.legacyMatchesCandidate,performance:result.performance}));
  }
  if(legacyCheck)assert(report.scenes.every(s=>s.legacyMatchesCandidate),'legacy/candidate must agree on identical restored inputs');
  assert.deepEqual(report.errors,[]);report.result='PASS';
}catch(error){report.result='FAIL';report.failure=error.stack??String(error);process.exitCode=1;
  await page?.screenshot({path:join(out,'failure.png')}).catch(()=>{});}
finally{await browser?.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({result:report.result,failure:report.failure}));
