/** C45 short instrumentation check. No parity campaign or baseline write. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { acquireCampaignLock, competingFlameServers } from './flame-server-guard.mjs';
const out = process.env.C45_TRACE_OUT ?? 'artifacts/refonte/C45/browser';
const url = process.env.C45_TRACE_URL ?? 'http://127.0.0.1:5345';
await mkdir(out, { recursive: true });
const release = await acquireCampaignLock('C45 trace instrumentation');
const report = { startedAt: new Date().toISOString(), url, runs: [], errors: [] };
let browser;
try {
  const root = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/, '');
  const servers = JSON.parse(execFileSync('portly',['status','--json'],{encoding:'utf8'})).projects.flatMap(p=>p.servers);
  const port = Number(new URL(url).port);
  report.server = servers.find(s=>s.port===port && s.directory===root && s.state==='running' && s.healthy);
  assert.ok(port>=5200 && report.server && report.server.command.includes('.vite-C45'), 'Dedicated healthy Portly server required');
  assert.deepEqual(competingFlameServers(servers,{root,allowedPorts:[port]}),[]);
  browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--enable-unsafe-webgpu','--ignore-gpu-blocklist'] });
  report.browser = browser.version();
  for (const engine of ['tsl','wasm']) {
    const context = await browser.newContext({ viewport: {width:1280,height:900}, deviceScaleFactor:1, reducedMotion:'no-preference' });
    await context.addInitScript(() => {
      window.c45 = { maps:0, devices:0 };
      const map = GPUBuffer.prototype.mapAsync;
      GPUBuffer.prototype.mapAsync = function (...args) { window.c45.maps++; return map.apply(this,args); };
      const request = GPUAdapter.prototype.requestDevice;
      GPUAdapter.prototype.requestDevice = async function (...args) { window.c45.devices++; return request.apply(this,args); };
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', e => { if (e.type() === 'error') errors.push(e.text()); });
    const run = { engine, errors }; report.runs.push(run);
    try {
      await page.goto(`${url}/core.html?engine=${engine}&preset=bois&tier=M&trace=1&traceFreeze=1&traceMaxSubsteps=1&traceDpr=1&traceWidth=1280&traceHeight=900`);
      await page.bringToFront();
      await page.waitForFunction(() => window.__FLAME_CORE__ && window.__FLAME_TRACE__, null, {timeout:120000});
      await page.waitForTimeout(1500);
      run.initial = await page.evaluate(() => ({...window.c45, engine:window.__FLAME_CORE__.engineId, visible:!document.hidden,
        width:document.querySelector('canvas').width, height:document.querySelector('canvas').height, conditions:window.__FLAME_TRACE__.conditions}));
      assert.equal(run.initial.engine,engine); assert.equal(run.initial.conditions.engine,engine); assert.equal(run.initial.visible,true);
      assert.equal(run.initial.devices,1); assert.equal(run.initial.maps,0); assert.equal(run.initial.width,1280); assert.equal(run.initial.height,900);
      await page.evaluate(() => window.__FLAME_TRACE__.reset());
      await page.waitForTimeout(1800); // Cross both the TSL (64) and wasm (100) query-set boundaries.
      assert.equal(await page.evaluate(() => window.c45.maps),0,'No mapAsync in frame callbacks, even during a trace window');
      run.trace = await page.evaluate(() => window.__FLAME_TRACE__.snapshot());
      assert.deepEqual(run.trace.errors,[]); assert.equal(run.trace.droppedRecords,0);
      assert.ok(run.trace.frames.length > 100);
      assert.equal(run.trace.gpu.length,run.trace.frames.length);
      for (const s of ['simulation','light','scene','raymarch','temporal','bloom','composition']) {
        assert.ok(run.trace.gpu.some(g => g.sections[s].status === 'present'), `${engine}: missing ${s}`);
      }
      assert.equal(run.trace.readbacks.outsideSnapshot,0); assert.ok(run.trace.readbacks.snapshot>0);
      const after = await page.evaluate(() => window.c45.maps);
      await page.waitForTimeout(250);
      assert.equal(await page.evaluate(() => window.c45.maps),after);
      await page.screenshot({path:`${out}/${engine}.png`});
      // A second explicit window checks reuse and paused simulation absence.
      await page.evaluate(async () => { await window.__FLAME_TRACE__.reset(); window.__FLAME_CORE__.setPaused(true); });
      await page.waitForTimeout(200);
      run.paused = await page.evaluate(() => window.__FLAME_TRACE__.snapshot());
      assert.deepEqual(run.paused.errors,[]);
      assert.ok(run.paused.gpu.length>0);
      assert.ok(run.paused.gpu.every(g=>g.sections.simulation.status==='absent' && g.simulationMs===null));
      if (engine === 'tsl') {
        // Faithful C17 traceBloom=0 bypass, isolated from the delivered adapter.
        // The same paused Bois M state and timestamp instrumentation are used on both sides.
        run.bloomComparison = [];
        for (const bypass of [true,false]) {
          await page.evaluate(async bypass => {
            const c=window.__FLAME_CORE__, b=c.volume.bloomPass;
            c.setRenderParams({bloomStrength:0});
            if (bypass) {
              window.c45.bloomUpdate=b.updateBefore;
              b.updateBefore.call(b,{renderer:c.renderer});
              b.updateBefore=()=>undefined;
            } else b.updateBefore=window.c45.bloomUpdate;
            await window.__FLAME_TRACE__.reset(); c.setPaused(true);
          },bypass);
          await page.waitForTimeout(500);
          const sample = await page.evaluate(() => window.__FLAME_TRACE__.snapshot());
          assert.deepEqual(sample.errors,[]); assert.equal(sample.readbacks.outsideSnapshot,0);
          assert.ok(sample.gpu.every(g=>g.sections.bloom.status===(bypass?'absent':'present')));
          const phase=bypass?'legacy-bypass':'complete';
          run.bloomComparison.push({phase,bloomStrength:0,trace:sample});
          await page.screenshot({path:`${out}/bloom-${phase}.png`});
        }
      }
      // One controlled 34 ms interval proves the native timestamp slots retain BOTH steps.
      run.twoSteps = await page.evaluate(async () => {
        const c=window.__FLAME_CORE__;
        c.stop(); window.__FLAME_TRACE__.dispose();
        const {installBenchTrace}=await import('/src/core-app/trace.ts');
        const q=new URLSearchParams(location.search); q.set('traceMaxSubsteps','2');
        const t=window.__FLAME_TRACE__=installBenchTrace(c,q);
        c.start(); await t.reset(); c.frame(performance.now()+34); c.stop();
        return t.snapshot();
      });
      assert.deepEqual(run.twoSteps.errors,[]); assert.equal(run.twoSteps.frames.length,1);
      assert.equal(run.twoSteps.frames[0].substeps,2);
      assert.equal(run.twoSteps.gpu[0].compute.filter(r=>r.name==='simulation').length,2);
      // C37 clock: two stops/resumes, exact one fixed step per rAF on both implementations.
      const { installClock } = await import('../recipes/capture.mjs');
      const camera = await page.evaluate(() => window.__FLAME_CORE__.getCameraPose());
      await page.evaluate(installClock,{camera,regression:null});
      run.clock = [];
      for (const t of [0.1,0.2]) run.clock.push(await page.evaluate(t=>window.__RECIPES__.advance(t),t));
      assert.deepEqual(run.clock.map(s=>s.steps),[6,12]);
      assert.deepEqual(errors,[]);
      await page.evaluate(() => { window.__FLAME_TRACE__.dispose(); window.__FLAME_CORE__.dispose(); });
      console.log(`${engine}: ${run.trace.frames.length} frames, ${run.trace.gpu.length} GPU samples, 0 mapAsync during rendering`);
    } finally { await context.close(); }
  }
  const held = c => ['freeze','raySteps','renderScale','maxSubsteps','pressureCycles','dpr','width','height','framingOffset','camera','simulationDt','bloomStrength','temporalBlend','bloomPasses'].map(k=>[k,c[k]]);
  assert.deepEqual(held(report.runs[0].initial.conditions), held(report.runs[1].initial.conditions));
  report.withoutTimestamps=[];
  for (const engine of ['tsl','wasm']) {
    const context=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1});
    // Capability masking, not a claim about physically unsupported hardware.
    await context.addInitScript(() => {
      const descriptor=Object.getOwnPropertyDescriptor(GPUAdapter.prototype,'features');
      Object.defineProperty(GPUAdapter.prototype,'features',{get() {
        return new Set([...descriptor.get.call(this)].filter(f=>f!=='timestamp-query'));
      }});
    });
    const page=await context.newPage(), errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',e=>{if(e.type()==='error')errors.push(e.text());});
    try {
      await page.goto(`${url}/core.html?engine=${engine}&preset=bois&tier=M&trace=1&traceFreeze=1`);
      await page.bringToFront();
      await page.waitForFunction(()=>window.__FLAME_CORE__ && window.__FLAME_TRACE__,null,{timeout:120000});
      const conditions=await page.evaluate(()=>window.__FLAME_TRACE__.conditions);
      assert.equal(conditions.engine,engine); assert.equal(conditions.gpuSupported,false);
      assert.equal(conditions.gpuUnavailableReason,'timestamp-query absent');
      const windows=[];
      for(let i=0;i<2;i++) {
        await page.evaluate(()=>window.__FLAME_TRACE__.reset()); await page.waitForTimeout(150);
        const t=await page.evaluate(()=>window.__FLAME_TRACE__.snapshot());
        assert.ok(t.frames.length>0); assert.deepEqual(t.gpu,[]); assert.deepEqual(t.errors,[]);
        assert.deepEqual(t.readbacks,{snapshot:0,outsideSnapshot:0}); windows.push(t);
      }
      assert.deepEqual(errors,[]); report.withoutTimestamps.push({engine,conditions,windows,errors});
      console.log(`${engine}: timestamp-query masked, two CPU-only trace windows, 0 mapAsync`);
    } finally {await context.close();}
  }
} catch (error) { report.errors.push(error.stack); process.exitCode = 1; }
finally {
  await browser?.close(); release(); report.finishedAt = new Date().toISOString();
  await writeFile(`${out}/report.json`,JSON.stringify(report,null,2)+'\n');
}
assert.deepEqual(report.errors,[]);
