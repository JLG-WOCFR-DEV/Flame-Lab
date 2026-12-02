import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { benchUrl, HIDE_UI, VIEWPORT, RECIPES } from '../recipes/config.mjs';
import { installClock } from '../recipes/clock.mjs';
import { PNG, indicators } from '../recipes/analysis.mjs';
import { PARITY_FRAME_KEYS, parityReference } from '../recipes/parity.mjs';

const port = Number(process.argv[2]);
assert.ok(Number.isInteger(port) && port >= 5200 && port <= 65535);
const root = 'artifacts/refonte/C141b/step4/';
const hidePaddle = process.argv.includes('--hide-paddle');
const dir = hidePaddle ? root + 'hidden-paddle/' : root;
mkdirSync(dir, { recursive: true });
let release, browser;
while (!release) {
  try {
    release = await acquireCampaignLock('C141b4 Brasier');
  } catch (e) {
    if (!e.message.startsWith('Campagne GPU déjà active')) throw e;
    await new Promise((r) => setTimeout(r, 2000));
  }
}
try {
  if (!hidePaddle)
    execFileSync(
      'cargo',
      [
        'test',
        '-p',
        'flame-core',
        '--lib',
        'paddle_water_bellows',
        '--',
        '--ignored',
      ],
      {
        stdio: 'inherit',
        env: { ...process.env, C141B_IMAGES: '1', FLAME_GPU_LOCK_HELD: '1' },
      },
    );
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
  });
  const page = await browser.newPage({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
  });
  const url = new URL(benchUrl(port, 'brasier', 'tsl'));
  url.searchParams.set('tier', 'S');
  await page.goto(url.href);
  await page.waitForFunction(
    () => window.__FLAME_CORE__?.isRunning && window.__FLAME_TRACE__,
    null,
    { timeout: 120000 },
  );
  await page.addStyleTag({ content: HIDE_UI });
  await page.evaluate(() =>
    window.__FLAME_CORE__.configurePaddle('brasier', 'S', true, {
      center: [0.01, 0.9, 0],
      target: [0, 0.9, 0],
      angle: 0.65,
      targetAngle: 0.65,
    }),
  );
  const camera = JSON.parse(readFileSync(root + 'camera.json'));
  await page.evaluate(installClock, { camera, stepsPerFrame: 1 });
  if (hidePaddle)
    await page.evaluate(() => {
      window.__FLAME_CORE__.paddle.mesh.visible = false;
      window.__FLAME_CORE__.renderFrame();
    });
  const observed = await page.evaluate(() =>
    window.__FLAME_CORE__.getCameraPose(),
  );
  for (const key of ['position', 'target'])
    assert.deepEqual(
      observed[key].map(Math.fround),
      camera[key].map(Math.fround),
    );
  const records = JSON.parse(
    readFileSync('crates/flame-core/tests/fixtures/c141b-bellows.json'),
  );
  const cell = records.find((r) => r.tick === 285).bed.indexOf(0);
  const temperatures = [],
    beds = [];
  let backgrounds;
  const rows = [];
  const outside = (a, b) =>
    PARITY_FRAME_KEYS.filter((k) =>
      a[k] === null || b[k] === null
        ? a[k] !== b[k]
        : Math.abs(a[k] - b[k]) >
          parityReference({ centre: b[k] }, k).allowance,
    );
  const probe = async (cell) => {
    const core = window.__FLAME_CORE__,
      solver = core.solverForTools,
      backend = core.renderer.backend;
    const texture = backend.get(solver.scalars).texture,
      device = backend.device;
    const coord = (axis, i) =>
      Math.floor(
        (((i + 0.5) / 8 - 1) * 0.45 + solver.grid.worldSize[axis] / 2) /
          solver.grid.cellSize,
      );
    const buffer = device.createBuffer({
      size: 256,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const enc = device.createCommandEncoder();
    enc.copyTextureToBuffer(
      {
        texture,
        origin: [coord(0, cell % 16), 0, coord(2, Math.floor(cell / 16))],
      },
      { buffer, bytesPerRow: 256 },
      [1, 1, 1],
    );
    device.queue.submit([enc.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const t = new DataView(buffer.getMappedRange()).getFloat16(2, true);
    buffer.unmap();
    buffer.destroy();
    return [core.wetFuel.bed[cell], t];
  };
  const recovery = [];
  for (const tick of [0, 120, 240, 285, 330, 465]) {
    if (tick > 285) {
      const previous = tick === 330 ? 285 : 330;
      for (let step = previous + 1; step <= tick; step++) {
        await page.evaluate((t) => window.__RECIPES__.advance(t / 60), step);
        recovery.push([step, ...(await page.evaluate(probe, cell))]);
      }
    } else if (tick)
      await page.evaluate((t) => window.__RECIPES__.advance(t / 60), tick);
    if (tick) {
      for (const name of ['scalars', 'velocity']) {
        const data = await page.evaluate(async (name) => {
          const core = window.__FLAME_CORE__,
            backend = core.renderer.backend;
          const texture = backend.get(core.solverForTools[name]).texture,
            device = backend.device;
          const { width: w, height: h, depthOrArrayLayers: d } = texture;
          const pitch = w * 8,
            row = Math.ceil(pitch / 256) * 256;
          const buffer = device.createBuffer({
            size: row * h * d,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
          });
          const enc = device.createCommandEncoder();
          enc.copyTextureToBuffer(
            { texture },
            { buffer, bytesPerRow: row, rowsPerImage: h },
            [w, h, d],
          );
          device.queue.submit([enc.finish()]);
          await buffer.mapAsync(GPUMapMode.READ);
          const bytes = new Uint8Array(buffer.getMappedRange()),
            chunks = [];
          for (let i = 0; i < h * d; i++)
            chunks.push(
              String.fromCharCode(...bytes.subarray(i * row, i * row + pitch)),
            );
          buffer.unmap();
          buffer.destroy();
          return btoa(chunks.join(''));
        }, name);
        writeFileSync(
          dir + 'tsl-' + name + '-' + tick + '.bin',
          Buffer.from(data, 'base64'),
        );
      }
    }
    if (tick)
      beds.push(
        await page.evaluate(() =>
          Array.from(
            window.__FLAME_CORE__.wetFuel?.bed ?? new Uint8Array(256).fill(255),
          ),
        ),
      );
    if (tick === 285)
      recovery.push([tick, ...(await page.evaluate(probe, cell))]);
    if ([285, 465].includes(tick)) temperatures.push(recovery.at(-1)[2]);
    const tsl = PNG.sync.read(
      await page.screenshot({ path: dir + 'tsl-' + tick + '.png' }),
    );
    const native = new PNG(VIEWPORT);
    native.data = readFileSync(root + 'native-' + tick + '.rgba');
    writeFileSync(dir + 'native-' + tick + '.png', PNG.sync.write(native));
    if (!tick) backgrounds = [native, tsl];
    else {
      const [actual, reference] = [native, tsl].map((im, i) =>
        indicators(im, backgrounds[i], 'brasier', RECIPES.brasier),
      );
      rows.push({
        tick,
        actual,
        reference,
        outside: outside(actual, reference),
      });
    }
    if ([120, 240, 285].includes(tick))
      await page.evaluate(
        (t) =>
          window.__FLAME_CORE__.setToolInput(
            t === 240
              ? null
              : {
                  tool: t === 120 ? 'eau' : 'souffle',
                  active: true,
                  point: t === 120 ? [0, 0.9, 0] : [-0.45, 0.02, 0],
                  cameraForward: [0, 0, -1],
                },
          ),
        tick,
      );
  }
  const nativeRecovery = JSON.parse(
    readFileSync(root + 'native-recovery.json'),
  );
  const events = (trace) =>
    [(r) => r[1] > 0, (r) => r[2] > trace[0][2], (r) => r[1] === 255].map(
      (f) => trace.find(f)?.[0],
    );
  const order = (trace) =>
    events(trace)
      .map((tick, event) => ({ tick, event }))
      .sort((a, b) => a.tick - b.tick)
      .map((e) => e.event);
  writeFileSync(
    dir + 'recovery.json',
    JSON.stringify({
      native: events(nativeRecovery),
      tsl: events(recovery),
      recovery,
    }),
  );
  assert.deepEqual(order(recovery), order(nativeRecovery));
  const swapped = outside(
    rows.at(-1).actual,
    rows.find((r) => r.tick === 285).reference,
  );
  writeFileSync(
    dir + 'image-comparison.json',
    JSON.stringify({ rows, swapped, temperatures, beds }, null, 2),
  );
  for (const [i, tick] of [120, 240, 285, 330, 465].entries())
    assert.deepEqual(beds[i], records.find((r) => r.tick === tick).bed);
  assert.ok(temperatures[1] > temperatures[0]);
  assert.ok(swapped.length);
  assert.ok(rows.every((r) => !r.outside.length));
} finally {
  await browser?.close();
  release();
}
