import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';

const pilot = process.argv.includes('--pilot');
const numericOnly = process.argv.includes('--numeric-only');
const kindArg = process.argv.indexOf('--numeric-kind');
const numericKinds = kindArg < 0 ? undefined : [process.argv[kindArg + 1]];
const base = 'artifacts/lifetime-optical-emission-grid-2026-10-14';
const outputArg = process.argv.indexOf('--out');
const out = resolve(outputArg < 0 ? join(base, pilot ? 'pilot-r1' : 'campaign-r1') : process.argv[outputArg + 1]);
await mkdir(out);
const referencePath = 'artifacts/scene-dye-transport-2026-10-13/mc-emission-option-r2/report.json';
const referenceBytes = await readFile(referencePath), reference = JSON.parse(referenceBytes);
const protocolPaths = ['scripts/run-lifetime-emission-grid-browser.mjs',
  'scripts/fixtures/lifetime-emission-grid-probes.mjs', 'scripts/fixtures/scene-dye-transport-probes.mjs',
  'scripts/fixtures/source-look-calibration-probes.mjs',
  'scripts/fixtures/jet-temperature-reconstruction-probes.mjs', 'scripts/fixtures/flame-field-gpu.html',
  ...(numericOnly ? ['scripts/fixtures/lifetime-emission-debug-gpu.html'] : [])];
const protocol = await Promise.all(protocolPaths.map(async path => ({ path, sha256: sha256(await readFile(path)) })));
const r = { method: 'temporary-lifetime-gas-emission-grid-held-fields-v1', pilot, numericOnly,
  startedAt: new Date().toISOString(), sourceBefore: await fingerprintRuntimeSource(process.cwd()),
  reference: { path: referencePath, sha256: sha256(referenceBytes) }, protocol,
  numeric: null, cases: [], cleanup: [], errors: [], warnings: [],
  scope: { runtimeModified: false, nativeUi: false, rawGpuPayloadsRetained: false,
    independentCpuLawOracle: false, performanceQualified: false, normalSpeedVisualApproval: false,
    defaultPromotion: false, physicalQualification: false, windowsNvidia: false } };
let browser;
async function visit(quality, small, action) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage(); page.setDefaultTimeout(180000);
  page.on('pageerror', e => r.errors.push(e.stack || e.message));
  page.on('console', m => { if (m.type() === 'error') r.errors.push(m.text());
    if (m.type() === 'warning') r.warnings.push(m.text()); });
  try {
    await page.goto('http://127.0.0.1:5199/scripts/fixtures/' + (numericOnly ? 'lifetime-emission-debug-gpu.html' : 'flame-field-gpu.html') + '?quality=' + quality + (small ? '&small=1' : ''));
    await page.waitForFunction(() => window.flameCampaign, null, { timeout: 90000 });
    const environment = await page.evaluate(() => window.flameCampaign.runtime.capabilities);
    assert.equal(environment.adapterIsFallback, false);
    await page.evaluate(async () => window.lifetimeGridStudy = await import('/scripts/fixtures/lifetime-emission-grid-probes.mjs'));
    if (numericOnly) await page.evaluate(() => window.lifetimeGridStudy.enableLifetimeGridNodeTrace());
    await action(page, environment);
  } finally {
    r.cleanup.push(await page.evaluate(() => {
      const c = window.flameCampaign; c.engine.dispose(); c.runtime.device.destroy();
      return { disposed: c.engine.disposed, deviceDestroyed: true };
    }).catch(e => ({ error: e.message })));
    await context.close();
  }
}
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  await visit('safe', true, async (page, environment) => {
    r.numeric = await page.evaluate(kinds => window.lifetimeGridStudy.lifetimeEmissionNumericFixtures(window.flameCampaign, kinds), numericKinds);
    r.numeric.environment = environment;
    console.log('[lifetime-grid] numeric', r.numeric.tests.length);
  });
  for (const quality of numericOnly ? [] : pilot ? ['safe'] : ['safe', 'balanced']) {
    const prior = reference.cases.find(c => c.quality === quality); assert(prior);
    await visit(quality, false, async (page, environment) => {
      await page.addStyleTag({ content: 'canvas{width:879px!important;height:779px!important}' });
      await page.evaluate(() => window.flameCampaign.engine.applyViewportSize(879, 779));
      const c = { quality, recipe: 'animated-jet', environment, series: [] }; r.cases.push(c);
      c.prepared = await page.evaluate(async ({ document, camera }) => {
        const module = await import('/scripts/fixtures/scene-dye-transport-probes.mjs');
        return module.prepareSceneDye(window.flameCampaign, document, camera, { scheme: 'maccormack', f1: true });
      }, { document: prior.prepared.document, camera: prior.prepared.camera });
      for (const target of pilot ? [3] : [3, 6]) {
        const result = await page.evaluate(target =>
          window.lifetimeGridStudy.captureLifetimeEmissionGrid(window.flameCampaign, target), target);
        const baseline = prior.series.find(s => s.target === target);
        assert.deepEqual(result.fieldHashesBefore, baseline.fieldHashesBefore);
        for (const entry of result.records) {
          for (const [side, shot] of entry.shots.entries()) {
            const bytes = Buffer.from(shot.png, 'base64'), png = utilsBundle.PNG.sync.read(bytes);
            const file = quality + '-' + target + '-steps-' + entry.rayBudget + '-' + entry.mode + '-' + side + '.png';
            await writeFile(join(out, file), bytes);
            shot.png = { file, bytes: bytes.length, sha256: sha256(bytes),
              pixelSha256: sha256(png.data), width: png.width, height: png.height };
          }
          assert.equal(entry.shots[0].png.pixelSha256, entry.shots[1].png.pixelSha256);
          if (entry.mode === 'original' || entry.mode === 'return') {
            const expected = baseline.records.find(v => v.rayBudget === entry.rayBudget && v.mode === 'life-off');
            assert.equal(entry.shots[0].png.pixelSha256, expected.shots[0].png.pixelSha256);
          }
        }
        c.series.push(result); console.log('[lifetime-grid]', quality, target);
      }
    });
  }
} catch (e) { r.errors.push(e.stack || e.message); }
finally {
  await browser?.close(); r.sourceAfter = await fingerprintRuntimeSource(process.cwd());
  if (r.sourceBefore.value !== r.sourceAfter.value) r.errors.push('Runtime source changed');
  for (const entry of protocol) assert.equal(sha256(await readFile(entry.path)), entry.sha256);
  r.completedAt = new Date().toISOString(); r.status = r.errors.length ? 'fail' : 'received-review-pending';
  await writeFile(join(out, 'report.json'), JSON.stringify(r, null, 2) + '\n');
}
console.log(JSON.stringify({ status: r.status, cases: r.cases.length, errors: r.errors }));
if (r.errors.length) process.exitCode = 1;
