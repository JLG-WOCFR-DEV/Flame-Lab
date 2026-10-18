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
const out = resolve(arg('out', 'artifacts/native-option-motion-2026-10-13/campaign-r1'));
const layoutPath = arg('layout-report', 'artifacts/native-option-motion-2026-10-13/transport-layout-r1/report.json');
const layoutBytes = await readFile(layoutPath), layout = JSON.parse(layoutBytes);
assert.equal(layout.status, 'pass-scoped'); assert.equal(layout.buildId, build.identity.buildId); assert.equal(layout.sourceSha256, build.source.value);
const expectedCanvas = quality => layout.cases.find(c => c.quality === quality).widths.find(w => w.width === 1280).states[0].canvas;
const qualities = arg('qualities', 'safe,balanced').split(','), recipes = arg('recipes', 'torche,animated-jet').split(',');
assert(qualities.every(q => ['safe', 'balanced'].includes(q)) && recipes.every(r => ['torche', 'animated-jet'].includes(r)));
await mkdir(resolve(out, '..'), { recursive: true }); await mkdir(out);
const protocol = await Promise.all(['scripts/run-native-option-motion.mjs', 'scripts/lib/native-source-session.mjs'].map(async path => ({ path, sha256: sha256(await readFile(path)) })));
const model = enabled => ({ enabled, lifespanSeconds: 1, smokePerSecond: 0, heatTarget: 0,
  heatStrengthPerSecond: 0, expansionPerSecond: 0, shreddingPerSecond: 0, activeBox: false });
const optics = enabled => ({ enabled, opacity: .9, brightness: 4, reconstruction: 'linear', depthMode: 'historical' });
const report = { method: 'native-torch-jet-active-option-continuous-motion-v1', startedAt: new Date().toISOString(),
  buildId: build.identity.buildId, sourceSha256: build.source.value, outputsSha256: build.outputs.value, protocol,
  layoutEvidence: { path: layoutPath, sha256: sha256(layoutBytes) },
  cases: [], errors: [], warnings: [], scope: { simulationSpeed: 1, videoNotRetimed: true,
    continuousVideoNotCostEvidence: true, sampledHudClockCadenceMs: 500, traceCadenceMs: 100,
    exactCrossCaseTimes: false, rawGpuPayloadsRetained: false, perFrameVolumeReadback: false,
    physicalExtinction: false, lifetimeOptionsTransient: true, emissionCacheInternalStatusObserved: false,
    visualApproval: false, windowsNvidia: false, defaultPromotion: false } };
