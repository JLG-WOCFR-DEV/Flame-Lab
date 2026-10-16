import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
import { chromium } from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';
const out = resolve('artifacts/adaptive-ray-refinement-2026-10-14/pilot-r1');
await mkdir(dirname(out), { recursive: true }); await mkdir(out);
const referencePath = 'artifacts/lifetime-warp-alignment-2026-10-14/matrix-r1/report.json';
const refBytes = await readFile(referencePath), reference = JSON.parse(refBytes), prior = reference.cases.find(c => c.quality === 'safe' && c.recipe === 'animated-jet');
const protocol = await Promise.all(['scripts/run-adaptive-ray-browser.mjs', 'scripts/create-adaptive-ray-prototype.mjs',
  'scripts/fixtures/AdaptiveRayLightingModel.ts', 'scripts/fixtures/adaptive-ray-probes.mjs', 'scripts/fixtures/scene-dye-transport-probes.mjs',
  'scripts/fixtures/source-look-calibration-probes.mjs', 'scripts/fixtures/jet-temperature-reconstruction-probes.mjs', 'scripts/fixtures/flame-reconstruction-probes.mjs', 'scripts/fixtures/flame-field-gpu.html']
  .map(async path => ({ path, sha256: sha256(await readFile(path)) })));
const r = { method: 'held-active-interval-refinement-pilot-v1', sourceBefore: await fingerprintRuntimeSource(process.cwd()),
  startedAt: new Date().toISOString(), protocol, reference: { path: referencePath, sha256: sha256(refBytes) }, errors: [], warnings: [], cleanup: [],
  scope: { productionModified: false, nativeUi: false, performanceQualified: false, physicalQualification: false,
    normalSpeedVisualApproval: false, rawVolumePayloadsRetained: false, windowsNvidia: false, defaultPromotion: false } };
const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
async function visit(small, action) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 }), page = await context.newPage();
  page.setDefaultTimeout(180000); page.on('pageerror', e => r.errors.push(e.stack || e.message));
  page.on('console', m => { if (m.type() === 'error') r.errors.push(m.text()); if (m.type() === 'warning') r.warnings.push(m.text()); });
  try {
    await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=safe' + (small ? '&small=1' : ''));
    await page.waitForFunction(() => window.flameCampaign);
    const environment = await page.evaluate(() => window.flameCampaign.runtime.capabilities); assert.equal(environment.adapterIsFallback, false);
    await page.evaluate(async () => { window.pairModule = await import('/scripts/fixtures/adaptive-ray-probes.mjs'); });
    await action(page, environment);
  } finally {
    r.cleanup.push(await page.evaluate(async () => { const c = window.flameCampaign;
      c.engine.dispose(); await c.engine.waitForPendingGpuTiming(5000); if (c.engine.gpuTimingResolvePromise) throw new Error('Pending timestamp drain');
      c.runtime.device.destroy(); return { disposed: c.engine.disposed, timestampDrained: true, deviceDestroyed: true }; }).catch(e => ({ error: e.message })));
    await context.close();
  }
}
try {
  await visit(true, async (page, environment) => { r.numeric = await page.evaluate(() => window.pairModule.adaptiveRayNumeric(window.flameCampaign)); r.numeric.environment = environment; });
  await visit(false, async (page, environment) => {
    await page.addStyleTag({ content: 'canvas{width:879px!important;height:779px!important}' });
    await page.evaluate(() => window.flameCampaign.engine.applyViewportSize(879, 779));
    r.prepared = await page.evaluate(async ({ document, camera }) => {
      const module = await import('/scripts/fixtures/scene-dye-transport-probes.mjs');
      return module.prepareSceneDye(window.flameCampaign, document, camera, { scheme: 'maccormack', f1: true });
    }, { document: prior.prepared.document, camera: prior.prepared.camera });
    r.environment = environment; r.result = await page.evaluate(() => window.pairModule.captureAdaptiveRay(window.flameCampaign, 3));
    assert.deepEqual(r.result.fieldHashesBefore, prior.series[0].fieldHashesBefore);
    for (const record of r.result.records) for (const [side, shot] of record.shots.entries()) {
      const bytes = Buffer.from(shot.png, 'base64'), p = utilsBundle.PNG.sync.read(bytes), file = record.mode + '-' + side + '.png';
      await writeFile(join(out, file), bytes); shot.png = { file, bytes: bytes.length, sha256: sha256(bytes), pixelSha256: sha256(p.data), width: p.width, height: p.height };
    }
    r.cost = await page.evaluate(() => window.pairModule.costAdaptiveRay(window.flameCampaign));
  });
} catch (e) { r.errors.push(e.stack || e.message); }
finally {
  await browser.close(); r.sourceAfter = await fingerprintRuntimeSource(process.cwd());
  if (r.sourceBefore.value !== r.sourceAfter.value) r.errors.push('Runtime source changed');
  for (const p of protocol) if (sha256(await readFile(p.path)) !== p.sha256) r.errors.push('Protocol changed: ' + p.path);
  r.completedAt = new Date().toISOString(); r.status = r.errors.length ? 'fail' : 'received-review-pending';
  await writeFile(join(out, 'report.json'), JSON.stringify(r, null, 2) + '\n');
}
console.log(JSON.stringify({ status: r.status, numeric: r.numeric?.records.length, images: r.result?.records.length * 2, errors: r.errors }));
if (r.errors.length) process.exitCode = 1;
