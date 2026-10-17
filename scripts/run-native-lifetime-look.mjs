import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron } from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
import { verifyCurrentDesktopBuild, verifyRendererForCampaign, finishCampaignBuildVerification } from './build-provenance/preflight.mjs';
import { prepareNativeSourceSession } from './lib/native-source-session.mjs';

const arg = (key, fallback) => { const i = process.argv.indexOf('--' + key); return i < 0 ? fallback : process.argv[i + 1]; };
const root = process.cwd(), build = await verifyCurrentDesktopBuild(root);
const out = resolve(arg('out', 'artifacts/native-lifetime-look-2026-10-13/campaign-r1'));
await mkdir(resolve(out, '..'), { recursive: true }); await mkdir(out);
const files = ['scripts/run-native-lifetime-look.mjs', 'scripts/lib/native-source-session.mjs'];
const protocol = await Promise.all(files.map(async path => ({ path, sha256: sha256(await readFile(path)) })));
const model = lifespanSeconds => ({ enabled: true, lifespanSeconds, smokePerSecond: 0,
  heatTarget: 0, heatStrengthPerSecond: 0, expansionPerSecond: 0, shreddingPerSecond: 0, activeBox: false });
const optical = (enabled, opacity = .9, brightness = 4) => ({ enabled, opacity, brightness,
  reconstruction: 'linear', depthMode: 'historical' });
const report = { method: 'native-lifetime-held-optics-and-cycle-v1', startedAt: new Date().toISOString(),
  buildId: build.identity.buildId, sourceSha256: build.source.value, outputsSha256: build.outputs.value,
  protocol, cases: [], errors: [], warnings: [], scope: { transientOptionsNotPersisted: true,
    performanceBaseline: false, exactCrossCaseTimes: false, maxPhaseOvershootSimSeconds: .6,
    hudMetricsCadenceMs: 500, physicalExtinction: false, outputsAndShreddingDisabled: true,
    rawGpuPayloadsRetained: false, windowsNvidia: false } };