matrix: for (const quality of qualities) for (const recipe of recipes) {
  const folder = join(out, quality + '-' + recipe); await mkdir(folder);
  const userData = await mkdtemp(join(tmpdir(), 'flame-option-motion-'));
  const record = { quality, recipe, cycles: [] }; report.cases.push(record); let app, video;
  try {
    app = await electron.launch({ args: ['.', '--entry=legacy.html', '--force-device-scale-factor=1'], cwd: root,
      recordVideo: { dir: join(folder, 'raw-video'), size: { width: 1280, height: 900 } },
      env: { ...process.env, FLAME_LAB_VALIDATION_USER_DATA_DIR: userData } });
    const page = await app.firstWindow(); video = page.video(); assert(video);
    page.on('pageerror', e => report.errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()); if (m.type() === 'warning') report.warnings.push(m.text()); });
    await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.setSize(1280, 900); w.show(); w.focus(); });
    await page.bringToFront();
    const s = await prepareNativeSourceSession(page, quality, recipe); record.source = s.source;
    await verifyRendererForCampaign(page, build);
    const setMode = async mode => {
      const enabled = mode === 'lifetime';
      const variant = await page.evaluate(({ model, optics }) => ({
        model: window.__FLAME_LAB_TEST_API__.setFlameOptions(model),
        optics: window.__FLAME_LAB_TEST_API__.setFlameRenderOptions(optics),
      }), { model: model(enabled), optics: optics(enabled) });
      assert.deepEqual(variant, { model: model(enabled), optics: optics(enabled) });
      await s.patch({ emissionReconstruction: mode === 'emission-linear' });
      return { ...variant, emissionReconstruction: mode === 'emission-linear' };
    };
    // Compile outside the continuous cycles; every cycle then cold-resets its fields.
    for (const mode of ['emission-linear', 'lifetime', 'current']) {
      await setMode(mode); await s.patch({ paused: false, emissionEnabled: true }); await page.waitForTimeout(1500);
    }
    const shape = () => page.evaluate(() => {
      const c = document.querySelector('canvas.flame-canvas'), d = document.querySelector('.workbench-drawer'), rect = c.getBoundingClientRect();
      return { canvas: [c.width, c.height, c.clientWidth, c.clientHeight], dpr: devicePixelRatio,
        drawerHidden: d.hidden, drawerOpen: d.dataset.open, rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } };
    });
    record.shape = await shape(); assert.deepEqual(record.shape.canvas, expectedCanvas(quality));
    assert.equal(record.shape.drawerHidden, true); assert.equal(record.shape.drawerOpen, 'false');
    const bookmark = async () => {
      const filled = page.getByRole('button', { name: 'Bookmark caméra A', exact: true });
      if (await filled.count()) await filled.click({ modifiers: ['Shift'] });
      else await page.getByRole('button', { name: 'Enregistrer bookmark A', exact: true }).click();
      await page.getByRole('button', { name: 'Bookmark caméra A', exact: true }).waitFor();
      return page.evaluate(() => JSON.parse(localStorage.getItem('flame-lab-camera-bookmarks-v1')).volume.a);
    };
    await page.evaluate(() => {
      const marker = document.createElement('div'); marker.id = 'motion-phase-marker';
      marker.style.cssText = 'position:fixed;left:8px;top:8px;width:24px;height:24px;z-index:99999;background:#111;pointer-events:none';
      const label = document.createElement('div'); label.id = 'motion-phase-label';
      label.style.cssText = 'position:fixed;left:42px;top:8px;z-index:99999;background:#111;color:white;padding:5px;font:12px monospace;pointer-events:none';
      document.body.append(marker, label);
      const original = HTMLCanvasElement.prototype.toBlob; window.__motionBlobs = [];
      HTMLCanvasElement.prototype.toBlob = function(callback, ...args) {
        original.call(this, blob => { if (blob) window.__motionBlobs.push(blob); callback(blob); }, ...args);
      };
    });
    const capture = async label => {
      const before = await s.save({ paused: true }); await page.evaluate(() => window.__motionBlobs = []);
      const pair = await page.evaluate(() => window.__FLAME_LAB_TEST_API__.captureLookImagePair({ mode: 'aa' }));
      const encoded = await page.evaluate(async () => Promise.all(window.__motionBlobs.map(async blob => {
        const a = new Uint8Array(await blob.arrayBuffer()); let text = '';
        for (let i = 0; i < a.length; i += 32768) text += String.fromCharCode(...a.subarray(i, i + 32768)); return btoa(text);
      })));
      assert.equal(encoded.length, 2); const images = [];
      for (let i = 0; i < 2; i++) {
        const data = Buffer.from(encoded[i], 'base64'), png = utilsBundle.PNG.sync.read(data), file = label + '-' + (i ? 'b' : 'a') + '.png';
        await writeFile(join(folder, file), data); assert.equal(sha256(data), i ? pair.hashB : pair.hashA);
        images.push({ file, bytes: data.length, sha256: sha256(data), pixelSha256: sha256(png.data), width: png.width, height: png.height });
      }
      const after = await s.save({ paused: true }), shot = { label, before, after, pair, images,
        optics: await page.evaluate(() => window.__FLAME_LAB_TEST_API__.getFlameRenderState()) };
      assert.equal(after.simulationTime, before.simulationTime); assert.deepEqual(after.controls, before.controls);
      assert.equal(pair.pixels.identical, true); assert.equal(images[0].pixelSha256, images[1].pixelSha256);
      await writeFile(join(folder, label + '-receipt.json'), JSON.stringify(shot, null, 2) + '\n'); return shot;
    };
    for (const mode of ['current', 'emission-linear', 'lifetime']) {
      await s.patch({ paused: true }); const variant = await setMode(mode); await s.patch({ emissionEnabled: true });
      const cold = await s.reset(); await page.waitForTimeout(900); const camera = await bookmark();
      const cycle = { mode, variant, cold, camera, shapeBefore: await shape(), held: [] }; record.cycles.push(cycle);
      assert.deepEqual(cycle.shapeBefore, record.shape);
      await page.evaluate(mode => {
        const api = window.__FLAME_LAB_TEST_API__, marker = document.querySelector('#motion-phase-marker'), label = document.querySelector('#motion-phase-label');
        const canvas = document.querySelector('canvas.flame-canvas'), changes = [], geometry = [canvas.width, canvas.height].join(',');
        const observer = new MutationObserver(() => { const v = [canvas.width, canvas.height].join(','); if (v !== geometry && changes.length < 100) changes.push(v); });
        observer.observe(canvas, { attributes: true, attributeFilter: ['width', 'height'] });
        window.__motionTrace = []; window.__motionPhase = 'source'; window.__motionStart = performance.now();
        marker.style.backgroundColor = '#ff00ff';
        const tick = () => {
          if (window.__motionTrace.length >= 6000) throw new Error('Bounded motion trace exceeded');
          const h = api.getRuntimeHealth(), state = api.getState(), t = (performance.now() - window.__motionStart) / 1000;
          const point = { wallSeconds: t, phase: window.__motionPhase, simulatedSeconds: h.simulatedSeconds,
            emissionEnabled: state.metrics.emissionEnabled, deviceLost: h.deviceLost, quality: h.quality,
            opticsActive: api.getFlameRenderState().active };
          window.__motionTrace.push(point); label.textContent = 'R1 · ' + mode + ' · ' + point.phase + ' · t=' + point.simulatedSeconds.toFixed(3) + ' s';
        };
        window.__motionTick = tick; window.__motionWatch = { observer, changes }; tick(); window.__motionTimer = setInterval(tick, 100);
        api.setVolumeControls({ paused: false });
      }, mode);
      await page.waitForFunction(() => window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds >= 6, null, { timeout: 120000, polling: 'raf' });
      cycle.cutRequested = await page.evaluate(() => {
        window.__motionPhase = 'cut'; document.querySelector('#motion-phase-marker').style.backgroundColor = '#00ffff';
        const h = window.__FLAME_LAB_TEST_API__.getRuntimeHealth(); window.__motionTick();
        window.__FLAME_LAB_TEST_API__.setVolumeControls({ emissionEnabled: false });
        return { wallSeconds: (performance.now() - window.__motionStart) / 1000, simulatedSeconds: h.simulatedSeconds };
      });
      await page.waitForFunction(() => window.__FLAME_LAB_TEST_API__.getState().metrics.emissionEnabled === false);
      await page.waitForFunction(t => window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds >= t + 10,
        cycle.cutRequested.simulatedSeconds, { timeout: 120000, polling: 'raf' });
      cycle.observation = await page.evaluate(() => {
        window.__FLAME_LAB_TEST_API__.setVolumeControls({ paused: true }); window.__motionPhase = 'end';
        document.querySelector('#motion-phase-marker').style.backgroundColor = '#ffff00'; window.__motionTick(); clearInterval(window.__motionTimer);
        window.__motionWatch.observer.disconnect();
        return { trace: window.__motionTrace, dimensionChanges: window.__motionWatch.changes,
          wallSeconds: (performance.now() - window.__motionStart) / 1000, health: window.__FLAME_LAB_TEST_API__.getRuntimeHealth() };
      });
      await s.patch({ paused: true, emissionEnabled: false });
      cycle.finalDocument = await s.save({ paused: true, emissionEnabled: false, emissionReconstruction: variant.emissionReconstruction });
      cycle.cameraAfter = await bookmark(); assert.deepEqual(cycle.cameraAfter, camera);
      cycle.shapeAfter = await shape(); assert.deepEqual(cycle.shapeAfter, record.shape); assert.deepEqual(cycle.observation.dimensionChanges, []);
      assert.equal(cycle.observation.health.deviceLost, false);
      // Held images are a separate reset/warm-up after the uninterrupted observation.
      await s.patch({ emissionEnabled: true }); await s.reset(); cycle.warm = await s.pauseAt(3);
      cycle.held.push(await capture(mode + '-held-original'));
      if (mode === 'lifetime') await page.evaluate(o => window.__FLAME_LAB_TEST_API__.setFlameRenderOptions(o), optics(false));
      else await s.patch({ emissionReconstruction: !variant.emissionReconstruction });
      cycle.held.push(await capture(mode + '-held-alternate'));
      if (mode === 'lifetime') await page.evaluate(o => window.__FLAME_LAB_TEST_API__.setFlameRenderOptions(o), optics(true));
      else await s.patch({ emissionReconstruction: variant.emissionReconstruction });
      cycle.held.push(await capture(mode + '-held-return'));
      assert.equal(cycle.held[0].images[0].pixelSha256, cycle.held[2].images[0].pixelSha256);
      cycle.heldImageChanged = cycle.held[0].images[0].pixelSha256 !== cycle.held[1].images[0].pixelSha256;
      console.log('[native-option-motion]', quality, recipe, mode, 'wall', cycle.observation.wallSeconds, 'sim', cycle.finalDocument.simulationTime, 'heldChanged', cycle.heldImageChanged);
    }
    await s.patch({ paused: true, emissionEnabled: false }); await setMode('current');
    record.attestation = await finishCampaignBuildVerification(root, page, build); record.status = 'pass-receipts';
  } catch (error) { record.status = 'fail'; record.failure = error.stack || error.message; report.errors.push(record.failure); }
  finally {
    await app?.close();
    if (video) { await video.saveAs(join(folder, 'native-observation.webm')); const data = await readFile(join(folder, 'native-observation.webm'));
      record.video = { file: 'native-observation.webm', bytes: data.length, sha256: sha256(data), recordingSize: [1280, 900], normalWallSpeed: true, costEvidence: false }; }
    await rm(userData, { recursive: true, force: true }); await writeFile(join(folder, 'report.json'), JSON.stringify(record, null, 2) + '\n');
  }
  if (report.errors.length) break matrix;
}
for (const p of protocol) assert.equal(sha256(await readFile(p.path)), p.sha256);
report.completedAt = new Date().toISOString(); report.status = report.errors.length ? 'fail' : 'pass-receipts';
await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
console.log('[native-option-motion]', report.status, report.errors); if (report.errors.length) process.exitCode = 1;
