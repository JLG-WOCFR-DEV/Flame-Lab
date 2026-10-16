import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';

const mode = process.argv[2], folder = process.argv[3];
assert(['pilot', 'matrix'].includes(mode)); assert(folder && folder.startsWith('artifacts/temporal-mean-grain-2026-10-14/'));
await mkdir(folder);
const referencePath = 'artifacts/scene-dye-transport-2026-10-13/campaign-r1/report.json';
const referenceBytes = await readFile(referencePath), reference = JSON.parse(referenceBytes);
const files = ['scripts/run-temporal-grain-held.mjs', 'scripts/fixtures/temporal-grain-held-probes.mjs', 'scripts/fixtures/TemporalMeanNode.mjs',
  'scripts/fixtures/scene-dye-transport-probes.mjs', 'scripts/fixtures/source-look-calibration-probes.mjs', 'scripts/fixtures/jet-temperature-reconstruction-probes.mjs',
  'scripts/fixtures/flame-field-gpu.html', 'src/volume/frozenRendererFrames.ts', 'node_modules/three/examples/jsm/tsl/display/AfterimageNode.js',
  'node_modules/three/src/nodes/utils/RTTNode.js', 'node_modules/three/examples/jsm/tsl/display/BloomNode.js'];
const protocol = await Promise.all(files.map(async path => ({ path, sha256: sha256(await readFile(path)) })));
const r = { method: 'held-flame-temporal-grain-equal-budget-gpu-campaign-v1', mode, startedAt: new Date().toISOString(),
  sourceBefore: await fingerprintRuntimeSource(process.cwd()), protocol, reference: { path: referencePath, sha256: sha256(referenceBytes) },
  cases: [], cleanup: [], errors: [], warnings: [], scope: { runtimeModified: false, nativeUi: false, defaultPromoted: false,
    normalMotionQualified: false, costMeasured: false, physicalQualification: false, windowsNvidia: false } };
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  const cohorts = mode === 'pilot' ? [['safe', 'animated-jet']] : [['safe', 'torche'], ['safe', 'animated-jet'], ['balanced', 'torche'], ['balanced', 'animated-jet']];
  for (const [quality, recipe] of cohorts) {
    const prior = reference.cases.find(c => c.quality === quality && c.recipe === recipe && c.scheme === 'maccormack' && c.f1); assert(prior);
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await context.newPage(); page.setDefaultTimeout(180000);
    page.on('pageerror', e => r.errors.push(e.stack || e.message));
    page.on('console', m => { if (m.type() === 'error') r.errors.push(m.text()); if (m.type() === 'warning') r.warnings.push(m.text()); });
    const c = { quality, recipe, scheme: 'maccormack', f1: true }; r.cases.push(c);
    try {
      await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=' + quality);
      await page.waitForFunction(() => window.flameCampaign, null, { timeout: 90000 });
      c.environment = await page.evaluate(() => window.flameCampaign.runtime.capabilities); assert.equal(c.environment.adapterIsFallback, false);
      await page.addStyleTag({ content: 'canvas{width:879px!important;height:779px!important}' });
      await page.evaluate(() => window.flameCampaign.engine.applyViewportSize(879, 779));
      c.prepared = await page.evaluate(async ({ document, camera }) => {
        const m = await import('/scripts/fixtures/scene-dye-transport-probes.mjs');
        return m.prepareSceneDye(window.flameCampaign, document, camera, { scheme: 'maccormack', f1: true });
      }, { document: prior.prepared.document, camera: prior.prepared.camera });
      c.result = await page.evaluate(async () => {
        const m = await import('/scripts/fixtures/temporal-grain-held-probes.mjs');
        return m.captureTemporalGrainHeld(window.flameCampaign, 3);
      });
      assert.deepEqual(c.result.fieldHashesBefore, prior.series.find(x => x.target === 3).fieldHashesBefore);
      for (const record of c.result.records) for (const [repeat, shot] of record.shots.entries()) {
        const bytes = Buffer.from(shot.png, 'base64'), png = utilsBundle.PNG.sync.read(bytes);
        const file = quality + '-' + recipe + '-' + record.mode + '-' + repeat + '.png'; await writeFile(join(folder, file), bytes);
        shot.png = { file, bytes: bytes.length, sha256: sha256(bytes), pixelSha256: sha256(png.data), width: png.width, height: png.height };
      }
      console.log('[temporal-grain]', quality, recipe, 'received');
    } finally {
      r.cleanup.push(await page.evaluate(async () => {
        const c = window.flameCampaign; c.engine.dispose(); await c.engine.waitForPendingGpuTiming(5000);
        if (c.engine.gpuTimingResolvePromise) throw Error('Timing drain incomplete');
        c.runtime.device.destroy(); return { engineDisposed: c.engine.disposed, timestampDrained: true, deviceDestroyed: true };
      }).catch(e => ({ error: e.message })));
      await context.close();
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
