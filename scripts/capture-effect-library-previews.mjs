#!/usr/bin/env node
/** Explicit engine bake, fixed steps and cameras. No normal-frame readbacks. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';
import { EFFECT_LIBRARY, EFFECT_LIBRARY_PREVIEW_CAPTURE } from '../src/workbench/effectLibrary.ts';
import { EFFECT_LIBRARY_RECIPES } from './effect-library-recipes.mjs';
import { verifyCurrentDesktopBuild, verifyRendererForCampaign, finishCampaignBuildVerification } from './build-provenance/preflight.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const verified = await verifyCurrentDesktopBuild(root);
const artifacts = resolve(root, 'artifacts/quality-2026-09-19/photoshoots', verified.identity.buildId.slice(0, 16));
const staging = join(artifacts, 'optimized');
await mkdir(staging, { recursive: true });
const userData = await mkdtemp(join(tmpdir(), 'flame-library-'));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const baseConfigSha256 = sha(await readFile(join(root, 'src/components/volumeControlConfig.ts')));
let app;
try {
  app = await electron.launch({ args: ['.', '--force-device-scale-factor=1'], cwd: root,
    env: { ...process.env, FLAME_LAB_VALIDATION_USER_DATA_DIR: userData }, timeout: 30000 });
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 1200));
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.waitForFunction(() => !!window.__FLAME_LAB_TEST_API__);
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.waitUntilReady(120000));
  await verifyRendererForCampaign(page, verified);
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setQuality('safe'));
  // Resize the actual renderer via its existing ResizeObserver, with a square camera.
  await page.addStyleTag({ content: '.viewport-shell { width:1024px!important; height:1024px!important; min-height:1024px!important; flex:none!important; border:0!important; padding:0!important; }' });
  const entries = [];
  const onlyArg = process.argv.find((arg) => arg.startsWith('--only='));
  const onlyIds = onlyArg ? onlyArg.slice('--only='.length).split(',').filter(Boolean) : null;
  const only = process.argv.includes('--first')
    ? EFFECT_LIBRARY.slice(0, 1)
    : onlyIds
      ? EFFECT_LIBRARY.filter((effect) => onlyIds.includes(effect.id))
      : EFFECT_LIBRARY;
  assert.ok(only.length > 0, 'Aucun effet à capturer.');
  for (const effect of only) {
    const recipe = EFFECT_LIBRARY_RECIPES[effect.id];
    const reopen = page.getByRole('button', { name: 'Ouvrir la bibliothèque', exact: true });
    if (await reopen.count()) await reopen.click();
    await page.locator('.volume-fx-card').filter({ hasText: effect.label }).first().click();
    await page.waitForFunction(() => window.__FLAME_LAB_TEST_API__.getRuntimeHealth().activeEmitterSlots === 1);
    await page.evaluate((recipe) => {
      const api = window.__FLAME_LAB_TEST_API__;
      api.setVolumeControls({ paused: true, qualityPolicy: 'fixed', adaptiveSimulationQuality: false,
        simulationQuality: 1, simulationSpeed: 1, raySteps: 128, renderScale: 1,
        temporalDenoise: false, showFloorGrid: false, showDomainBounds: false,
        showWorldAxes: false, showEmitterWireframe: false, cameraFollowEmitter: false });
      api.applyVolumeCameraPose({ position: recipe.position, target: recipe.target, fov: recipe.fov, freeFly: false });
    }, recipe);
    await page.waitForTimeout(400);
    await writeFile(join(artifacts, `${effect.id}-runtime-before.json`), JSON.stringify(await page.evaluate(() => ({ health: window.__FLAME_LAB_TEST_API__.getRuntimeHealth(), state: window.__FLAME_LAB_TEST_API__.getState(), debug: window.__FLAME_LAB_TEST_API__.dumpDebugSnapshot() })), null, 2));
    const dimensions = await page.locator('canvas.flame-canvas').evaluate((canvas) => [canvas.width, canvas.height]);
    assert.deepEqual(dimensions, [1024, 1024], 'Actual GPU renderer must be 1024² (no stretched master).');
    if (process.argv.includes('--reference')) {
      await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setVolumeControls({ paused: false }));
      await page.waitForFunction(() => window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds >= 3, null, { timeout: 120000 });
      await page.screenshot({ path: join(artifacts, `${effect.id}-runtime-3s.png`) });
      continue;
    }
    // Capture the standard export anchors in-process. Electron's custom scheme
    // does not expose these blob downloads through Playwright's download event.
    await page.evaluate(() => {
      window.__shootDownloads = [];
      window.__shootListener = (event) => {
        const anchor = event.target;
        if (!(anchor instanceof HTMLAnchorElement) || !anchor.download) return;
        event.preventDefault();
        const name = anchor.download;
        window.__shootDownloads.push(fetch(anchor.href).then((r) => r.blob()).then((blob) => new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve({ name, base64: String(reader.result).split(',')[1] });
          reader.readAsDataURL(blob);
        })));
      };
      document.addEventListener('click', window.__shootListener, true);
    });
    const bake = await page.evaluate((recipe) => window.__FLAME_LAB_TEST_API__.downloadDeterministicFlipbook({
      frameCount: 48, fps: 16, columns: 8, seed: 1179402573, startTime: recipe.startTime,
      libraryPlate: recipe.plate, tileSize: 256,
    }), recipe);
    const downloads = await page.evaluate(async () => {
      document.removeEventListener('click', window.__shootListener, true);
      return Promise.all(window.__shootDownloads);
    });
    assert.equal(downloads.length, 3, 'Atlas, master and bake provenance are required.');
    for (const download of downloads) await writeFile(join(artifacts, `${effect.id}-${download.name}`), Buffer.from(download.base64, 'base64'));
    const masterBytes = await readFile(join(artifacts, `${effect.id}-effect-library-master.png`));
    const atlasBytes = await readFile(join(artifacts, `${effect.id}-${bake.fileName}`));
    const encoded = await page.evaluate(async ({ master, atlas }) => {
      const load = async (base64) => { const image = new Image(); image.src = `data:image/png;base64,${base64}`; await image.decode(); return image; };
      const masterImage = await load(master), atlasImage = await load(atlas);
      const poster = document.createElement('canvas'); poster.width = 640; poster.height = 640;
      poster.getContext('2d').drawImage(masterImage, 0, 0, 640, 640);
      const loop = document.createElement('canvas'); loop.width = 2048; loop.height = 1536;
      const ctx = loop.getContext('2d'); ctx.drawImage(atlasImage, 0, 0);
      const pixels = poster.getContext('2d').getImageData(0, 0, 640, 640).data;
      let low = 255, high = 0, colored = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const peak = Math.max(pixels[i], pixels[i+1], pixels[i+2]);
        low = Math.min(low, peak); high = Math.max(high, peak);
        if (peak > 40) colored++;
      }
      if (high - low < 24 || colored < 640 * 640 * 0.01) throw new Error('Empty or unreadable engine capture.');
      const frameHashes = [];
      for (let frame=0; frame<48; frame++) {
        const data = ctx.getImageData((frame%8)*256,Math.floor(frame/8)*256,256,256).data;
        let hash = 2166136261;
        for (let i=0; i<data.length; i++) hash = Math.imul(hash ^ data[i],16777619);
        frameHashes.push(hash>>>0);
      }
      if (new Set(frameHashes).size < 40) throw new Error('Bake animation is stale or static.');
      // Four-frame endpoint dissolve into frame zero. Simulation frames stay in the raw atlas.
      for (let i = 44; i < 48; i++) {
        ctx.globalAlpha = (i - 43) / 4;
        ctx.drawImage(atlasImage, 0, 0, 256, 256, (i % 8) * 256, Math.floor(i / 8) * 256, 256, 256);
      }
      ctx.globalAlpha = 1;
      return { distinctFrames: new Set(frameHashes).size, poster: poster.toDataURL('image/webp', 0.88).split(',')[1], atlas: loop.toDataURL('image/webp', 0.82).split(',')[1] };
    }, { master: masterBytes.toString('base64'), atlas: atlasBytes.toString('base64') });
    const poster = Buffer.from(encoded.poster, 'base64'), atlas = Buffer.from(encoded.atlas, 'base64');
    assert.ok(poster.length <= 100 * 1024 && atlas.length <= 1024 * 1024, 'Media budget exceeded.');
    await writeFile(join(staging, `${effect.id}.webp`), poster);
    await writeFile(join(staging, `${effect.id}-atlas.webp`), atlas);
    const controls = JSON.parse(bake.sidecar.controlsFingerprint);
    assert.equal(controls.qualityPolicy, 'fixed'); assert.equal(controls.raySteps, 128); assert.equal(controls.renderScale, 1);
    assert.equal(bake.sidecar.effectiveQuality.raySteps, 128); assert.equal(bake.sidecar.effectiveQuality.renderScale, 1);
    entries.push({ id: effect.id, label: effect.label, recipe, recipeVersion: 2,
      presetFingerprint: sha(JSON.stringify({ entry: effect, baseConfigSha256 })), baseConfigSha256, controlsFingerprint: sha(bake.sidecar.controlsFingerprint), controls,
      seed: bake.sidecar.options.seed, seedScope: 'render jitter; simulation reset + fixed time schedule',
      resetVerified: true, frames: bake.sidecar.frames, camera: bake.sidecar.camera,
      quality: { profile: 'safe', policy: 'fixed', ...bake.sidecar.effectiveQuality, sourceSize: dimensions },
      src: `/effect-library/${effect.id}.webp`, byteLength: poster.length, sha256: sha(poster), dimensions: [640, 640],
      atlas: { src: `/effect-library/${effect.id}-atlas.webp`, byteLength: atlas.length, sha256: sha(atlas), dimensions: [2048,1536], tileSize: 256, columns: 8, frameCount: 48, fps: 16, distinctFrames: encoded.distinctFrames, seam: 'last-four-to-first-dissolve' },
      master: { dimensions: [1024,1024], sha256: sha(masterBytes), byteLength: masterBytes.length },
    });
    console.log(`[photoshoot] ${effect.id}: poster ${poster.length}, atlas ${atlas.length} bytes`);
  }
  let sidecarEntries = entries;
  if (onlyIds && entries.length !== EFFECT_LIBRARY.length) {
    const previous = JSON.parse(await readFile(join(root, 'public/effect-library/sidecar.json'), 'utf8'));
    const byId = new Map(previous.entries.map((entry) => [entry.id, entry]));
    for (const entry of entries) byId.set(entry.id, entry);
    sidecarEntries = EFFECT_LIBRARY.map((effect) => byId.get(effect.id));
    assert.ok(sidecarEntries.every(Boolean), 'Fusion sidecar : un effet manque.');
  }
  if (entries.length === EFFECT_LIBRARY.length) {
    const posters = await Promise.all(entries.map(async (entry) => ({ label: entry.label, image: (await readFile(join(staging, `${entry.id}.webp`))).toString('base64') })));
    const sheet = await page.evaluate(async (posters) => {
      const canvas = document.createElement('canvas'); canvas.width=1024; canvas.height=752;
      const ctx=canvas.getContext('2d'); ctx.fillStyle='#111419'; ctx.fillRect(0,0,1024,752);
      ctx.font='18px system-ui';
      for (let i=0; i<posters.length; i++) {
        const image=new Image(); image.src=`data:image/webp;base64,${posters[i].image}`; await image.decode();
        const x=16+(i%3)*336, y=16+Math.floor(i/3)*368;
        ctx.drawImage(image,x,y,320,320); ctx.fillStyle='#f1eee9'; ctx.fillText(posters[i].label,x,y+347);
      }
      return canvas.toDataURL('image/png').split(',')[1];
    }, posters);
    await writeFile(join(artifacts, 'contact-sheet.png'), Buffer.from(sheet,'base64'));
  }
  const build = await finishCampaignBuildVerification(root, page, verified);
  assert.deepEqual(errors, [], 'Renderer errors: reject the shoot.');
  const sidecar = { method: EFFECT_LIBRARY_PREVIEW_CAPTURE.method, generatedAt: new Date().toISOString(), build,
    references: ['https://jangafx.com/software/embergen/download/free-vdb-animations', 'https://docs.jangafx.com/embergen/pages/references/settings.html#thumbnail', 'https://www.sidefx.com/docs/houdini/pyro/lookdev.html'],
    provenance: 'Original Flame Lab engine captures; references inform framing only. No third-party imagery.',
    totalByteLength: sidecarEntries.reduce((sum, e) => sum + e.byteLength + e.atlas.byteLength, 0), entries: sidecarEntries };
  await writeFile(join(staging, 'sidecar.json'), JSON.stringify(sidecar, null, 2) + '\n');
  if (!process.argv.includes('--first') && !process.argv.includes('--stage-only')) {
    const out = resolve(root, 'public/effect-library');
    for (const entry of entries) for (const suffix of ['.webp', '-atlas.webp']) await copyFile(join(staging, entry.id + suffix), join(out, entry.id + suffix));
    await copyFile(join(staging, 'sidecar.json'), join(out, 'sidecar.json'));
  }
  console.log(`[photoshoot] artifacts: ${artifacts}`);
} finally {
  await app?.close();
  await rm(userData, { recursive: true, force: true });
}
