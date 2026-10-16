import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';
const arg = (key, fallback) => { const i = process.argv.indexOf('--' + key); return i < 0 ? fallback : process.argv[i + 1]; };
const out = resolve(arg('out', 'artifacts/look-domain-state-2026-10-13/gpu-red-r1'));
await mkdir(out); const source = await fingerprintRuntimeSource(process.cwd());
const expectedSource = arg('expected-source', source.value); assert.equal(source.value, expectedSource);
const files = ['scripts/run-look-domain-state-browser.mjs', 'scripts/fixtures/look-domain-state-probes.mjs', 'scripts/fixtures/flame-field-gpu.html', 'scripts/fixtures/flame-shape-campaign.mjs'];
const protocol = await Promise.all(files.map(async path => ({ path, sha256: sha256(await readFile(path)) })));
const report = { method: 'look-capture-held-domain-state-gpu-v1', startedAt: new Date().toISOString(),
  sourceSha256: source.value, protocol, cases: [], errors: [], warnings: [], cleanup: [],
  nativeBuildAttested: false, performanceBaseline: false, windowsNvidia: false, fullEngineStateParity: false };
async function receive(o, prefix) {
  if (!o || typeof o !== 'object') return;
  if (typeof o.gzip === 'string') {
    const compressed = Buffer.from(o.gzip, 'base64'), raw = gunzipSync(compressed);
    assert.equal(raw.length, o.bytes); assert.equal(sha256(raw), o.sha256);
    const file = prefix + '.gz'; await writeFile(join(out, file), compressed);
    o.gzip = { file, bytes: compressed.length, sha256: sha256(compressed) };
  }
  for (const [k, v] of Object.entries(o)) if (v && typeof v === 'object' && k !== 'gzip') await receive(v, prefix + '-' + k);
}
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  report.browser = browser.version();
  for (const quality of arg('quality', 'safe').split(',')) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await context.newPage(); page.setDefaultTimeout(120000);
    page.on('pageerror', e => report.errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()); if (m.type() === 'warning') report.warnings.push(m.text()); });
    try {
      await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=' + quality);
      await page.waitForFunction(() => window.flameCampaign); await page.bringToFront();
      const environment = await page.evaluate(() => window.flameCampaign.runtime.capabilities);
      assert.equal(environment.adapterIsFallback, false); report.environment ??= environment;
      const row = await page.evaluate(async stages => {
        const probe = await import('/scripts/fixtures/look-domain-state-probes.mjs');
        return probe.runLookDomainStateProbe(window.flameCampaign, stages);
      }, arg('stages', 'aa').split(','));
      await receive(row, quality); report.cases.push(row);
      await writeFile(join(out, quality + '-report.json'), JSON.stringify(row, null, 2) + '\n');
      assert.deepEqual(row.errors, []);
      for (const phase of row.phases) {
        const changedGpu = Object.keys(row.before.gpu).filter(k => row.before.gpu[k].sha256 !== phase.after.gpu[k].sha256);
        const changedFloor = Object.keys(row.before.floor).filter(k => row.before.floor[k].sha256 !== phase.after.floor[k].sha256);
        const parity = { stage: phase.stage, changedGpu, changedFloor, clockPreserved: row.before.time === phase.after.time,
          metricKeyPreserved: row.before.domainMetricKey === phase.after.domainMetricKey, immediate: phase.immediate };
        console.log(JSON.stringify({ quality, ...parity })); report.cases.at(-1).parity ??= []; report.cases.at(-1).parity.push(parity);
        if (['aa', 'ab'].includes(phase.stage)) {
          const image = async receipt => utilsBundle.PNG.sync.read(gunzipSync(await readFile(join(out, receipt.gzip.file))));
          const a = await image(phase.capture.a), b = await image(phase.capture.b);
          if (phase.stage === 'aa') { assert.deepEqual(a.data, b.data); parity.aaPixelsExact = true; }
          else { assert.notDeepEqual(a.data, b.data); parity.abPixelsDifferent = true; }
        }
        assert.deepEqual(changedGpu, [], 'Capture must retain the admitted GPU state');
        assert.deepEqual(changedFloor, [], 'Capture must retain the floor film');
        assert.equal(phase.after.collisionStatus, 'ready'); assert.equal(phase.after.collisionActive, 1);
        assert.equal(phase.after.collisionRevision, row.before.collisionRevision);
        assert.equal(parity.clockPreserved, true); assert.equal(phase.after.capturesReleased, true);
        assert.equal(phase.after.pressureDirty, row.before.pressureDirty); assert.equal(phase.after.curlDirty, row.before.curlDirty);
      }
      assert.equal(row.before.collisionStatus, 'ready'); assert.equal(row.before.collisionActive, 1);
      assert.equal(row.deviceShared, true);
      assert.equal(row.metricChange.immediate.collisionStatus, 'dirty'); assert.equal(row.metricChange.immediate.collisionActive, 0);
      assert.equal(row.metricChange.after.collisionStatus, 'ready'); assert.equal(row.metricChange.after.collisionActive, 1);
      assert.notEqual(row.metricChange.after.collisionCacheKey, row.before.collisionCacheKey);
      assert.equal(row.metricChange.worldWidth, row.metricChange.requestedWidth);
      assert.equal(row.logicalRestore.after.collisionStatus, 'ready'); assert.equal(row.logicalRestore.after.collisionActive, 1);
      for (const key of ['water', 'fuel', 'heat', 'rgba']) assert.equal(row.logicalRestore.after.floor[key].sha256, row.before.floor[key].sha256);
      assert.equal(row.readbacks.created, row.readbacks.destroyed); assert.equal(row.readbacks.live, 0); assert.equal(row.readbacks.maxLive, 1);
      await writeFile(join(out, quality + '-report.json'), JSON.stringify(row, null, 2) + '\n');
    } finally {
      report.cleanup.push(await page.evaluate(async () => {
        const c = window.flameCampaign; if (!c) return { noEngine: true };
        await c.engine.renderer.setAnimationLoop(null); c.engine.dispose(); c.runtime.device.destroy();
        return { disposed: c.engine.disposed, deviceDestroyed: true, captureReleased: !c.engine.lookComparisonEngineLock };
      }).catch(e => ({ failure: e.message })));
      await context.close();
    }
  }
} catch (error) { report.errors.push(error.stack || error.message); }
finally {
  await browser?.close();
  report.sourceAfter = (await fingerprintRuntimeSource(process.cwd())).value;
  assert.equal(report.sourceAfter, expectedSource);
  for (const file of protocol) assert.equal(sha256(await readFile(file.path)), file.sha256);
  report.completedAt = new Date().toISOString(); report.status = report.errors.length ? 'fail' : 'pass';
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({ status: report.status, cases: report.cases.length, errors: report.errors }));
if (report.errors.length) process.exitCode = 1;
