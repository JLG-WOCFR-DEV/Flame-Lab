// Portly supplies the URL. Stop the studio loop before every explicit export.
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { waitForCampaignLock } from './render-budget-analysis.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { acquireCampaignLock } from './flame-server-guard.mjs';

const root = new URL('../../artifacts/refonte/C139/', import.meta.url);
const base = 'http://127.0.0.1:5339';
await mkdir(root, { recursive: true });
const release = await waitForCampaignLock(() => acquireCampaignLock('C139 Bois Détaillé'), {
  timeoutMs: 1800000,
  pollMs: 2000,
});
let browser,
  serverOwned = false;
const portly = (...args) => JSON.parse(execFileSync('portly', [...args, '--json'], { encoding: 'utf8' }));
try {
  const checkout = resolve(import.meta.dirname, '../..');
  const project = portly('status').projects.find((p) => p.name === 'Flame C139');
  if (project) assert.equal(project.root, checkout, 'Le projet Portly appartient à un autre worktree');
  else portly('add-project', '--name', 'Flame C139', '--path', checkout);
  const server = project?.servers.find((s) => s.name === 'recipes');
  if (server) {
    assert.equal(server.port, 5339);
    assert.equal(server.command, 'node scripts/recipes/serve.mjs C139');
  } else {
    portly(
      'add-server',
      '--project',
      'Flame C139',
      '--name',
      'recipes',
      '--command',
      'node scripts/recipes/serve.mjs C139',
      '--port',
      '5339',
    );
  }
  serverOwned = true;
  if (server?.state !== 'running') portly('start', 'Flame C139/recipes');
  for (let i = 0; i < 60; i++) {
    if (
      await fetch(base).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
  });
  const page = await browser.newPage({ viewport: { width: 768, height: 512 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.route(base + '/seed', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<title>C139</title>' }),
  );
  await page.goto(base + '/seed');
  await page.evaluate(async () =>
    (await import('/src/app/studioProfiles.ts')).saveStudioProfile('detailed', location.href),
  );
  await page.goto(base + '/?tier=M&preset=bois');
  await page.waitForFunction(
    () => window.__FLAME_CORE__?.isRunning && document.querySelector('.studio')?.dataset.phase === 'ready',
    null,
    { timeout: 180000 },
  );
  await page.addStyleTag({
    content: 'body * {visibility:hidden!important} canvas#flame-viewport {visibility:visible!important}',
  });
  await page.evaluate(async () => {
    const core = window.__FLAME_CORE__,
      v = core.volume,
      backend = core.renderer.backend,
      device = backend.device;
    core.stop();
    core.start = () => {};
    core.setFramingOffset(0);
    core.setRenderProfile('detailed');
    core.resetSimulation();
    core.setRenderParams({ bloomStrength: 0, temporalBlend: 0 });
    core.embers.mesh.visible = false;
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const fixed = async () => {
      await frame();
      v.jitterFrozen = true;
      v.render(core.solver.simulationTime);
      await frame();
    };
    const encode = (bytes) => {
      let text = '';
      for (let i = 0; i < bytes.length; i += 32768)
        text += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return btoa(text);
    };
    const read = async (texture) => {
      const t = backend.get(texture).texture;
      const { width: w, height: h, depthOrArrayLayers: d } = t;
      if (t.format !== 'rgba16float') throw Error('Format HDR inattendu ' + t.format);
      const stride = Math.ceil((w * 8) / 256) * 256;
      const buffer = device.createBuffer({
        size: stride * h * d,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      });
      const encoder = device.createCommandEncoder();
      encoder.copyTextureToBuffer({ texture: t }, { buffer, bytesPerRow: stride, rowsPerImage: h }, [
        w,
        h,
        d,
      ]);
      device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);
      const raw = new Uint8Array(buffer.getMappedRange()),
        tight = new Uint8Array(w * h * d * 8);
      for (let i = 0; i < h * d; i++) tight.set(raw.subarray(i * stride, i * stride + w * 8), i * w * 8);
      buffer.unmap();
      buffer.destroy();
      return encode(tight);
    };
    const depth = async () => {
      const t = backend.get(v.scenePass.getTextureNode('depth').value).texture;
      const n = t.width * t.height * 4;
      const storage = device.createBuffer({
        size: n,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
      });
      const copy = device.createBuffer({ size: n, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const module = device.createShaderModule({
        code: `
        @group(0) @binding(0) var z:texture_depth_2d;
        @group(0) @binding(1) var<storage,read_write> out:array<f32>;
        @compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id:vec3u) {
          let d=textureDimensions(z); if all(id.xy<d) { out[id.y*d.x+id.x]=textureLoad(z,vec2i(id.xy),0); }
        }`,
      });
      const pipeline = device.createComputePipeline({ layout: 'auto', compute: { module } });
      const group = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: t.createView() },
          { binding: 1, resource: { buffer: storage } },
        ],
      });
      const encoder = device.createCommandEncoder(),
        pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(Math.ceil(t.width / 8), Math.ceil(t.height / 8));
      pass.end();
      encoder.copyBufferToBuffer(storage, 0, copy, 0, n);
      device.queue.submit([encoder.finish()]);
      await copy.mapAsync(GPUMapMode.READ);
      const result = encode(new Uint8Array(copy.getMappedRange()));
      copy.unmap();
      copy.destroy();
      storage.destroy();
      return result;
    };
    window.c139 = { fixed, read, depth };
    for (let i = 0; i < 240; i++) {
      core.stepSimulation();
      if (i % 8 === 7) await device.queue.onSubmittedWorkDone();
    }
  });
  const started = new Date().toISOString();
  for (let i = 0; i < 4; i++) {
    await page.evaluate(async () => {
      const core = window.__FLAME_CORE__;
      core.stepSimulation();
      core.setHeatHazeMode(null);
      await window.c139.fixed();
    });
    const data = await page.evaluate(async () => {
      const c = window.__FLAME_CORE__,
        v = c.volume,
        { read, depth } = window.c139;
      const camera = c.camera,
        b = c.solver.bounds,
        floor = c.floorMesh;
      return {
        meta: {
          engine: c.constructor.name,
          profile: c.renderProfile,
          gain: c.heatHazeGain,
          time: c.solver.simulationTime,
          pose: c.getCameraPose(),
          size: [c.canvas.width, c.canvas.height],
          dims: c.solver.grid.dims,
          cellSize: c.solver.grid.cellSize,
          boxMin: b.min.toArray(),
          boxSize: b.size.toArray(),
          renderScale: v.params.renderScale,
          scene: {
            near: camera.near,
            far: camera.far,
            floorVisible: floor.visible,
            floorY: floor.getWorldPosition(camera.position.clone()).y,
            floorRadius:
              floor.geometry.parameters.radius * Math.cos(Math.PI / floor.geometry.parameters.segments),
          },
          camera: { world: camera.matrixWorld.toArray(), projection: camera.projectionMatrix.toArray() },
        },
        scalars: await read(c.solver.scalars),
        field: await read(v.heatHazeField.pass.renderTarget.texture),
        volume: await read(v.volumePass.renderTarget.texture),
        color: await read(v.scenePass.renderTarget.texture),
        depth: await depth(),
      };
    });
    assert.equal(data.meta.engine, 'FlameCore');
    assert.equal(data.meta.profile, 'detailed');
    assert.equal(data.meta.gain, 2);
    const dir = new URL('frame-' + i + '/', root);
    await mkdir(dir, { recursive: true });
    await writeFile(new URL('meta.json', dir), JSON.stringify(data.meta, null, 2));
    for (const [key, val] of Object.entries(data))
      if (key !== 'meta') await writeFile(new URL(key + '.bin', dir), Buffer.from(val, 'base64'));
    const canvas = page.locator('canvas#flame-viewport');
    await writeFile(new URL('on.png', dir), await canvas.screenshot({ animations: 'allow' }));
    const debug = await page.evaluate(async () => {
      const h = window.__FLAME_CORE__.volume.heatHazeField;
      h.debug.value = 1;
      await window.c139.fixed();
      const data = await window.c139.read(h.pass.renderTarget.texture);
      h.debug.value = 0;
      return data;
    });
    await writeFile(new URL('march.bin', dir), Buffer.from(debug, 'base64'));
    await page.evaluate(async () => {
      window.__FLAME_CORE__.setHeatHazeMode('off');
      await window.c139.fixed();
    });
    await writeFile(new URL('off.png', dir), await canvas.screenshot({ animations: 'allow' }));
    console.log('TSL', i, data.meta.size, data.meta.time);
  }
  await writeFile(
    new URL('capture.json', root),
    JSON.stringify({ started, ended: new Date().toISOString(), browser: browser.version(), errors }, null, 2),
  );
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  try {
    if (serverOwned) portly('stop', 'Flame C139/recipes');
  } finally {
    release();
  }
}
