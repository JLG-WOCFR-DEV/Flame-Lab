// Portly supplies the server. GPU copies belong to this stopped-clock diagnostic.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { tolerateLockProbes } from '../recipes/lock.mjs';
import { RECIPES, VIEWPORT } from '../recipes/config.mjs';

const port = Number(process.argv[2]);
assert.ok(Number.isInteger(port) && port >= 5200);
const out = 'artifacts/refonte/C138/tsl';
await mkdir(out, { recursive: true });
tolerateLockProbes();
let release, browser;
while (!release) {
  try { release = await acquireCampaignLock('C138 décor'); }
  catch (error) {
    if (!error.message.startsWith('Campagne GPU déjà active')) throw error;
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
}
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  for (const id of ['bois', 'piece', 'brasier']) {
    const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    try {
      const recipe = id === 'piece' ? 'bois' : id;
      await page.goto(`http://127.0.0.1:${port}/?tier=M&preset=${recipe}${id === 'piece' ? '&scene=piece' : ''}`);
      await page.waitForFunction(decor => window.__FLAME_CORE__?.isRunning &&
        document.querySelector('.studio')?.dataset.phase === 'ready' &&
        (!decor || window.__FLAME_CORE__.extraProps?.children.length > 0), id === 'piece', { timeout: 240000 });
      await page.addStyleTag({ content: 'body * {visibility:hidden!important} canvas#flame-viewport {visibility:visible!important}' });
      const meta = await page.evaluate(async ({ id, camera }) => {
        const c = window.__FLAME_CORE__;
        c.stop(); c.start = () => {};
        c.setRenderProfile('balanced');
        c.setRenderParams({ raySteps: 96, renderScale: 0.5 });
        c.setFramingOffset(0);
        if (id !== 'piece') c.setCameraPose(camera);
        c.resetSimulation();
        for (let i = 0; i < 120; i++) {
          c.stepSimulation(); c.renderFrame();
          if (i % 8 === 7) await c.renderer.backend.device.queue.onSubmittedWorkDone();
        }
        const { snapshotProps } = await import('/src/core/wasm/props.ts');
        return { id, recipe: c.presetId, time: c.solver.simulationTime, pose: c.getCameraPose(),
          grid: c.solver.grid, params: c.renderParams, pressure: c.solver.pressureCycles,
          size: [c.canvas.width, c.canvas.height], profile: c.renderProfile, gain: c.fireField.intensity,
          props: snapshotProps([c.floorMesh, c.propGroup, c.extraProps]), engine: c instanceof (await import('/src/core/FlameCore.ts')).FlameCore ? 'tsl' : c.engineId };
      }, { id, camera: RECIPES[recipe].camera });
      assert.deepEqual(meta.size, [1280, 900]);
      assert.equal(meta.engine, 'tsl');
      assert.ok(Math.abs(meta.time - 2) < 1e-8 && meta.pressure === 1);
      const dir = join(out, id);
      await mkdir(dir, { recursive: true });
      for (const mode of ['point', 'field']) {
        await page.evaluate(async mode => {
          const c = window.__FLAME_CORE__;
          c.setFireLightModel(mode);
          c.volume.invalidateDecorLight();
          for (let i=0; i<12; i++) c.renderFrame();
          await c.renderer.backend.device.queue.onSubmittedWorkDone();
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          if (c.fireLightModel !== mode) throw Error('Modèle inattendu');
        }, mode);
        await page.screenshot({path:join(dir, mode+'.png')});
      }
      // Exchange exactly the same fine fields with Rust, including the voxelised room.
      // Compare to real C125 stage outputs without simulating the browser on the native side.
      for (const name of ['scalars','solidMask','emission','clusterPower','clusterCentre','lightList','irradiance','direction']) {
        const encoded = await page.evaluate(async name => {
          const c = window.__FLAME_CORE__, backend = c.renderer.backend, device = backend.device;
          const texture = backend.get(c.solver[name] ?? c.volume.decorLight[name]).texture;
          const {width:w, height:h, depthOrArrayLayers:d, format} = texture;
          if (!['r8unorm','rgba16float'].includes(format)) throw Error('Format inconnu '+format);
          const tight=w*(format==='r8unorm'?1:8), row=Math.ceil(tight/256)*256;
          const dest=device.createBuffer({size:row*h*d,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
          const enc=device.createCommandEncoder();
          enc.copyTextureToBuffer({texture},{buffer:dest,bytesPerRow:row,rowsPerImage:h},{width:w,height:h,depthOrArrayLayers:d});
          device.queue.submit([enc.finish()]);
          await dest.mapAsync(GPUMapMode.READ);
          const bytes=new Uint8Array(dest.getMappedRange()), compact=new Uint8Array(tight*h*d);
          for(let y=0;y<h*d;y++) compact.set(bytes.subarray(y*row,y*row+tight),y*tight);
          dest.unmap(); dest.destroy();
          return compact.toBase64();
        },name);
        await writeFile(join(dir,name+'.bin'),Buffer.from(encoded,'base64'));
      }
      assert.deepEqual(errors,[]);
      await writeFile(join(dir,'state.json'),JSON.stringify({...meta, browser:browser.version()}));
      console.log(id,meta.props.length+' meshes',meta.grid.dims,meta.gain);
    } finally { await page.close(); }
  }
} finally { await browser?.close(); release(); }
