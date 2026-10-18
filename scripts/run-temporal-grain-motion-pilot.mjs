import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';

const folder = 'artifacts/temporal-mean-grain-2026-10-14/motion-pilot-r1'; await mkdir(folder);
const referencePath = 'artifacts/temporal-mean-grain-2026-10-14/held-matrix-r1/report.json';
const referenceBytes = await readFile(referencePath), reference = JSON.parse(referenceBytes);
const prior = reference.cases.find(c => c.quality === 'safe' && c.recipe === 'animated-jet'); assert(prior);
const files = ['scripts/run-temporal-grain-motion-pilot.mjs', 'scripts/fixtures/temporal-grain-motion-probes.mjs',
  'scripts/fixtures/TemporalMeanNode.mjs', 'scripts/fixtures/temporal-grain-held-probes.mjs', 'scripts/fixtures/lifetime-warp-loop-v2-probes.mjs',
  'scripts/fixtures/scene-dye-transport-probes.mjs', 'scripts/fixtures/source-look-calibration-probes.mjs', 'scripts/fixtures/jet-temperature-reconstruction-probes.mjs',
  'scripts/fixtures/flame-field-gpu.html', 'src/volume/frozenRendererFrames.ts', 'src/diagnostics/frameIntervalSession.ts',
  'node_modules/three/examples/jsm/tsl/display/AfterimageNode.js', 'node_modules/three/src/nodes/utils/RTTNode.js', 'node_modules/three/examples/jsm/tsl/display/BloomNode.js'];
