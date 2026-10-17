#!/usr/bin/env node
/** Explicit visual evidence, kept separate from performance measurements. */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from 'playwright';
import { verifyCurrentDesktopBuild, verifyRendererForCampaign, finishCampaignBuildVerification } from './build-provenance/preflight.mjs';
const root = process.cwd();
const verified = await verifyCurrentDesktopBuild(root);
const out = join(root, 'artifacts/quality-2026-09-19/visual', verified.identity.buildId.slice(0,16));
await mkdir(out, { recursive: true });
const userData = await mkdtemp(join(tmpdir(), 'flame-visual-'));
let app;
try {
  app = await electron.launch({ args: ['.', '--entry=legacy.html', '--force-device-scale-factor=1'], cwd: root,
    env: { ...process.env, FLAME_LAB_VALIDATION_USER_DATA_DIR: userData } });
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280,900));
  const errors = []; page.on('pageerror', (error) => errors.push(error.message));
  await page.waitForFunction(() => !!window.__FLAME_LAB_TEST_API__);
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.waitUntilReady(120000));
  await verifyRendererForCampaign(page, verified);
  const skip = page.getByRole('button', { name: 'Passer', exact: true });
  if (await skip.count()) await skip.click();
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setQuality('safe'));
  async function preset(name) {
    const reopen = page.getByRole('button', { name: 'Ouvrir la bibliothèque', exact: true });
    if (await reopen.count()) await reopen.click();
    await page.locator('.volume-fx-card').filter({ hasText: name }).first().click();
    await page.evaluate(() => {
      const api = window.__FLAME_LAB_TEST_API__;
      api.setVolumeControls({ paused:false, qualityPolicy:'fixed', raySteps:64, renderScale:1,
        showFloorGrid:false, showDomainBounds:false, showEmitterWireframe:false, showWorldAxes:false });
      api.applyVolumeCameraPose({ position:[4,3.5,8],target:[0,2,0],fov:38,freeFly:false });
    });
    await page.getByRole('button', { name: 'Réinitialiser la simulation' }).click();
    await page.waitForTimeout(4500);
  }
  async function capture(name, count = 24) {
    const directory = join(out,name); await mkdir(directory,{recursive:true});
    const frames = [];
    const clip = await page.locator('canvas.flame-canvas').boundingBox();
    const rect = Object.fromEntries(Object.entries(clip).map(([k,v]) => [k,Math.round(v)]));
    const started = Date.now();
    for (let i=0; i<count; i++) {
      const image = await app.evaluate(async ({ BrowserWindow }, rect) => (await BrowserWindow.getAllWindows()[0].capturePage(rect)).toPNG().toString('base64'),rect);
      const file = `${String(i).padStart(2,'0')}.png`;
      await writeFile(join(directory,file),Buffer.from(image,'base64'));
      frames.push({ file, wallTimeMs:Date.now()-started, simulatedSeconds:await page.evaluate(() => window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds) });
      await page.waitForTimeout(125);
    }
    const health = await page.evaluate(() => window.__FLAME_LAB_TEST_API__.getRuntimeHealth());
    assert.equal(health.deviceLost,false);
    console.log(`[visual] ${name}: ${frames.length} frames, ${Date.now()-started}ms`);
    return { name, frames, health };
  }
  const sequences = [];
  await preset('Torche'); sequences.push(await capture('ground-fire'));
  const more = page.locator('.volume-layers__more'); await more.evaluate((node) => { node.open=true; });
  await more.getByRole('button',{name:'Cube',exact:true}).click();
  await page.waitForFunction(() => window.__FLAME_LAB_TEST_API__.getRuntimeHealth().activeEmitterSlots === 2);
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setEmitterWorldTransform({position:[0,1,0]}));
  await page.waitForTimeout(3500); sequences.push(await capture('burning-object'));
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:true}));
  for (const [name,z] of [['object-front',2],['object-behind',-2]]) {
    await page.evaluate((z) => window.__FLAME_LAB_TEST_API__.setEmitterWorldTransform({position:[0,1,z]}),z);
    await page.waitForTimeout(650);
    sequences.push({...await capture(name,1), objectPosition:[0,1,z]});
  }
  await page.evaluate(() => {
    window.__FLAME_LAB_TEST_API__.setEmitterWorldTransform({position:[0,1,0]});
    window.__FLAME_LAB_TEST_API__.setVolumeControls({paused:false});
  });
  await page.evaluate(async () => {
    const api = window.__FLAME_LAB_TEST_API__; await api.prepareInteractiveMaterials();
    api.queueInteractionStroke({schemaVersion:1,id:'visual-jet',kind:'flamethrower',
      startedAtSimulationTime:api.getRuntimeHealth().simulatedSeconds,radius:.3,amountPerSecond:1,seed:731,
      points:[{x:-2,y:1.2,z:0}],direction:{x:1,y:0,z:0},streamLength:4,sustain:true});
  });
  await page.waitForTimeout(1500); sequences.push(await capture('jet'));
  await page.evaluate(() => window.__FLAME_LAB_TEST_API__.releaseInteractionSustain());
  await preset('Fumée froide'); sequences.push(await capture('smoke'));
  const build = await finishCampaignBuildVerification(root,page,verified);
  assert.deepEqual(errors,[]);
  await writeFile(join(out,'report.json'),JSON.stringify({build,sequences,
    method:'explicit-native-window-sequences-v1',
    timing:'24 compositor frames per case, target spacing 125ms plus capture cost; actual wall/simulated timestamps retained. Not a performance measurement or a deterministic bake.',
    review:'Ground, object, jet and smoke. Visual review required for banding/flicker; not an automatic image-quality pass.'},null,2));
  console.log(out);
} finally { await app?.close(); await rm(userData,{recursive:true,force:true}); }
