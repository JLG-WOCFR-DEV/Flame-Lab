import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';
const arg = (key, fallback) => { const i = process.argv.indexOf('--' + key); return i < 0 ? fallback : process.argv[i + 1]; };
const out = resolve(arg('out', 'output/playwright/emission-reconstruction-option-2026-10-12/gpu-r1'));
await mkdir(out, { recursive: true });
const report = { method: 'world-emission-option-runtime-gpu-v1', startedAt: new Date().toISOString(),
  sourceBefore: await fingerprintRuntimeSource(process.cwd()), cases: [], synthetic: [], cleanup: [], errors: [], warnings: [],
  scope: { nativeUi: false, nativePerformanceBaseline: false, physicalValidation: false, windowsNvidia: false } };
let browser;
async function visit(quality, small, action) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await context.newPage(); page.setDefaultTimeout(120000);
  page.on('pageerror', e => report.errors.push(e.stack || e.message));
  page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()); if (m.type() === 'warning') report.warnings.push(m.text()); });
  try {
    await page.goto(`http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=${quality}${small ? '&small=1' : ''}`);
    await page.waitForFunction(() => window.flameCampaign);
    report.environment = await page.evaluate(() => window.flameCampaign.runtime.capabilities);
    assert.equal(report.environment.adapterIsFallback, false);
    await action(page);
  } finally {
    report.cleanup.push(await page.evaluate(() => {
      const c = window.flameCampaign, cache = c.engine.emissionReconstructionCache;
      let textureDisposals = 0, passDisposals = 0;
      cache?.texture.addEventListener('dispose', () => textureDisposals++);
      cache?.pass.addEventListener('dispose', () => passDisposals++);
      c.engine.dispose(); c.engine.dispose();
      const status = c.engine.getEmissionReconstructionStatus();
      c.runtime.device.destroy();
      return { disposed: c.engine.disposed, status, textureDisposals, passDisposals, hadCache: !!cache, deviceDestroyed: true };
    }).catch(e => ({ error: e.message })));
    await context.close();
  }
}
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  for (const quality of arg('quality', 'safe,balanced').split(',')) await visit(quality, false, async page => {
    const result = await page.evaluate(async () => {
      const c = window.flameCampaign, e = c.engine;
      const h = await import('/scripts/fixtures/jet-temperature-reconstruction-probes.mjs');
      const { FrozenRendererFrames } = await import('/src/volume/frozenRendererFrames.ts');
      const initial = e.getEmissionReconstructionStatus();
      await h.prepareTemperatureJet(c); await h.advanceTemperatureJet(c, 360);
      const before = await h.temperatureFieldHashes(c), clock = e.simulationTime, canonical = e.volumeMaterial.scatteringEmissiveNode;
      const key = e.volumeMaterial.customProgramCacheKey(), records = [];
      if (e.floor) e.floor.visible = false; if (e.studioRoom) e.studioRoom.visible = false;
      e.setViewportBackgroundColor('#050508');
      const driver = new FrozenRendererFrames(e.renderer, () => e.disposed || e.gpuDeviceLost);
      await driver.freeze();
      try {
        for (const [mode, enabled] of [['current', false], ['linear', true], ['linear-repeat', true], ['rollback', false]]) {
          const controls = { ...c.controls, emissionReconstruction: enabled }; e.applyControls(controls, false);
          let png, renderCalls;
          await driver.render(() => {
            e.uRenderFrameIndex.value = 202; const start = e.renderer.info.render.calls;
            e.renderPipeline.render(); renderCalls = e.renderer.info.render.calls - start;
            png = e.canvas.toDataURL('image/png').split(',')[1];
          });
          await c.runtime.device.queue.onSubmittedWorkDone();
          records.push({ mode, png, renderCalls, status: e.getEmissionReconstructionStatus() });
        }
        const cache = e.emissionReconstructionCache, values = await c.read(cache.texture);
        let invalidFlags = 0, max = -Infinity, min = Infinity, nonfinite = 0;
        for (let i = 0; i < values.length; i += 4) { invalidFlags += values[i+3]; for (let k = 0; k < 3; k++) {
          max = Math.max(max, values[i+k]); min = Math.min(min, values[i+k]); if (!Number.isFinite(values[i+k])) nonfinite++;
        } }
        return { quality: c.quality, grid: c.grid, initial, records, before, after: await h.temperatureFieldHashes(c),
          clock, clockAfter: e.simulationTime, canonicalEmissionPreserved: canonical === e.volumeMaterial.scatteringEmissiveNode,
          originalKeyRestored: key === e.volumeMaterial.customProgramCacheKey(), stats: { min, max, invalidFlags, nonfinite }, errors: [...c.errors] };
      } finally { await driver.release(); }
    });
    report.cases.push(result);
    for (const record of result.records) {
      const data = Buffer.from(record.png, 'base64'), png = utilsBundle.PNG.sync.read(data);
      const file = `${quality}-${record.mode}.png`; await writeFile(join(out, file), data);
      record.png = { file, sha256: sha256(data), pixelSha256: sha256(png.data), width: png.width, height: png.height };
      assert(record.renderCalls >= 3);
    }
    const [current, linear, repeat, rollback] = result.records;
    assert.equal(current.png.pixelSha256, rollback.png.pixelSha256); assert.equal(linear.png.pixelSha256, repeat.png.pixelSha256);
    assert.notEqual(current.png.pixelSha256, linear.png.pixelSha256); assert.equal(result.initial.ownedBytes, 0);
    assert.equal(current.status.updates, 0); assert.equal(linear.status.updates, 1); assert.equal(repeat.status.updates, 2);
    assert.equal(rollback.status.updates, 2); assert.equal(rollback.status.active, false);
    assert.equal(linear.status.active, true); assert.equal(linear.status.ownedBytes, result.grid.reduce((a,b) => a*b, 1)*8);
    assert.deepEqual(result.before, result.after); assert.equal(result.clock, result.clockAfter);
    assert.equal(result.canonicalEmissionPreserved, true); assert.equal(result.originalKeyRestored, true);
    assert.equal(result.stats.nonfinite, 0); assert.equal(result.stats.invalidFlags, 0); assert(result.stats.max > 1);
    assert.deepEqual(result.errors, []);
  });
  for (const kind of ['signed-finite', 'hdr-overflow', 'nonfinite']) await visit('safe', true, async page => {
    const result = await page.evaluate(async kind => {
      const c = window.flameCampaign, e = c.engine;
      const { Fn, uniform, vec2, vec3, vec4, instancedArray } = await import('/scripts/fixtures/emission-option-tsl.mjs');
      const { prepareEmissionReconstruction } = await import('/src/volume/engine/volumeEmissionReconstructionOps.ts');
      const zero = uniform(0), colour = kind === 'nonfinite' ? vec3(zero.div(zero)) : kind === 'hdr-overflow' ? vec3(100000, -100000, 1) : vec3(-250, 120, 3);
      // Synthetic constant emission law isolates half storage and the ray fallback.
      // It is not a physical state or the production palette.
      e.volumeMaterial.scatteringEmissiveNode = Fn(() => colour);
      c.seed(e.dyeA, [1, 4, 0, 0]); c.seed(e.velocityA, [0, 0, 0, 0]); e.uCoarseEmptyThreshold.value = -1;
      e.applyControls({ ...c.controls, emissionReconstruction: true }, false);
      prepareEmissionReconstruction(e); await c.runtime.device.queue.onSubmittedWorkDone();
      const values = await c.read(e.emissionReconstructionCache.texture);
      let flags = 0, min = Infinity, max = -Infinity, invalid = 0;
      for (let i = 0; i < values.length; i+=4) { flags += values[i+3]; for (let k = 0; k < 3; k++) {
        min = Math.min(min, values[i+k]); max = Math.max(max, values[i+k]); if (!Number.isFinite(values[i+k])) invalid++;
      } }
      const status = e.getEmissionReconstructionStatus();
      const output = instancedArray(1, 'vec4');
      const rayProbe = Fn(() => output.element(0).assign(vec4(e.volumeMaterial.flameReconstructedEmissionNode({
        positionRay: e.uVolumeCenter, volumeSample: vec4(1, 4, 0, 0), flameOpticalSample: vec2(1, 0) }), 0)))().compute(1);
      let ray;
      try { await c.compute(rayProbe); ray = Array.from(new Float32Array(await e.renderer.getArrayBufferAsync(output.value))).slice(0, 3); }
      finally { rayProbe.dispose(); e.renderer.backend.destroyAttribute(output.value); }
      e.uFlameOpticalActive.value = 1; prepareEmissionReconstruction(e);
      const optical = e.getEmissionReconstructionStatus();
      return { kind, n: c.n, flags, min, max, invalid, ray: ray.map(v => Number.isNaN(v) ? "NaN" : v), status, optical, errors: [...c.errors] };
    }, kind);
    report.synthetic.push(result); assert.equal(result.invalid, 0); assert.deepEqual(result.errors, []);
    if (kind === 'signed-finite') { assert.equal(result.flags, 0); assert.equal(result.min, -250); assert.equal(result.max, 120); assert.deepEqual(result.ray, [-250,120,3]); }
    else { assert.equal(result.flags, result.n); assert.equal(result.min, 0); assert.equal(result.max, 0); assert.deepEqual(result.ray, kind==='hdr-overflow'?[100000,-100000,1]:['NaN','NaN','NaN']); }
    assert.equal(result.optical.active, false); assert.equal(result.optical.updates, result.status.updates);
  });
  for (const cleanup of report.cleanup) { assert.equal(cleanup.disposed, true); assert.equal(cleanup.status.ownedBytes, 0);
    assert.equal(cleanup.status.disposed, true); assert.equal(cleanup.textureDisposals, 1); assert.equal(cleanup.passDisposals, 1); }
} catch (error) { report.errors.push(error.stack || error.message); }
finally {
  await browser?.close(); report.sourceAfter = await fingerprintRuntimeSource(process.cwd());
  if (report.sourceBefore.value !== report.sourceAfter.value) report.errors.push('Runtime sources changed');
  report.completedAt = new Date().toISOString(); report.status = report.errors.length ? 'fail' : 'pass';
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log('[emission-option]', report.status, report.errors); if (report.errors.length) process.exitCode = 1;