const protocol = await Promise.all(files.map(async path => ({ path, sha256: sha256(await readFile(path)) })));
const r = { method: 'temporal-grain-production-engine-loop-source-camera-reset-stop-pilot-v1', startedAt: new Date().toISOString(),
  sourceBefore: await fingerprintRuntimeSource(process.cwd()), protocol, reference: { path: referencePath, sha256: sha256(referenceBytes) },
  cases: [], cleanup: [], errors: [], warnings: [], scope: { nativeUi: false, qaHostUsesProductionEngineLoop: true, exclusiveMachineWorkload: false,
    runtimeModified: false, defaultPromoted: false, perFrameVolumeReadback: false, videoReencoded: false, videoRetimed: false,
    performanceBaseline: false, physicalQualification: false, automaticHistoryInvalidation: false, windowsNvidia: false } };
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  for (const mode of ['original', 'mean', 'after-image']) {
    const id = 'safe-animated-jet-' + mode, out = join(folder, id); await mkdir(out);
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1,
      recordVideo: { dir: out, size: { width: 1280, height: 900 } } });
    const page = await context.newPage(); page.setDefaultTimeout(180000);
    page.on('pageerror', e => r.errors.push(e.stack || e.message));
    page.on('console', m => { if (m.type() === 'error') r.errors.push(m.text()); if (m.type() === 'warning') r.warnings.push(m.text()); });
    const c = { id, mode, quality: 'safe', recipe: 'animated-jet', scheme: 'maccormack', f1: true }; r.cases.push(c);
    try {
      await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=safe'); await page.bringToFront();
      await page.waitForFunction(() => window.flameCampaign, null, { timeout: 90000 });
      c.environment = await page.evaluate(() => window.flameCampaign.runtime.capabilities); assert.equal(c.environment.adapterIsFallback, false);
      await page.addStyleTag({ content: 'canvas{width:879px!important;height:779px!important}' });
      await page.evaluate(() => window.flameCampaign.engine.applyViewportSize(879, 779));
      c.prepared = await page.evaluate(async ({ document: d, camera, mode }) => {
        window.temporalMotion = await import('/scripts/fixtures/temporal-grain-motion-probes.mjs');
        window.temporalStudy = await window.temporalMotion.prepareTemporalMotion(window.flameCampaign, d, camera, mode);
        const s = window.temporalStudy; return { prepared: s.prepared, initialFields: s.initialFields, warm: s.warm,
          endpoint: window.temporalMotion.loopEndpoint(window.flameCampaign), status: s.alignment.status() };
      }, { document: prior.prepared.document, camera: prior.prepared.camera, mode });
      assert.deepEqual(c.prepared.initialFields, prior.result.fieldHashesBefore);
      c.shape = await page.evaluate(() => {
        const canvas = window.flameCampaign.engine.canvas, rect = canvas.getBoundingClientRect();
        const marker = document.createElement('div'); marker.id = 'motion-phase-marker';
        marker.style.cssText = 'position:fixed;left:8px;top:8px;width:24px;height:24px;background:#222;z-index:100';
        const caption = document.createElement('div'); caption.id = 'motion-phase-label';
        caption.style.cssText = 'position:fixed;left:40px;top:8px;padding:4px;background:#111;color:white;z-index:100;font:14px monospace';
        document.body.append(marker, caption);
        return { canvas: [canvas.width, canvas.height], rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } };
      });
      c.source = await page.evaluate(label => window.temporalMotion.collectEngineLoop(window.flameCampaign, window.temporalStudy,
        { target: 4.5, emissionEnabled: true, label }), mode + ' source');
      await page.evaluate(() => document.querySelector('#motion-phase-marker').style.backgroundColor = '#222');
      c.camera = await page.evaluate(() => window.temporalMotion.cameraPauseMotion(window.flameCampaign, window.temporalStudy));
      await page.evaluate(() => document.querySelector('#motion-phase-marker').style.backgroundColor = '#222');
      c.reset = await page.evaluate(() => window.temporalMotion.captureHistoryReset(window.flameCampaign, window.temporalStudy));
      for (const shot of c.reset.records) {
        const bytes = Buffer.from(shot.png, 'base64'), png = utilsBundle.PNG.sync.read(bytes), file = shot.mode + '.png';
        await writeFile(join(out, file), bytes);
        shot.png = { file, bytes: bytes.length, sha256: sha256(bytes), pixelSha256: sha256(png.data), width: png.width, height: png.height };
      }
      c.resume = await page.evaluate(label => window.temporalMotion.collectEngineLoop(window.flameCampaign, window.temporalStudy,
        { target: 6, emissionEnabled: true, label }), mode + ' resume');
      c.cut = await page.evaluate(label => window.temporalMotion.collectEngineLoop(window.flameCampaign, window.temporalStudy,
        { target: 9, emissionEnabled: false, label }), mode + ' source-off');
      c.end = await page.evaluate(async () => {
        document.querySelector('#motion-phase-marker').style.backgroundColor = '#00ff00';
        document.querySelector('#motion-phase-label').textContent = 'end — emission stopped';
        const start = performance.now(); await new Promise(resolve => {
          const tick = () => performance.now() - start >= 600 ? resolve() : requestAnimationFrame(tick); requestAnimationFrame(tick);
        });
        return window.temporalMotion.loopEndpoint(window.flameCampaign);
      });
      console.log('[temporal-motion]', mode, 'received');
    } finally {
      r.cleanup.push(await page.evaluate(async id => {
        const c = window.flameCampaign;
        const study = window.temporalStudy ? window.temporalMotion.disposeTemporalMotion(c, window.temporalStudy) : null;
        c.engine.dispose(); await c.engine.waitForPendingGpuTiming(5000); if (c.engine.gpuTimingResolvePromise) throw Error('Timing drain incomplete');
        c.runtime.device.destroy(); return { id, study, engineDisposed: c.engine.disposed, timestampDrained: true, deviceDestroyed: true };
      }, id).catch(e => ({ id, error: e.message })));
      await context.close(); const path = await page.video().path(), target = join(out, 'motion.webm'); await rename(path, target);
      const bytes = await readFile(target); c.video = { file: 'motion.webm', bytes: bytes.length, sha256: sha256(bytes) };
      await writeFile(join(out, 'report.json'), JSON.stringify(c, null, 2) + '\n');
    }
  }
} catch (e) { r.errors.push(e.stack || e.message); }
finally {
  await browser?.close(); r.sourceAfter = await fingerprintRuntimeSource(process.cwd());
  if (r.sourceAfter.value !== r.sourceBefore.value) r.errors.push('Runtime source changed');
  for (const p of protocol) if (sha256(await readFile(p.path)) !== p.sha256) r.errors.push('Protocol changed ' + p.path);
  if (r.cleanup.some(c => c.error)) r.errors.push('Incomplete cleanup');
  r.completedAt = new Date().toISOString(); r.status = r.errors.length ? 'fail' : 'received-review-pending';
  await writeFile(join(folder, 'report.json'), JSON.stringify(r, null, 2) + '\n');
}
console.log(JSON.stringify({ status: r.status, cases: r.cases.length, errors: r.errors })); if (r.errors.length) process.exitCode = 1;
