#!/usr/bin/env node
/** Explicit desktop export qualification: real DownloadItems, never per-frame readbacks. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';
import { verifyCurrentDesktopBuild, verifyRendererForCampaign, finishCampaignBuildVerification } from './build-provenance/preflight.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const verified = await verifyCurrentDesktopBuild(root);
const out = join(root, 'artifacts/export-qualification-2026-10-01', verified.identity.buildId.slice(0, 16));
await mkdir(out, { recursive: true });
const userData = await mkdtemp(join(tmpdir(), 'flame-export-qa-'));
const report = { buildId: verified.identity.buildId, downloads: [], images: [], errors: [], checks: [] };
let app;
try {
  app = await electron.launch({ args: ['.', '--entry=legacy.html', '--force-device-scale-factor=1'], cwd: root,
    env: { ...process.env, FLAME_LAB_VALIDATION_USER_DATA_DIR: userData } });
  const page = await app.firstWindow();
  page.on('pageerror', (error) => report.errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') report.errors.push(message.text()); });
  // Let Chromium perform its real blob download. Only its destination changes,
  // inside this isolated QA app; no click cancellation or payload interception.
  await app.evaluate(({ BrowserWindow }, out) => {
    globalThis.exportQaDownloads = [];
    BrowserWindow.getAllWindows()[0].webContents.session.on('will-download', (_event, item) => {
      const fileName = item.getFilename();
      if (!/^flame-lab-[a-zA-Z0-9_.-]+\.(png|json)$/.test(fileName)) throw new Error('Unexpected export filename');
      item.setSavePath(`${out}/${fileName}`);
      const record = { fileName, state: 'pending' };
      globalThis.exportQaDownloads.push(record);
      item.once('done', (_event, state) => Object.assign(record, { state, bytes: item.getReceivedBytes() }));
    });
  }, out);
  await page.waitForFunction(() => !!window.__FLAME_LAB_TEST_API__);
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.waitUntilReady(120000));
  await verifyRendererForCampaign(page, verified);
  const skip = page.getByRole('button', { name: 'Passer', exact: true });
  if (await skip.count()) await skip.click();
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setQuality('safe'));
  await page.locator('.volume-fx-card').filter({ hasText: 'Torche' }).first().click();
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setVolumeControls({
    paused: false, qualityPolicy: 'fixed', adaptiveSimulationQuality: false,
    simulationQuality: 1, raySteps: 96, renderScale: 1,
    temporalDenoise: false, showFloorGrid: false, showDomainBounds: false,
    showWorldAxes: false, showEmitterWireframe: false,
  }));
  await page.waitForFunction(() => window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds >= 3);
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setVolumeControls({ paused: true }));
  await page.waitForTimeout(300);
  const health = () => page.evaluate(() => window.__FLAME_LAB_TEST_API__.getRuntimeHealth());
  report.before = await health();
  const exportStill = (background) => page.evaluate((background) =>
    window.__FLAME_LAB_TEST_API__.captureHighQualityStill({ seed: 1179402573, raySteps: 128,
      renderScale: 1, denoise: false, still: { width: 1280, height: 720, framing: 'contain', background } }), background);
  const opaque = await exportStill('viewport');
  const transparent = await exportStill('transparent');
  const bake = await page.evaluate(() => window.__FLAME_LAB_TEST_API__.downloadDeterministicFlipbook({
    frameCount: 4, fps: 24, columns: 2, seed: 1179402573, startTime: 3,
  }));
  for (let attempt = 0; attempt < 40; attempt++) {
    report.downloads = await app.evaluate(() => globalThis.exportQaDownloads);
    if (report.downloads.length === 4 && report.downloads.every((item) => item.state !== 'pending')) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(report.downloads.length, 4, 'Two stills, atlas and sidecar must really download');
  assert.ok(report.downloads.every((item) => item.state === 'completed' && item.bytes > 0));
  report.checks.push('native Chromium DownloadItems completed; four nonempty files on disk');
  const sidecar = JSON.parse(await readFile(join(out, bake.sidecarFileName), 'utf8'));
  assert.equal(sidecar.options.fps, 24);
  assert.deepEqual(sidecar.frames.map((frame) => frame.simulationStep), [360, 365, 370, 375]);
  assert.deepEqual(sidecar.frames.map((frame) => frame.index), [0, 1, 2, 3]);
  report.sidecar = sidecar;
  for (const fileName of [opaque.fileName, transparent.fileName, bake.fileName]) {
    const bytes = await readFile(join(out, fileName));
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    const image = await page.evaluate(async (base64) => {
      const image = new Image(); image.src = `data:image/png;base64,${base64}`; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d', { willReadFrequently: true }); context.drawImage(image, 0, 0);
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let transparent = 0, partial = 0, opaque = 0;
      for (let i = 3; i < data.length; i += 4) { if (!data[i]) transparent++; else if (data[i] === 255) opaque++; else partial++; }
      return { width: canvas.width, height: canvas.height, alpha: { transparent, partial, opaque } };
    }, bytes.toString('base64'));
    report.images.push({ fileName, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), ...image });
  }
  assert.deepEqual(report.images.slice(0, 2).map(({ width, height }) => [width, height]), [[1280, 720], [1280, 720]]);
  assert.deepEqual([report.images[2].width, report.images[2].height], sidecar.atlasSize);
  assert.equal(report.images[0].alpha.opaque, 1280 * 720);
  // More than the contain letterbox must be transparent: this catches a
  // studio left visible behind an ostensibly isolated black-plate export.
  assert.ok(report.images[1].alpha.transparent > 1280 * 720 * .6, 'Still must isolate the effect');
  assert.ok(report.images[2].alpha.transparent > report.images[2].width * report.images[2].height * .6, 'Atlas must isolate the effect');
  assert.ok(report.images[1].alpha.partial > 0 && report.images[2].alpha.partial > 0);
  report.after = await health();
  assert.ok(Math.abs(report.after.simulatedSeconds - report.before.simulatedSeconds) < .05);
  assert.equal(report.after.raySteps, report.before.raySteps);
  report.checks.push('PNG decoder, dimensions, atlas schedule, simulation time and ray budget restoration');
  // Exercise the actual engine finally after it has reset/advanced the fields.
  const failure = await page.evaluate(async () => {
    const original = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback) { callback(null); };
    try {
      await window.__FLAME_LAB_TEST_API__.downloadDeterministicFlipbook({ frameCount: 2, fps: 24, startTime: .1 });
      return null;
    } catch (error) { return error.message; }
    finally { HTMLCanvasElement.prototype.toBlob = original; }
  });
  assert.match(failure, /encoder le flipbook PNG/);
  const afterFailure = await health();
  assert.ok(Math.abs(afterFailure.simulatedSeconds - report.before.simulatedSeconds) < .05);
  assert.equal(afterFailure.raySteps, report.before.raySteps);
  // Exercise the visible wizard: cancellation must stop the bake, not just close it.
  report.cancellations = [];
  for (const method of ['button', 'escape']) {
    await page.evaluate(() => window.dispatchEvent(new Event('flame-lab:open-flipbook-wizard')));
    const form = page.getByRole('form', { name: 'Capture haute qualité' });
    await form.getByRole('spinbutton', { name: 'Images par seconde du flipbook' }).fill('1');
    await form.getByRole('button', { name: 'Exporter flipbook', exact: true }).click();
    const cancel = form.getByRole('button', { name: 'Annuler l’export', exact: true });
    await cancel.waitFor();
    assert.equal(await cancel.isEnabled(), true);
    await page.waitForTimeout(150);
    await page.screenshot({ path: join(out, `cancel-${method}-during.png`) });
    if (method === 'button') await cancel.click();
    else { await cancel.focus(); await page.keyboard.press('Escape'); }
    await form.getByRole('button', { name: 'Exporter flipbook', exact: true }).waitFor();
    assert.equal(await form.getByRole('button', { name: 'Exporter flipbook', exact: true }).isEnabled(), true);
    await page.waitForFunction(() => document.body.textContent.includes('Export annulé. La scène a été restaurée.'));
    await page.waitForTimeout(300);
    const afterCancel = await health();
    assert.ok(Math.abs(afterCancel.simulatedSeconds - report.before.simulatedSeconds) < .05);
    assert.equal(afterCancel.raySteps, report.before.raySteps);
    const downloads = await app.evaluate(() => globalThis.exportQaDownloads);
    assert.equal(downloads.length, 4, 'Cancelled export must not create a partial DownloadItem');
    report.cancellations.push({ method, afterCancel, downloads: downloads.length, wizardRemainsOpen: await form.isVisible() });
    await page.screenshot({ path: join(out, `cancel-${method}-after.png`) });
    await form.getByRole('button', { name: 'Annuler', exact: true }).click();
  }
  report.checks.push('Visible cancel button and Escape stop long scheduled bakes; scene/time restored; no partial downloads');
  const restored = await exportStill('viewport');
  for (let attempt = 0; attempt < 40; attempt++) {
    report.downloads = await app.evaluate(() => globalThis.exportQaDownloads);
    if (report.downloads.length === 5 && report.downloads.every((item) => item.state === 'completed')) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(report.downloads.length, 5);
  assert.ok(report.downloads.every((item) => item.state === 'completed'));
  report.restoration = { error: failure, afterFailure, fileName: restored.fileName };
  const originalBytes = await readFile(join(out, opaque.fileName));
  const restoredBytes = await readFile(join(out, restored.fileName));
  const pixelDifference = await app.evaluate(({ nativeImage }, input) => {
    const a = nativeImage.createFromBuffer(Buffer.from(input.a, 'base64'));
    const b = nativeImage.createFromBuffer(Buffer.from(input.b, 'base64'));
    const sizeA = a.getSize(), sizeB = b.getSize();
    if (sizeA.width !== sizeB.width || sizeA.height !== sizeB.height) throw new Error('Restored image size changed');
    const pixelsA = a.getBitmap(), pixelsB = b.getBitmap();
    let total = 0, maximum = 0;
    for (let i = 0; i < pixelsA.length; i++) { const delta = Math.abs(pixelsA[i] - pixelsB[i]); total += delta; maximum = Math.max(maximum, delta); }
    return { mean: total / pixelsA.length, maximum, size: sizeA };
  }, { a: originalBytes.toString('base64'), b: restoredBytes.toString('base64') });
  report.restoration.pixelDifference = pixelDifference;
  assert.ok(pixelDifference.mean < .5, 'Frozen image and studio must survive the successful and failed bakes');
  report.checks.push('Injected PNG encoding failure propagated; time/budget restored; subsequent native still download completed');
  const atlasBytes = await readFile(join(out, bake.fileName));
  const alphaBytes = await readFile(join(out, transparent.fileName));
  const tiles = await page.evaluate(async ({ base64, meta }) => {
    const image = new Image(); image.src = `data:image/png;base64,${base64}`; await image.decode();
    const canvas = document.createElement('canvas'); [canvas.width, canvas.height] = meta.frameSize;
    const ctx = canvas.getContext('2d'); const tiles = [];
    for (const frame of meta.frames) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, (frame.index % meta.options.columns) * canvas.width,
        Math.floor(frame.index / meta.options.columns) * canvas.height, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
      tiles.push(canvas.toDataURL('image/png').split(',')[1]);
    }
    return tiles;
  }, { base64: atlasBytes.toString('base64'), meta: sidecar });
  report.tileSha256 = tiles.map((tile) => createHash('sha256').update(Buffer.from(tile, 'base64')).digest('hex'));
  assert.ok(new Set(report.tileSha256).size > 1, 'Atlas must contain changing frames');
  // Standalone destination consumer of the files received on disk. It uses
  // row-major atlas frames and the exported cadence, with dark/light plates.
  const preview = `<!doctype html><meta charset="utf-8"><title>Flame Lab — contrôle des exports</title>
<style>body{margin:32px;font:16px system-ui;color:#eee;background:#15191e;max-width:1000px}h1{font-size:24px}figure{margin:24px 0}canvas,img{max-width:100%;height:auto;background:#d8d3c8}button{font:inherit;padding:8px 16px;margin-right:8px}small{display:block;overflow-wrap:anywhere}</style>
<h1>Fichiers reçus — PNG et flipbook</h1><p>Build ${verified.identity.buildId.slice(0,16)} · alpha heuristique sur plaque noire.</p>
<button id="plate">Fond sombre</button><button id="pause">Pause</button><p id="frame"></p>
<figure><canvas id="animation" width="${sidecar.frameSize[0]}" height="${sidecar.frameSize[1]}"></canvas><figcaption>Atlas reçu : 4 images, 24 i/s, lecture ligne par ligne.</figcaption></figure>
<figure><img src="data:image/png;base64,${alphaBytes.toString('base64')}"><figcaption>PNG transparent reçu, 1280 × 720.</figcaption></figure>
<small>Atlas SHA-256 : ${report.images[2].sha256}</small>
<script>const image=new Image();image.src='data:image/png;base64,${atlasBytes.toString('base64')}';const meta=${JSON.stringify(sidecar)};const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d');let frame=0,paused=false,dark=false;document.querySelector('#plate').onclick=()=>{dark=!dark;document.querySelectorAll('canvas,img').forEach(e=>e.style.background=dark?'#080a0e':'#d8d3c8');document.querySelector('#plate').textContent=dark?'Fond clair':'Fond sombre'};document.querySelector('#pause').onclick=()=>{paused=!paused;document.querySelector('#pause').textContent=paused?'Lire':'Pause'};image.onload=()=>setInterval(()=>{ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,(frame%meta.options.columns)*canvas.width,Math.floor(frame/meta.options.columns)*canvas.height,canvas.width,canvas.height,0,0,canvas.width,canvas.height);document.querySelector('#frame').textContent='Image '+(frame+1)+' / '+meta.frames.length+' — t='+meta.frames[frame].simulationTime.toFixed(3)+' s';if(!paused)frame=(frame+1)%meta.frames.length},1000/meta.options.fps);</script>`;
  await writeFile(join(out, 'export-review.html'), preview);
  report.attestation = await finishCampaignBuildVerification(root, page, verified);
  assert.deepEqual(report.errors, []);
  report.result = 'PASS';
  console.log(JSON.stringify({ out, result: report.result, images: report.images }, null, 2));
} catch (error) {
  report.result = 'FAIL'; report.failure = error.stack ?? String(error); throw error;
} finally {
  await writeFile(join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  await app?.close(); await rm(userData, { recursive: true, force: true });
}
