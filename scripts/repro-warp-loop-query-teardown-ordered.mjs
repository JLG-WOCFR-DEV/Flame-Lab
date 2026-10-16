import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
import { chromium } from 'playwright';
import { sha256, fingerprintRuntimeSource } from './build-provenance/identity.mjs';

const mode = process.argv[2], out = resolve(process.argv[3]); assert(['immediate', 'drained', 'dispose-then-drain'].includes(mode));
await mkdir(dirname(out), { recursive: true }); await mkdir(out);
const reference = JSON.parse(await readFile('artifacts/lifetime-warp-alignment-2026-10-14/matrix-r1/report.json'));
const prior = reference.cases.find(c => c.quality === 'balanced' && c.recipe === 'animated-jet');
const errors = [], report = { method: 'minimal-inflight-timestamp-close-repro-v1', mode,
  producerSha256: sha256(await readFile(import.meta.filename)), sourceBefore: await fingerprintRuntimeSource(process.cwd()), errors };
const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', e => errors.push(e.message));
try {
  await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=balanced');
  await page.waitForFunction(() => window.flameCampaign);
  await page.evaluate(async () => {
    const c = window.flameCampaign;
    const { FrozenRendererFrames } = await import('/src/volume/frozenRendererFrames.ts');
    const frames = new FrozenRendererFrames(c.engine.renderer, () => c.engine.disposed || c.engine.gpuDeviceLost);
    await frames.freeze();
    try { await frames.render(() => c.engine.renderPipeline.render()); await c.runtime.device.queue.onSubmittedWorkDone(); }
    finally { await frames.release(); }
  });
  report.result = await page.evaluate(async mode => {
    const c = window.flameCampaign, e = c.engine;
    const state = () => ({ enginePending: e.gpuTimingPending, promise: !!e.gpuTimingResolvePromise,
      pools: Object.fromEntries(Object.entries(e.renderer.backend.timestampQueryPool).map(([name,p]) =>
        [name,{ pending: !!p.pendingResolve, mapState: p.resultBuffer?.mapState ?? 'destroyed' }])) });
    if (!e.capabilities.timestampQuery) throw new Error('Timestamp API absent');
    e.nextGpuTimingResolveAt = 0; e.scheduleGpuTimingResolve(performance.now());
    const before = state();
    if (!before.promise || !Object.values(before.pools).some(p => p.mapState === 'pending')) throw new Error('Repro did not reach pending mapAsync');
    if (mode === 'drained') {
      await e.renderer.setAnimationLoop(null); await e.waitForPendingGpuTiming(2000);
      if (e.gpuTimingResolvePromise) throw new Error('Pending query did not drain within 2 s');
    }
    if (mode === 'dispose-then-drain') { e.dispose(); await e.waitForPendingGpuTiming(2000);
      if (e.gpuTimingResolvePromise) throw new Error('Disposed engine query did not drain within 2 s'); }
    const afterWait = state(); window.loopStudy?.alignment?.configure(false);
    e.dispose(); c.runtime.device.destroy();
    return { before, afterWait, disposed: e.disposed, deviceDestroyed: true };
  }, mode);
  await page.waitForTimeout(150);
} catch (e) { errors.push(e.stack || e.message); }
finally { await browser.close(); report.sourceAfter = await fingerprintRuntimeSource(process.cwd()); }
report.status = errors.length ? 'red-timestamp-close' : 'green-timestamp-close';
await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ status: report.status, result: report.result, errors }));
if (errors.length) process.exitCode = 1;
