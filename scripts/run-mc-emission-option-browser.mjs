import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';

const base = 'artifacts/scene-dye-transport-2026-10-13';
const outputArg = process.argv.indexOf('--out');
const out = resolve(outputArg < 0 ? join(base, 'mc-emission-option-r1') : process.argv[outputArg + 1]);
await mkdir(out);
const referencePath = join(base, 'campaign-r1/report.json');
const referenceBytes = await readFile(referencePath), reference = JSON.parse(referenceBytes);
const protocolPaths = ['scripts/run-mc-emission-option-browser.mjs',
  'scripts/fixtures/mc-emission-option-probes.mjs', 'scripts/fixtures/scene-dye-transport-probes.mjs',
  'scripts/fixtures/source-look-calibration-probes.mjs',
  'scripts/fixtures/jet-temperature-reconstruction-probes.mjs', 'scripts/fixtures/flame-field-gpu.html'];
const protocol = await Promise.all(protocolPaths.map(async path => ({ path, sha256: sha256(await readFile(path)) })));
const report = { method: 'existing-mc-dye-classic-emission-option-and-life-fallback-v1',
  startedAt: new Date().toISOString(), sourceBefore: await fingerprintRuntimeSource(process.cwd()),
  reference: { path: referencePath, sha256: sha256(referenceBytes) }, protocol,
  cases: [], cleanup: [], errors: [], warnings: [],
  scope: { nativeUi: false, rawGpuPayloadsRetained: false, runtimeModified: false,
    normalSpeedVisualApproval: false, performanceQualified: false, physicalQualification: false,
    defaultPromotion: false, windowsNvidia: false } };
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  for (const quality of ['safe', 'balanced']) {
    const prior = reference.cases.find(c => c.quality === quality && c.recipe === 'animated-jet'
      && c.scheme === 'maccormack' && c.f1 && !c.repeat);
    assert(prior);
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await context.newPage(); page.setDefaultTimeout(180000);
    page.on('pageerror', e => report.errors.push(e.stack || e.message));
    page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text());
      if (m.type() === 'warning') report.warnings.push(m.text()); });
    const record = { quality, recipe: 'animated-jet', series: [] }; report.cases.push(record);
    try {
      await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=' + quality);
      await page.waitForFunction(() => window.flameCampaign, null, { timeout: 90000 });
      await page.addStyleTag({ content: 'canvas{width:879px!important;height:779px!important}' });
      await page.evaluate(() => window.flameCampaign.engine.applyViewportSize(879, 779));
      record.environment = await page.evaluate(() => window.flameCampaign.runtime.capabilities);
      assert.equal(record.environment.adapterIsFallback, false);
      record.prepared = await page.evaluate(async ({ document, camera }) => {
        const c = window.flameCampaign;
        const study = await import('/scripts/fixtures/scene-dye-transport-probes.mjs');
        window.mcEmissionStudy = await import('/scripts/fixtures/mc-emission-option-probes.mjs');
        return study.prepareSceneDye(c, document, camera, { scheme: 'maccormack', f1: true });
      }, { document: prior.prepared.document, camera: prior.prepared.camera });
      for (const target of [3, 6]) {
        const result = await page.evaluate(target =>
          window.mcEmissionStudy.captureMcEmissionOption(window.flameCampaign, target), target);
        assert.deepEqual(result.fieldHashesBefore, result.fieldHashesAfter);
        const expected = prior.series.find(s => s.target === target);
        assert.deepEqual(result.fieldHashesBefore, expected.fieldHashesBefore);
        for (const entry of result.records) {
          for (const [side, shot] of entry.shots.entries()) {
            const bytes = Buffer.from(shot.png, 'base64'), png = utilsBundle.PNG.sync.read(bytes);
            const file = quality + '-' + target + '-steps-' + entry.rayBudget + '-' + entry.mode + '-' + side + '.png';
            await writeFile(join(out, file), bytes);
            shot.png = { file, bytes: bytes.length, sha256: sha256(bytes),
              pixelSha256: sha256(png.data), width: png.width, height: png.height };
          }
          assert.equal(entry.shots[0].png.pixelSha256, entry.shots[1].png.pixelSha256);
        }
        assert.equal(result.records[0].shots[0].png.pixelSha256,
          expected.records[0].shots[0].png.pixelSha256);
        assert.equal(result.records[3].shots[0].png.pixelSha256,
          expected.records[1].shots[0].png.pixelSha256);
        record.series.push(result);
        console.log('[mc-emission-option]', quality, target);
      }
    } finally {
      report.cleanup.push(await page.evaluate(() => {
        const c = window.flameCampaign, cache = c.engine.emissionReconstructionCache;
        let textureDisposals = 0, passDisposals = 0;
        cache?.texture.addEventListener('dispose', () => textureDisposals++);
        cache?.pass.addEventListener('dispose', () => passDisposals++);
        c.engine.dispose(); c.engine.dispose(); c.runtime.device.destroy();
        return { disposed: c.engine.disposed, deviceDestroyed: true,
          status: c.engine.getEmissionReconstructionStatus(), textureDisposals, passDisposals };
      }).catch(e => ({ error: e.message })));
      await context.close();
    }
  }
} catch (e) { report.errors.push(e.stack || e.message); }
finally {
  await browser?.close(); report.sourceAfter = await fingerprintRuntimeSource(process.cwd());
  if (report.sourceBefore.value !== report.sourceAfter.value) report.errors.push('Runtime source changed');
  for (const entry of protocol) assert.equal(sha256(await readFile(entry.path)), entry.sha256);
  report.completedAt = new Date().toISOString();
  report.status = report.errors.length ? 'fail' : 'received-review-pending';
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({ status: report.status, cases: report.cases.length, errors: report.errors }));
if (report.errors.length) process.exitCode = 1;
