import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { chromium } from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';

const out = resolve('artifacts/lifetime-warp-alignment-2026-10-14/pilot-r1');
await mkdir(dirname(out), { recursive: true });
await mkdir(out);
const referencePath = 'artifacts/lifetime-optical-emission-grid-2026-10-14/pilot-r2/report.json';
const referenceBytes = await readFile(referencePath), reference = JSON.parse(referenceBytes), prior = reference.cases[0];
assert.equal(reference.status, 'received-review-pending'); assert.equal(prior.quality, 'safe');
const protocolPaths = ['scripts/run-lifetime-warp-alignment-browser.mjs', 'scripts/fixtures/lifetime-warp-alignment-probes.mjs',
  'scripts/fixtures/scene-dye-transport-probes.mjs', 'scripts/fixtures/source-look-calibration-probes.mjs',
  'scripts/fixtures/jet-temperature-reconstruction-probes.mjs', 'scripts/fixtures/flame-field-gpu.html'];
const protocol = await Promise.all(protocolPaths.map(async path => ({ path, sha256: sha256(await readFile(path)) })));
const r = { method: 'safe-lifetime-optical-dye-warp-alignment-held-fields-pilot-v1', startedAt: new Date().toISOString(),
  sourceBefore: await fingerprintRuntimeSource(process.cwd()), protocol, reference: { path: referencePath, sha256: sha256(referenceBytes) },
  quality: 'safe', recipe: 'animated-jet', errors: [], warnings: [],
  scope: { runtimeModified: false, defaultPromotion: false, nativeUi: false, performanceQualified: false,
    physicalQualification: false, normalSpeedVisualApproval: false, rawGpuPayloadsRetained: false,
    wholeGpuStateQualified: false, selectedLifeTexelsRetained: true, windowsNvidia: false } };
let browser, context, page;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  page = await context.newPage(); page.setDefaultTimeout(180000);
  page.on('pageerror', e => r.errors.push(e.stack || e.message));
  page.on('console', m => { if (m.type() === 'error') r.errors.push(m.text()); if (m.type() === 'warning') r.warnings.push(m.text()); });
  await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=safe');
  await page.waitForFunction(() => window.flameCampaign, null, { timeout: 90000 });
  r.environment = await page.evaluate(() => window.flameCampaign.runtime.capabilities); assert.equal(r.environment.adapterIsFallback, false);
  await page.addStyleTag({ content: 'canvas{width:879px!important;height:779px!important}' });
  await page.evaluate(() => window.flameCampaign.engine.applyViewportSize(879, 779));
  r.prepared = await page.evaluate(async ({ document, camera }) => {
    const module = await import('/scripts/fixtures/scene-dye-transport-probes.mjs');
    return module.prepareSceneDye(window.flameCampaign, document, camera, { scheme: 'maccormack', f1: true });
  }, { document: prior.prepared.document, camera: prior.prepared.camera });
  r.result = await page.evaluate(async () => {
    const module = await import('/scripts/fixtures/lifetime-warp-alignment-probes.mjs');
    return module.captureLifetimeWarpAlignment(window.flameCampaign, 3);
  });
  assert.deepEqual(r.result.fieldHashesBefore, prior.series[0].fieldHashesBefore);
  for (const record of r.result.records) {
    for (const [side, shot] of record.shots.entries()) {
      const bytes = Buffer.from(shot.png, 'base64'), png = utilsBundle.PNG.sync.read(bytes);
      const file = 'safe-jet-3-steps-' + record.rayBudget + '-' + record.mode + '-' + side + '.png';
      await writeFile(join(out, file), bytes);
      shot.png = { file, bytes: bytes.length, sha256: sha256(bytes), pixelSha256: sha256(png.data), width: png.width, height: png.height };
    }
    assert.equal(record.shots[0].png.pixelSha256, record.shots[1].png.pixelSha256);
    if (record.mode !== 'aligned') assert.equal(record.shots[0].png.pixelSha256,
      prior.series[0].records.find(x => x.mode === 'original' && x.rayBudget === record.rayBudget).shots[0].png.pixelSha256);
  }
} catch (e) { r.errors.push(e.stack || e.message); }
finally {
  if (page) r.cleanup = await page.evaluate(() => { const c = window.flameCampaign;
    c.engine.dispose(); c.runtime.device.destroy(); return { disposed: c.engine.disposed, deviceDestroyed: true }; }).catch(e => ({ error: e.message }));
  await context?.close(); await browser?.close();
  r.sourceAfter = await fingerprintRuntimeSource(process.cwd());
  if (r.sourceBefore.value !== r.sourceAfter.value) r.errors.push('Runtime source changed');
  for (const entry of protocol) if (sha256(await readFile(entry.path)) !== entry.sha256) r.errors.push('Protocol changed: ' + entry.path);
  r.completedAt = new Date().toISOString(); r.status = r.errors.length ? 'fail' : 'received-review-pending';
  await writeFile(join(out, 'report.json'), JSON.stringify(r, null, 2) + '\n');
}
console.log(JSON.stringify({ status: r.status, errors: r.errors })); if (r.errors.length) process.exitCode = 1;
