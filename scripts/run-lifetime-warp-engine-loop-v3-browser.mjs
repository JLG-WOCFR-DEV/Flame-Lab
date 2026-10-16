import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { chromium } from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';

const arg = (key, fallback) => { const i = process.argv.indexOf('--' + key); return i < 0 ? fallback : process.argv[i + 1]; };
const pilot = process.argv.includes('--pilot'), mode = arg('mode', 'motion'); assert(mode === 'cost', 'V3 retries cost only; qualified motion is preserved');
const base = 'artifacts/lifetime-warp-engine-loop-2026-10-14';
const out = resolve(arg('out', join(base, mode + (pilot ? '-pilot-r3' : '-matrix-r3'))));
await mkdir(dirname(out), { recursive: true }); await mkdir(out);
const referencePath = 'artifacts/lifetime-warp-alignment-2026-10-14/matrix-r1/report.json';
const refBytes = await readFile(referencePath), reference = JSON.parse(refBytes);
assert.equal(reference.status, 'received-review-pending'); assert.deepEqual(reference.errors, []);
const protocolPaths = ['scripts/run-lifetime-warp-engine-loop-v3-browser.mjs', 'scripts/fixtures/lifetime-warp-loop-v2-probes.mjs',
  'scripts/fixtures/scene-dye-transport-probes.mjs', 'scripts/fixtures/source-look-calibration-probes.mjs',
  'scripts/fixtures/jet-temperature-reconstruction-probes.mjs', 'scripts/fixtures/flame-field-gpu.html',
  'src/diagnostics/frameIntervalSession.ts', 'src/volume/frozenRendererFrames.ts'];
const protocol = await Promise.all(protocolPaths.map(async path => ({ path, sha256: sha256(await readFile(path)) })));
const execute = promisify(execFile);
const workload = async () => {
  const { stdout } = await execute('/Applications/Portly.app/Contents/Resources/portly-cli', ['status', '--json'], { maxBuffer: 8 * 1024 * 1024 });
  const s = JSON.parse(stdout);
  return { capturedAt: new Date().toISOString(), portlyOnlyNotAllProcesses: true,
    running: [...s.projects.flatMap(p => p.servers), ...s.temporaryServers].filter(x => x.state === 'running')
      .map(x => ({ id: x.id, directory: x.directory, temporary: x.temporary ?? false, cpuPercent: x.cpuPercent ?? null })) };
};
const r = { method: 'production-engine-loop-lifetime-warp-ordered-close-qa-host-v3', mode, pilot, startedAt: new Date().toISOString(),
  sourceBefore: await fingerprintRuntimeSource(process.cwd()), reference: { path: referencePath, sha256: sha256(refBytes) },
  protocol, cases: [], cleanup: [], errors: [], warnings: [], workloadBefore: await workload(), scope: {
    nativeUi: false, qaHostUsesProductionEngineLoop: true, runtimeModified: false, defaultPromotion: false,
    exclusiveMachineWorkload: false, perFrameVolumeReadback: false, pureGpuKernelCost: false,
    normalSpeedVisualApproval: false, videoReencoded: false, videoRetimed: false, windowsNvidia: false,
    physicalQualification: false, wholeGpuStateQualified: false, rawGpuPayloadsRetained: false } };
