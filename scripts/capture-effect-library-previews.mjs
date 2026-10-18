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
import { EFFECT_RECIPE_FRAMING } from '../src/workbench/effectRecipeFraming.ts';
import { verifyCurrentDesktopBuild, verifyRendererForCampaign, finishCampaignBuildVerification } from './build-provenance/preflight.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const verified = await verifyCurrentDesktopBuild(root);
const artifacts = resolve(root, 'artifacts/quality-2026-09-19/photoshoots', verified.identity.buildId.slice(0, 16));
const staging = join(artifacts, 'optimized');
await mkdir(staging, { recursive: true });
const userData = await mkdtemp(join(tmpdir(), 'flame-library-'));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const baseConfigSha256 = sha(await readFile(join(root, 'src/components/volumeControlConfig.ts')));
const onlyArg = process.argv.find((arg) => arg.startsWith('--only='));
const onlyIds = onlyArg ? onlyArg.slice('--only='.length).split(',').filter(Boolean) : null;
const missingMedia = new Set();
const bootstrapMediaWarnings = [];
if(process.argv.includes('--bootstrap-media')) {
  assert.deepEqual(onlyIds,['bougie'],'This bootstrap may create only the new Bougie media.');
  for(const id of onlyIds) {
    assert.ok(EFFECT_LIBRARY.some(entry=>entry.id===id),'Unknown bootstrap recipe.');
    for(const suffix of['.webp','-atlas.webp']) {
      try { await readFile(join(root,'public/effect-library',id+suffix)); }
      catch(error) { if(error.code!=='ENOENT')throw error;missingMedia.add(`/effect-library/${id}${suffix}`); }
    }
  }
}
let app;
try {
  app = await electron.launch({ args: ['.', '--entry=legacy.html', '--force-device-scale-factor=1'], cwd: root,
    env: { ...process.env, FLAME_LAB_VALIDATION_USER_DATA_DIR: userData }, timeout: 30000 });
  const page = await app.firstWindow();
  // An explicit QA quality query suppresses the automatic welcome scene,
  // which would otherwise replace the library during its first click.
  await page.goto('flame-lab://app/legacy.html?quality=safe');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 1200));
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if(message.type()!=='error')return;
    const url=message.location().url;
    let path;try { path=new URL(url).pathname; }catch { path=''; }
    // The first shoot of a new card necessarily starts without its image.
    // Allow only those preflight-confirmed missing files and retain the warning.
    if(missingMedia.has(path)&&/^Failed to load resource:/.test(message.text())) {
      bootstrapMediaWarnings.push({url,message:message.text()});return;
    }
    errors.push(message.text());
  });
  await page.waitForFunction(() => !!window.__FLAME_LAB_TEST_API__);
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.waitUntilReady(120000));
  const skip=page.getByRole('button',{name:'Passer',exact:true});if(await skip.count())await skip.click();
  await page.keyboard.press('Meta+k');
  await page.getByRole('searchbox',{name:'Rechercher une commande'}).fill('Mode Expert');
  await page.getByRole('option').filter({hasText:'Mode Expert'}).click();
  await verifyRendererForCampaign(page, verified);
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setQuality('safe'));
  // Resize the actual renderer via its existing ResizeObserver, with a square camera.
  await page.addStyleTag({ content: '.viewport-shell { width:1024px!important; height:1024px!important; min-height:1024px!important; flex:none!important; border:0!important; padding:0!important; }' });
  const entries = [];
  const only = process.argv.includes('--first')
    ? EFFECT_LIBRARY.slice(0, 1)
    : onlyIds
      ? EFFECT_LIBRARY.filter((effect) => onlyIds.includes(effect.id))
      : EFFECT_LIBRARY;
  assert.ok(only.length > 0, 'Aucun effet à capturer.');
  if(onlyIds)assert.deepEqual(only.map(effect=>effect.id).toSorted(),onlyIds.toSorted(),'Capture selection must exactly match --only.');
  const untouchedMedia=[];
  if(onlyIds)for(const effect of EFFECT_LIBRARY.filter(effect=>!onlyIds.includes(effect.id))) {
    for(const suffix of['.webp','-atlas.webp']) {
      const path=join(root,'public/effect-library',effect.id+suffix);
      untouchedMedia.push({path,sha256:sha(await readFile(path))});
    }
  }
  for (const effect of only) {
    const recipe = EFFECT_LIBRARY_RECIPES[effect.id];
    // A smoke/preset card intentionally keeps the user's current object.
    // A catalogue shoot must instead start empty, otherwise it inherits the
    // preceding card's torch or logs and no longer represents this recipe.
    const outer=page.getByRole('button',{name:/^Afficher la bibliothèque,/});if(await outer.count())await outer.click();
    const remove=page.locator('.emitter-instance-list').getByRole('button',{name:'Retirer',exact:true});
    while(await remove.count()) {
      const count=await remove.count();await remove.first().click();
      await page.waitForFunction(count=>window.__FLAME_LAB_TEST_API__.getState().emitterScene.emitters.length===count-1,count);
    }
    assert.equal(await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getState().emitterScene.emitters.length),0);
    const reopen = page.getByRole('button', { name: 'Ouvrir la bibliothèque', exact: true });
    if (await reopen.count()) await reopen.click();
    const effects=page.getByRole('radio',{name:'Effets',exact:true});if(await effects.count())await effects.check();
    await page.locator('.volume-fx-card').filter({ hasText: effect.label }).first().click();
    await page.waitForFunction(id => {const api=window.__FLAME_LAB_TEST_API__,s=api.getState();return s.status.phase==='ready'&&!s.sceneBusy
      &&!document.querySelector('.volume-loading-preview')&&api.getRuntimeHealth().activeEmitterSlots===1
      &&(id!=='bougie'||s.emitterScene.emitters.some(e=>e.id==='effect-bougie-v1'));},effect.id,{timeout:120000});
    await page.getByRole('button',{name:'Ouvrir la bibliothèque',exact:true}).waitFor();
    const emitted=await page.evaluate(()=>window.__FLAME_LAB_TEST_API__.getState().emitterScene.emitters);
    assert.equal(emitted.length,1,'One isolated source per catalogue recipe.');
    assert.equal(emitted[0].model.source,EFFECT_RECIPE_FRAMING[effect.id]?.reference?'imported':'ground-flame','Reject an inherited source.');
    await page.evaluate(()=>new Promise(resolve=>{let n=6;const tick=()=>--n?requestAnimationFrame(tick):resolve();requestAnimationFrame(tick);}));
    await page.evaluate((recipe) => {
      const api = window.__FLAME_LAB_TEST_API__;
      api.setVolumeControls({ paused: true, qualityPolicy: 'fixed', adaptiveSimulationQuality: false,
        simulationQuality: 1, simulationSpeed: 1, raySteps: 128, renderScale: 1,
        temporalDenoise: false, showFloorGrid: false, showDomainBounds: false,
        showWorldAxes: false, showEmitterWireframe: false, cameraFollowEmitter: false });
      api.applyVolumeCameraPose({ position: recipe.position, target: recipe.target, fov: recipe.fov, freeFly: false });
    }, recipe);
    await page.waitForFunction(()=>{const h=window.__FLAME_LAB_TEST_API__.getRuntimeHealth();return h.raySteps===128&&h.renderScale===1;},null,{timeout:10000});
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
    for(const key of ['temperature','smokeDensity','surfaceEmissionRate']) {
      assert.equal(emitted[0].settings[key],controls[key],`${effect.id}: source settings must match the captured recipe.`);
    }
    assert.equal(controls.paused,true);assert.equal(controls.qualityPolicy, 'fixed'); assert.equal(controls.raySteps, 128); assert.equal(controls.renderScale, 1);
    assert.equal(bake.sidecar.effectiveQuality.raySteps, 128); assert.equal(bake.sidecar.effectiveQuality.renderScale, 1);
    entries.push({ id: effect.id, label: effect.label, recipe, recipeVersion: 2,
      presetFingerprint: sha(JSON.stringify({ entry: effect, baseConfigSha256 })), baseConfigSha256, controlsFingerprint: sha(bake.sidecar.controlsFingerprint), controls,
      recipeSource: { id: emitted[0].id, kind: emitted[0].model.source, settings: emitted[0].settings,
        selectedPrimitiveIds: emitted[0].model.selectedPrimitiveIds, transform: emitted[0].transform },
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
  let previousSidecar = null;
  if (onlyIds && entries.length !== EFFECT_LIBRARY.length) {
    const previousRaw=await readFile(join(root, 'public/effect-library/sidecar.json'), 'utf8');
    const previous = JSON.parse(previousRaw);previousSidecar=previous;
    await writeFile(join(artifacts,'sidecar-before.json'),previousRaw);
    const byId = new Map(previous.entries.map((entry) => [entry.id, entry]));
    for (const entry of entries) byId.set(entry.id, entry);
    sidecarEntries = EFFECT_LIBRARY.map((effect) => byId.get(effect.id));
    assert.ok(sidecarEntries.every(Boolean), 'Fusion sidecar : un effet manque.');
  }
  if (entries.length === EFFECT_LIBRARY.length) {
    const posters = await Promise.all(entries.map(async (entry) => ({ label: entry.label, image: (await readFile(join(staging, `${entry.id}.webp`))).toString('base64') })));
    const sheet = await page.evaluate(async (posters) => {
      const canvas = document.createElement('canvas'); canvas.width=1024; canvas.height=16+Math.ceil(posters.length/3)*368;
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
  for(const entry of entries)entry.captureBuild=build;
  let sidecar = { method: EFFECT_LIBRARY_PREVIEW_CAPTURE.method, generatedAt: new Date().toISOString(), build,
    captureBuildScope:'Each entry retains its captureBuild; top-level build is the latest capture campaign.',
    ...(bootstrapMediaWarnings.length?{bootstrapMediaWarnings}:{}),
    references: ['https://jangafx.com/software/embergen/download/free-vdb-animations', 'https://docs.jangafx.com/embergen/pages/references/settings.html#thumbnail', 'https://www.sidefx.com/docs/houdini/pyro/lookdev.html'],
    provenance: 'Original Flame Lab engine captures; references inform framing only. No third-party imagery.',
    totalByteLength: sidecarEntries.reduce((sum, e) => sum + e.byteLength + e.atlas.byteLength, 0), entries: sidecarEntries };
  if(previousSidecar) {
    sidecar={...previousSidecar,updatedAt:new Date().toISOString(),latestCaptureBuild:build,
      captureBuildScope:'Original build/receipts retained; newly captured entries have their own captureBuild.',
      ...(bootstrapMediaWarnings.length?{latestCaptureWarnings:bootstrapMediaWarnings}:{}),
      totalByteLength:sidecar.totalByteLength,entries:sidecarEntries};
    assert.deepEqual(sidecar.build,previousSidecar.build,'Preserve the original capture build.');
    for(const previous of previousSidecar.entries.filter(entry=>!onlyIds.includes(entry.id))) {
      assert.deepEqual(sidecar.entries.find(entry=>entry.id===previous.id),previous,'Preserve each unselected capture receipt exactly.');
    }
  }
  await writeFile(join(staging, 'sidecar.json'), JSON.stringify(sidecar, null, 2) + '\n');
  if (!process.argv.includes('--first') && !process.argv.includes('--stage-only')) {
    const out = resolve(root, 'public/effect-library');
    if(onlyIds)assert.deepEqual(entries.map(entry=>entry.id).toSorted(),onlyIds.toSorted(),'Refuse any publication outside --only.');
    for (const entry of entries) for (const suffix of ['.webp', '-atlas.webp']) await copyFile(join(staging, entry.id + suffix), join(out, entry.id + suffix));
    await copyFile(join(staging, 'sidecar.json'), join(out, 'sidecar.json'));
  }
  for(const media of untouchedMedia)assert.equal(sha(await readFile(media.path)),media.sha256,'Unselected media changed.');
  await writeFile(join(artifacts,'untouched-media.json'),JSON.stringify(untouchedMedia,null,2)+'\n');
  console.log(`[photoshoot] artifacts: ${artifacts}`);
} finally {
  await app?.close();
  await rm(userData, { recursive: true, force: true });
}