matrix: for (const quality of arg('quality', 'safe,balanced').split(',')) {
  for (const recipe of arg('recipes', 'torche,animated-jet').split(',')) {
    const folder = join(out, quality + '-' + recipe); await mkdir(folder);
    const userData = await mkdtemp(join(tmpdir(), 'flame-native-life-'));
    let app; const record = { quality, recipe, held: [], cycles: [] }; report.cases.push(record);
    try {
      app = await electron.launch({ args: ['.', '--entry=legacy.html', '--force-device-scale-factor=1'], cwd: root,
        env: { ...process.env, FLAME_LAB_VALIDATION_USER_DATA_DIR: userData } });
      const page = await app.firstWindow();
      page.on('pageerror', e => report.errors.push(e.message));
      page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()); if (m.type() === 'warning') report.warnings.push(m.text()); });
      await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.setSize(1280, 900); w.show(); w.focus(); });
      await page.bringToFront();
      const session = await prepareNativeSourceSession(page, quality, recipe);
      await verifyRendererForCampaign(page, build); record.source = session.source;
      const setModel = value => page.evaluate(value => window.__FLAME_LAB_TEST_API__.setFlameOptions(value), value);
      const setOptics = value => page.evaluate(value => window.__FLAME_LAB_TEST_API__.setFlameRenderOptions(value), value);
      const opticalState = () => page.evaluate(() => window.__FLAME_LAB_TEST_API__.getFlameRenderState());
      assert.deepEqual(await setModel(model(1)), model(1));
      assert.deepEqual(await setOptics(optical(false)), optical(false));
      record.initialOptical = await opticalState(); assert.equal(record.initialOptical.fieldAvailable, false);
      await page.evaluate(() => {
        window.__lifetimeBlobs = []; const original = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function(callback, ...args) {
          original.call(this, blob => { if (blob) window.__lifetimeBlobs.push(blob); callback(blob); }, ...args);
        };
      });
      const capture = async label => {
        const before = await session.save({ paused: true });
        await page.evaluate(() => window.__lifetimeBlobs = []);
        const pair = await page.evaluate(() => window.__FLAME_LAB_TEST_API__.captureLookImagePair({ mode: 'aa' }));
        const encoded = await page.evaluate(async () => Promise.all(window.__lifetimeBlobs.map(async blob => {
          const bytes = new Uint8Array(await blob.arrayBuffer()); let s = '';
          for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
          return btoa(s);
        })));
        assert.equal(encoded.length, 2); const images = [];
        for (let i = 0; i < 2; i++) {
          const bytes = Buffer.from(encoded[i], 'base64'), png = utilsBundle.PNG.sync.read(bytes);
          const file = label + '-' + (i ? 'b' : 'a') + '.png'; await writeFile(join(folder, file), bytes);
          assert.equal(sha256(bytes), i ? pair.hashB : pair.hashA);
          images.push({ file, bytes: bytes.length, sha256: sha256(bytes), pixelSha256: sha256(png.data), width: png.width, height: png.height });
        }
        const after = await session.save({ paused: true });
        const shot = { label, pair, images, document: before, afterDocument: after,
          optics: await opticalState(), health: await session.health() };
        await writeFile(join(folder, label + '-receipt.json'), JSON.stringify(shot, null, 2) + '\n');
        assert.equal(before.simulationTime, after.simulationTime);
        assert.equal(pair.identicalLooks, true); assert.equal(pair.pixels.identical, true);
        assert.equal(images[0].pixelSha256, images[1].pixelSha256); return shot;
      };
      record.warm = await session.pauseAt(3);
      assert.equal((await opticalState()).fieldAvailable, true);
      const originalComposite = record.source.controls.compositeMode;
      for (const [label, composite, optics] of [
        ['current', originalComposite, optical(false)],
        ['transmittance', 'transmittance', optical(false)],
        ['lifetime', 'transmittance', optical(true)],
        ['opacity-low', 'transmittance', optical(true, .3)],
        ['brightness-low', 'transmittance', optical(true, .9, 2)],
        ['lifetime-return', 'transmittance', optical(true)],
        ['transmittance-return', 'transmittance', optical(false)],
        ['current-return', originalComposite, optical(false)],
      ]) {
        await session.patch({ compositeMode: composite }); assert.deepEqual(await setOptics(optics), optics);
        const state = await opticalState(); assert.equal(state.active, optics.enabled && composite === 'transmittance');
        const shot = await capture(label); assert.equal(shot.document.simulationTime, record.warm.simulationTime);
        record.held.push(shot);
      }
      for (const [a, b] of [['current', 'current-return'], ['transmittance', 'transmittance-return'], ['lifetime', 'lifetime-return']]) {
        assert.equal(record.held.find(s => s.label === a).images[0].pixelSha256,
          record.held.find(s => s.label === b).images[0].pixelSha256, 'Held rollback differs: ' + a);
      }
      await session.patch({ compositeMode: 'transmittance' });
      for (const lifespan of [.5, 1, 2]) {
        const cycle = { lifespan, model: model(lifespan), optics: optical(true), phases: [], witnesses: [] }; record.cycles.push(cycle);
        const witness = async phase => {
          // Keep lifetime extinction and all fields; zero only emitted radiance.
          assert.deepEqual(await setOptics(optical(true, .9, 0)), optical(true, .9, 0));
          const dark = await capture(phase.label + '-no-radiance');
          assert.deepEqual(await setOptics(cycle.optics), cycle.optics);
          const returned = await capture(phase.label + '-radiance-return');
          assert.equal(returned.images[0].pixelSha256, phase.images[0].pixelSha256);
          assert.equal(dark.document.simulationTime, phase.document.simulationTime);
          cycle.witnesses.push({ phase: phase.label, dark, returned });
        };
        assert.deepEqual(await setModel(cycle.model), cycle.model); assert.deepEqual(await setOptics(cycle.optics), cycle.optics);
        await session.patch({ emissionEnabled: true }); cycle.source = await session.reset();
        assert.equal((await opticalState()).fieldAvailable, false);
        for (const target of [1, 3, 6]) {
          const saved = await session.pauseAt(target), shot = await capture('life-' + lifespan + '-source-' + target);
          assert.equal(shot.optics.active, true); const phase={ phase: 'source', target, simulationTime: saved.simulationTime, ...shot };cycle.phases.push(phase);
          if(target===6)await witness(phase);
        }
        await session.patch({ emissionEnabled: false }); cycle.cut = await session.save({ emissionEnabled: false, paused: true });
        for (const delta of [1, 3, 6]) {
          const target = cycle.cut.simulationTime + delta, saved = await session.pauseAt(target);
          const shot = await capture('life-' + lifespan + '-residual-' + delta);
          const phase={ phase: 'residual', delta, target, simulationTime: saved.simulationTime, ...shot };cycle.phases.push(phase);
          assert.equal(saved.controls.emissionEnabled, false);
          if(delta===1)await witness(phase);
        }
      }
      await setOptics(optical(false)); await setModel({ ...model(1), enabled: false });
      await session.patch({ compositeMode: originalComposite, emissionEnabled: false, paused: true });
      record.rollbackState = await opticalState(); assert.equal(record.rollbackState.active, false);
      record.finalDocument = await session.save({ compositeMode: originalComposite, emissionEnabled: false, paused: true });
      assert.deepEqual(record.finalDocument.emitters, record.source.emitters);
      for (const key of ['raySteps', 'renderScale', 'pressureIterations', 'simulationSpeed', 'flowForces', 'domainWidth', 'domainHeight', 'domainDepth', 'fireIntensity', 'exposure']) {
        assert.deepEqual(record.finalDocument.controls[key], record.source.controls[key]);
      }
      record.attestation = await finishCampaignBuildVerification(root, page, build); record.status = 'pass';
      console.log('[native-lifetime-look]', quality, recipe, 'PASS', record.held.length, 'held', record.cycles.length, 'cycles');
    } catch (error) {
      record.status = 'fail'; record.failure = error.stack || error.message; report.errors.push(record.failure);
      if (app) {
        const page = await app.firstWindow(); record.failureState = await page.evaluate(() => ({ health: window.__FLAME_LAB_TEST_API__?.getRuntimeHealth(), optics: window.__FLAME_LAB_TEST_API__?.getFlameRenderState(), document: JSON.parse(localStorage.getItem('flame-lab:volume-scene:v9')||'null'), body: document.body.innerText.slice(-5000) })).catch(() => null);
      }
    } finally { await app?.close(); await rm(userData, { recursive: true, force: true }); await writeFile(join(folder, 'report.json'), JSON.stringify(record, null, 2) + '\n'); }
    if (report.errors.length) break matrix;
  }
}
for (const file of protocol) assert.equal(sha256(await readFile(file.path)), file.sha256);
report.completedAt = new Date().toISOString(); report.status = report.errors.length ? 'fail' : 'pass';
await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
console.log('[native-lifetime-look]', report.status, report.errors); if (report.errors.length) process.exitCode = 1;
