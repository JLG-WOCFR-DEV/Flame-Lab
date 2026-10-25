/** C43 live contract smoke; explicit image captures, never field readbacks. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './refonte/flame-server-guard.mjs';
const production = process.argv.includes('--production');
const dir = `artifacts/refonte/C43/${production ? 'smoke-production' : 'smoke'}`;
await mkdir(dir, { recursive: true });
let release;
while (!release) { try { release = await acquireCampaignLock('C43 engine smoke'); } catch (error) { console.log(error.message); await new Promise(r => setTimeout(r, 5000)); } }
let browser;
const errors = [], rows = [], expectedLoss = [], consoleReads = [];
let injectingLoss = false;
try {
  browser = await chromium.launch({ channel:'chrome', headless:false, args:['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport:{width:1280,height:900}, deviceScaleFactor:1 });
  await context.addInitScript(() => {
    window.c43Devices = { created:0, live:0, peak:0 };
    const request = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...args) {
      const device = await request.apply(this,args), counts = window.c43Devices;
      counts.created++; counts.live++; counts.peak = Math.max(counts.live,counts.peak);
      const destroy = device.destroy.bind(device); let destroyed = false;
      device.destroy = () => { if (!destroyed) { counts.live--; destroyed=true; } destroy(); };
      window.c43Device = device;
      return device;
    };
  });
  const page = await context.newPage();
  page.on('pageerror', e => { errors.push(String(e.stack ?? e)); console.error(e.stack ?? e); });
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const target = injectingLoss ? expectedLoss : errors;
    consoleReads.push(Promise.all(m.args().map(arg => arg.evaluate(value => value instanceof Error ? value.message : String(value))))
      .then(values => target.push(values.join(' '))));
  });
  await page.goto('http://127.0.0.1:5343/?preset=bois&tier=S');
  await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready');
  if (!production) assert.equal(await page.evaluate(() => window.__FLAME_CORE__.constructor.name), 'FlameCore');
  assert.equal(await page.evaluate(() => Boolean(window.__FLAME_CORE__.renderer) && !window.__FLAME_CORE__.native), true);
  const initialResources = await page.evaluate(() => performance.getEntriesByType('resource').map(entry => entry.name));
  assert.ok(initialResources.every(url => !/wasm|WasmFlameEngine/.test(url)), 'Default TSL fetched wasm');
  await writeFile(`${dir}/tsl-resources.json`, JSON.stringify(initialResources, null, 2));
  await page.evaluate(() => window.__FLAME_CORE__.dispose());
  for (const preset of process.argv.includes('--quick') ? ['bois'] : ['bois','bougie','torche','brasier','lance','fumee']) {
    await page.goto(`http://127.0.0.1:5343/?engine=wasm&preset=${preset}&tier=M&audio=0`);
    await page.bringToFront();
    await page.waitForFunction(() => ['ready','error'].includes(document.querySelector('.studio')?.dataset.phase), null, {timeout:120000});
    assert.equal(await page.locator('.studio').getAttribute('data-phase'),'ready',await page.locator('body').innerText());
    const result = await page.evaluate(async () => {
      const core = window.__FLAME_CORE__;
      const before = await new Promise(resolve => { const off = core.onMetrics(m=>{off();resolve(m.simulationTime);}); });
      core.setPaused(true);
      const after = await new Promise(resolve => setTimeout(()=>{const off=core.onMetrics(m=>{off();resolve(m.simulationTime);});},100));
      core.resetSimulation(); core.renderFrame();
      const reset = await new Promise(resolve => { const off=core.onMetrics(m=>{off();resolve(m.simulationTime);}); });
      core.setPaused(false);
      return { engine:core.constructor.name, native: Boolean(core.native) && !core.renderer,
        preset:core.presetId, before,after,reset,devices:window.c43Devices,hidden:document.hidden };
    });
    if (!production) assert.equal(result.engine,'WasmFlameEngine');
    assert.equal(result.native,true); assert.equal(result.preset,preset);
    assert.equal(result.before,result.after); assert.equal(result.reset,0); assert.equal(result.devices.peak,1); assert.equal(result.hidden,false);
    await page.waitForTimeout(1000);
    await page.screenshot({path:`${dir}/${preset}.png`}); rows.push(result);
    await page.evaluate(() => window.__FLAME_CORE__.dispose());
    assert.equal(await page.evaluate(()=>window.c43Devices.live),0);
    console.log(JSON.stringify(result));
  }
  // Real WebGPU destruction while rAF is stopped: notification cannot depend on a frame.
  await page.goto('http://127.0.0.1:5343/?engine=wasm&preset=bois&tier=S');
  await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready');
  injectingLoss = true;
  await page.evaluate(async () => {
    window.__FLAME_CORE__.stop();
    await window.c43Device.queue.onSubmittedWorkDone();
    window.c43Device.destroy();
  });
  await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'error');
  assert.equal(await page.evaluate(() => window.c43Devices.live), 0);
  assert.match(await page.locator('body').innerText(), /Device WebGPU perdu/);
  await Promise.all(consoleReads);
  assert.deepEqual(expectedLoss, [], 'Loss reaches the UI without an uncaught error');
  assert.deepEqual(errors,[]);
} finally {
  await browser?.close(); release();
  await writeFile(`${dir}/report.json`,JSON.stringify({rows,errors,expectedLoss},null,2));
}
