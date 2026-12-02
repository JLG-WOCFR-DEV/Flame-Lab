import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { benchUrl, HIDE_UI, VIEWPORT, RECIPES, QUALITY } from '../recipes/config.mjs';
import { installClock } from '../recipes/clock.mjs';
import { PNG, indicators } from '../recipes/analysis.mjs';
import { PARITY_FRAME_KEYS, parityReference } from '../recipes/parity.mjs';

const port = Number(process.argv[2]);
assert.ok(Number.isInteger(port) && port >= 5200 && port <= 65535);
const step9 = process.argv.includes('--step9');
const step7 = process.argv.includes('--step7');
const lockedPose = step9 || step7 || process.argv.includes('--step5') || process.argv.includes('--step6');
const step = step9 ? 'step9' : step7 ? 'step7' : process.argv.includes('--step6') ? 'step6' : lockedPose ? 'step5' : 'step4';
const root = `artifacts/refonte/C141b/${step}/`;
const probePasses = process.argv.includes('--passes');
const probeTick = step7 ? Number(process.env.C141B_PASSES ?? 331) : process.argv.includes('--wet') ? 240 : 121;
if (probePasses) {
  assert.ok(step7 || step === 'step5');
  if (step7) assert.ok(Number.isInteger(probeTick) && probeTick > 286 && probeTick <= 465);
}
const hidePaddle = process.argv.includes('--hide-paddle');
const dir = hidePaddle ? root + 'hidden-paddle/' : root;
assert.ok(!step9 || (!probePasses && !hidePaddle));
mkdirSync(dir, { recursive: true });
let release, browser;
while (!release) {
  try {
    release = await acquireCampaignLock('C141b Brasier ' + step);
  } catch (e) {
    if (!e.message.startsWith('Campagne GPU déjà active')) throw e;
    await new Promise((r) => setTimeout(r, 2000));
  }
}
const nativeRun = (replay) =>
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
        env: {
          ...process.env,
          ...(replay ? { C141B_REPLAY: replay } : {}),
          ...(lockedPose ? { C141B_STEP5: '1', C141B_IMAGE_DIR: step } : {}),
          ...((step9 || step7 || step === 'step6') ? { C141B_RENDER_SCALE: String(QUALITY.renderScale) } : {}),
          C141B_IMAGES: '1',
          FLAME_GPU_LOCK_HELD: '1',
        },
      },
    );