let browser;
async function visit(prior, id, aligned, action) {
  const folder = join(out, id); await mkdir(folder);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1,
    ...(mode === 'motion' ? { recordVideo: { dir: folder, size: { width: 1280, height: 900 } } } : {}) });
  const page = await context.newPage(); page.setDefaultTimeout(180000);
  page.on('pageerror', e => r.errors.push(e.stack || e.message));
  page.on('console', m => { if (m.type() === 'error') r.errors.push(m.text()); if (m.type() === 'warning') r.warnings.push(m.text()); });
  const c = { id, quality: prior.quality, recipe: prior.recipe, aligned }; r.cases.push(c);
  let videoPath;
  try {
    await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=' + prior.quality);
    await page.bringToFront(); await page.waitForFunction(() => window.flameCampaign, null, { timeout: 90000 });
    c.environment = await page.evaluate(() => window.flameCampaign.runtime.capabilities); assert.equal(c.environment.adapterIsFallback, false);
    await page.addStyleTag({ content: 'canvas{width:879px!important;height:779px!important}' });
    await page.evaluate(() => window.flameCampaign.engine.applyViewportSize(879, 779));
    c.prepared = await page.evaluate(async ({ document, camera, aligned, initialSeconds }) => {
      window.loopModule = await import('/scripts/fixtures/lifetime-warp-loop-v2-probes.mjs');
      window.loopStudy = await window.loopModule.prepareLoopStudy(window.flameCampaign, document, camera, { aligned, initialSeconds });
      const { alignment, material, ...metadata } = window.loopStudy;
      return { ...metadata, endpoint: window.loopModule.loopEndpoint(window.flameCampaign) };
    }, { document: prior.prepared.document, camera: prior.prepared.camera, aligned, initialSeconds: mode === 'cost' ? 3 : 0 });
    c.shape = await page.evaluate(() => { const canvas = window.flameCampaign.engine.canvas, rect = canvas.getBoundingClientRect();
      return { canvas: [canvas.width, canvas.height, canvas.clientWidth, canvas.clientHeight], rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } }; });
    if (mode === 'cost') assert.deepEqual(c.prepared.initialFields, prior.series[0].fieldHashesBefore);
    await action(page, c, folder);
  } finally {
    r.cleanup.push(await page.evaluate(async id => {
      const c = window.flameCampaign; window.loopStudy?.alignment.configure(false);
      const alignment = window.loopStudy?.alignment.status(), pendingBeforeDispose = !!c.engine.gpuTimingResolvePromise;
      c.engine.dispose(); const waitStart = performance.now(); await c.engine.waitForPendingGpuTiming(5000);
      if (c.engine.gpuTimingResolvePromise) throw new Error('Timestamp query drain exceeded 5 s');
      const timestampWaitMs = performance.now() - waitStart; c.runtime.device.destroy();
      return { id, alignment, timestampDrained: true, pendingBeforeDispose, timestampWaitMs, disposed: c.engine.disposed, deviceDestroyed: true };
    }, id).catch(e => ({ id, error: e.message })));
    await context.close();
    if (mode === 'motion') {
      videoPath = await page.video().path(); const target = join(folder, 'motion.webm'); await rename(videoPath, target);
      const bytes = await readFile(target); c.video = { file: 'motion.webm', bytes: bytes.length, sha256: sha256(bytes) };
    }
    await writeFile(join(folder, 'report.json'), JSON.stringify(c, null, 2) + '\n');
  }
}
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  for (const quality of pilot ? ['safe'] : ['safe', 'balanced']) for (const recipe of pilot ? ['animated-jet'] : ['torche', 'animated-jet']) {
    const prior = reference.cases.find(c => c.quality === quality && c.recipe === recipe); assert(prior);
    if (mode === 'motion') for (const aligned of [false, true]) {
      const id = quality + '-' + recipe + '-' + (aligned ? 'aligned' : 'original');
      await visit(prior, id, aligned, async (page, c, folder) => {
        await page.evaluate(() => {
          const marker = document.createElement('div'); marker.id = 'motion-phase-marker';
          marker.style.cssText = 'position:fixed;left:8px;top:8px;width:24px;height:24px;background:#222;z-index:100';
          const label = document.createElement('div'); label.id = 'motion-phase-label';
          label.style.cssText = 'position:fixed;left:40px;top:8px;padding:4px;background:#111;color:white;z-index:100;font:14px monospace';
          document.body.append(marker, label);
        });
        c.source = await page.evaluate(label => window.loopModule.collectEngineLoop(window.flameCampaign, window.loopStudy,
          { target: 6, emissionEnabled: true, label }), id + ' source');
        await page.evaluate(() => { document.querySelector('#motion-phase-marker').style.backgroundColor = '#222';
          document.querySelector('#motion-phase-label').textContent = 'held comparison'; });
        c.held = await page.evaluate(aligned => window.loopModule.captureLoopRollback(window.flameCampaign, window.loopStudy, aligned), aligned);
        for (const record of c.held.records) for (const [side, shot] of record.shots.entries()) {
          const bytes = Buffer.from(shot.png, 'base64'), p = utilsBundle.PNG.sync.read(bytes), file = record.mode + '-' + side + '.png';
          await writeFile(join(folder, file), bytes); shot.png = { file, bytes: bytes.length, sha256: sha256(bytes),
            pixelSha256: sha256(p.data), width: p.width, height: p.height };
        }
        c.cut = await page.evaluate(() => window.loopModule.collectEngineLoop(window.flameCampaign, window.loopStudy,
          { target: window.flameCampaign.engine.simulationTime + 10, emissionEnabled: false, label: 'cut' }));
        c.cycles = [{ mode: aligned ? 'aligned' : 'original', observation: {
          wallSeconds: (c.cut.endedPerformanceMs - c.source.startedPerformanceMs) / 1000,
          health: { simulatedSeconds: c.cut.after.simulatedSeconds } } }];
        await page.evaluate(() => { document.querySelector('#motion-phase-marker').style.backgroundColor = '#ffff00';
          document.querySelector('#motion-phase-label').textContent = 'end'; });
        await page.waitForTimeout(500); console.log('[warp-motion]', id, c.source.after.simulatedSeconds, c.cut.after.simulatedSeconds);
      });
    } else for (let round = 0; round < 2; round++) for (const variant of ['original-open', 'aligned', 'original-close']) {
      const aligned = variant === 'aligned', id = quality + '-' + recipe + '-' + round + '-' + variant;
      await visit(prior, id, aligned, async (page, c) => {
        c.round = round; c.variant = variant;
        c.window = await page.evaluate(label => window.loopModule.collectEngineLoop(window.flameCampaign, window.loopStudy,
          { seconds: 10, emissionEnabled: true, recordCost: true, label }), id);
        console.log('[warp-cost]', id, c.window.intervals?.recordedCount, c.window.after.simulatedSeconds);
      });
    }
  }
} catch (e) { r.errors.push(e.stack || e.message); }
finally {
  await browser?.close(); r.workloadAfter = await workload(); r.sourceAfter = await fingerprintRuntimeSource(process.cwd());
  if (r.sourceBefore.value !== r.sourceAfter.value) r.errors.push('Runtime source changed');
  for (const p of protocol) if (sha256(await readFile(p.path)) !== p.sha256) r.errors.push('Protocol changed: ' + p.path);
  r.completedAt = new Date().toISOString(); r.status = r.errors.length ? 'fail' : 'received-review-pending';
  await writeFile(join(out, 'report.json'), JSON.stringify(r, null, 2) + '\n');
}
console.log(JSON.stringify({ status: r.status, cases: r.cases.length, errors: r.errors })); if (r.errors.length) process.exitCode = 1;