try {
  if (!hidePaddle && !probePasses) nativeRun();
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
  await page.evaluate((freezePose) => {
    const core = window.__FLAME_CORE__;
    if (freezePose) {
      core.stop();
      core.setPaused(true);
    }
    core.configurePaddle('brasier', 'S', true, {
      center: [0.01, 0.9, 0],
      target: [0, 0.9, 0],
      angle: 0.65,
      targetAngle: 0.65,
    });
  }, lockedPose);
  if (step9 || step7 || step === 'step6') {
    const scale = await page.evaluate(() => window.__FLAME_CORE__.volume.params.renderScale);
    assert.equal(scale, QUALITY.renderScale);
  }
  if (hidePaddle) await page.evaluate(() => { window.__FLAME_CORE__.paddle.mesh.visible = false; });
  const camera = JSON.parse(readFileSync(root + 'camera.json'));
  await page.evaluate(installClock, { camera, stepsPerFrame: 1 });
  if (lockedPose) {
    const pose = await page.evaluate(() => window.__FLAME_CORE__.paddle.pose);
    assert.deepEqual(pose.center, [0.01, 0.9, 0]);
    writeFileSync(dir + 'initial-pose.json', JSON.stringify(pose));
  }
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
  const extraTicks = [390, 450];
  const ticks = probePasses ? [...new Set([0, 120, ...(step7 ? [240, 285] : []), probeTick - 1, probeTick])] : step9 ? [0, 120, 240, 285, 330, ...extraTicks, 465] : [0, 120, 240, 285, 330, 465];
  for (const tick of ticks) {
    if (!probePasses && tick > 285) {
      const previous = ticks[ticks.indexOf(tick) - 1];
      for (let step = previous + 1; step <= tick; step++) {
        await page.evaluate((t) => window.__RECIPES__.advance(t / 60), step);
        recovery.push([step, ...(await page.evaluate(probe, cell))]);
      }
    } else if (tick)
      await page.evaluate((t) => window.__RECIPES__.advance(t / 60), tick);
    if (lockedPose && !probePasses) {
      const frame = await page.evaluate(() => window.__FLAME_CORE__.volume.u.frame.value);
      writeFileSync(dir + `jitter-${tick}.json`, JSON.stringify(frame));
    }
    if (tick) {
      let fields = ['scalars', 'velocity'];
      if (lockedPose) fields.push(probePasses ? 'pressure' : 'metal');
      if (step9 && [285, 330, ...extraTicks].includes(tick)) fields.push('pressure');
      if (probePasses && tick === probeTick) fields = ['curl','scalB','scalC','scalars','velB','rhs','pressure','velocity'];
      if (step7 && probePasses) fields.push('metal');
      for (const name of fields) {
        const data = await page.evaluate(async (name) => {
          const core = window.__FLAME_CORE__,
            backend = core.renderer.backend;
          const solver = core.solverForTools;
          const level = solver.pressure[0];
          let field = name === 'pressure' ? level.a : name === 'rhs' ? level.rhs : solver[name];
          if (name === 'metal') {
            core.paddle.mesh.children[0].material.emissiveNode.traverse(node => {
              if (node.isTextureNode && node.value?.isStorageTexture) field = node.value;
            });
          }
          const texture = backend.get(field).texture,
            device = backend.device;
          const { width: w, height: h, depthOrArrayLayers: d } = texture;
          const pitch = w * (texture.format === 'r32float' ? 4 : 8),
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
    if (step9 && extraTicks.includes(tick)) continue;
    if (probePasses && tick === probeTick) break;
    if (probePasses && tick === probeTick - 1 && ![120,240,285].includes(tick)) continue;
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
  if (!probePasses) {
    const nativeRecovery = JSON.parse(
      readFileSync(root + 'native-recovery.json'),
    );
    const events = (trace) =>
      [(r) => r[1] > 0, (r) => r[2] > trace[0][2], (r) => r[1] === 255].map(
        (f) => trace.find(f)?.[0],
      );
    writeFileSync(
      dir + 'recovery.json',
      JSON.stringify({
        native: events(nativeRecovery),
        tsl: events(recovery),
        recovery,
      }),
    );
    assert.ok(events(recovery).every(Number.isInteger));
    assert.deepEqual(events(recovery), events(nativeRecovery));
    const swapped = outside(
      rows.at(-1).reference,
      rows.find((r) => r.tick === 285).reference,
    );
    let report = { rows, swapped, temperatures, beds };
    if (step9) {
      await browser.close();
      browser = undefined;
      const final = rows.at(-1);
      const free465 = { tick: 465, protocol: 'libre', actual: final.actual, reference: final.reference };
      const measure = (mode) => {
        const image = new PNG(VIEWPORT);
        image.data = readFileSync(dir + `native-${mode}-465.rgba`);
        writeFileSync(dir + `native-${mode}-465.png`, PNG.sync.write(image));
        const actual = indicators(image, backgrounds[0], 'brasier', RECIPES.brasier);
        return { actual, outside: outside(actual, final.reference) };
      };
      for (const row of rows) row.protocol = 'libre';
      nativeRun('recalibrated');
      Object.assign(final, measure('recalibrated'), {
        protocol: 'recalé tous les 60 pas',
        reinjections: [330, 390, 450],
      });
      nativeRun('wrong-step');
      nativeRun('without-metal');
      const controls = {
        swapped: outside(final.actual, rows.find(({ tick }) => tick === 285).reference),
        hiddenPaddle: measure('hidden-paddle'),
        wrongStep: measure('wrong-step'),
        withoutMetal: measure('without-metal'),
      };
      report = { rows, free465, controls, temperatures, beds };
    }
    writeFileSync(
      dir + 'image-comparison.json',
      JSON.stringify(report, null, 2),
    );
    for (const [i, tick] of [120, 240, 285, 330, 465].entries())
      assert.deepEqual(beds[i], records.find((r) => r.tick === tick).bed);
    assert.ok(temperatures[1] > temperatures[0]);
    if (step9) {
      assert.ok(report.controls.swapped.length, 'Permutation des pas');
      assert.ok(report.controls.hiddenPaddle.outside.length, 'Palette masquée');
      assert.ok(report.controls.wrongStep.outside.length, 'Réinjection du pas 285 au pas 450');
      assert.ok(report.controls.withoutMetal.outside.length, 'Réinjection sans températures du métal');
    } else assert.ok(swapped.length);
    if ((step7 || step === 'step6') && !hidePaddle) {
      for (const row of rows.filter(({ tick }) => tick === 240 || tick === 285)) {
        assert.deepEqual(row.outside, [], 'Composition du volume pendant l’arrosage au pas ' + row.tick);
        assert.equal(row.actual.blueArea, row.reference.blueArea);
      }
    }
    assert.ok(rows.every((r) => !r.outside.length));
  }
} finally {
  await browser?.close();
  release();
}
