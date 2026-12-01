// C126: what the heat haze does to the image, measured. Headless Chrome on the real GPU, the
// normal studio entry (index.html), grid M. Bench only: nothing here ships.
//
// As in C125, every scene replays fixed simulated steps: the frame loop is stopped, the quality is
// held at the profile ceiling, the script drives the core's own step and one-shot render. At each
// shot the field is FROZEN and the same field is looked at without and with the haze:
//   - 24 consecutive ordinary images each way (jitter and temporal history running, as on screen):
//     the mean difference between consecutive images says whether the haze adds flicker of its own;
//   - one deterministic pair (jitter frozen, no history): their difference is the haze alone;
//   - the deviation target copied back ONCE (explicit bench readback, outside any frame) and turned
//     into the displacement of the lookup in pixels by the CPU mirror (hazeOffset): maximum, mean,
//     95th percentile and coverage. This is the displacement before the depth guards.
// On the calm shots the simulation then advances 24 steps, one image each, and the deviation target
// is copied back at every step: how fast the displacement itself changes from an image to the next.
//
//   node scripts/refonte/c126-heat-haze-browser.mjs --port <Portly> --out <dossier>
//     [--scenes bois,brasier,piece,bougie] [--profile detailed]
//   node scripts/refonte/c126-heat-haze-browser.mjs --sheet <dossier> [--sheet-out <png>]   (no GPU: lays the captures out)
//   node scripts/refonte/c126-heat-haze-browser.mjs --port <Portly> --out <dossier> --toggles 40   (haze off and on again: time and resources)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { PNG } from '../recipes/analysis.mjs';
import { tolerateLockProbes } from '../recipes/lock.mjs';
import { hazeOffset, hazePixels } from '../../src/core/render/heatHaze.ts';

const VIEWPORT = { width: 1280, height: 900 };
const HIDE_UI = 'body * { visibility: hidden !important; } canvas#flame-viewport { visibility: visible !important; }';
export const SERIES = 24;
/** Displacement (px) above which a pixel of the deviation target counts as hazed. */
export const HAZED_PIXELS = 0.05;

const WATER = { tool: 'eau', active: true, point: [0, 0.35, 0] };
/** `shots` run in order on one page; each advances the simulation by `steps` fixed steps with the given inputs. */
export const SCENES = {
  bois: {
    label: 'Feu de bois', url: '/?tier=M&preset=bois',
    shots: [
      { name: 'calme', label: 'calme', steps: 480, moving: true },
      { name: 'rafale', label: 'sous rafale (4 m/s² vers la droite)', steps: 150, flow: { wind: [4, 0, 0] } },
      { name: 'accalmie', steps: 240, flow: { wind: [0, 0, 0] }, capture: false },
      { name: 'arrosage', label: 'sous arrosage (0,5 s)', steps: 30, tool: { ...WATER, cameraForward: [-0.6, -0.1, -0.79] } },
      // The same watering held: the fire goes out, and the haze with the heat that is left.
      { name: 'eteint', label: 'après 3 s d’arrosage', steps: 150, tool: { ...WATER, cameraForward: [-0.6, -0.1, -0.79] } },
    ],
  },
  brasier: {
    label: 'Brasier', url: '/?tier=M&preset=brasier',
    shots: [
      { name: 'calme', label: 'calme', steps: 480, moving: true },
      { name: 'rafale', label: 'sous rafale (4 m/s² vers la droite)', steps: 150, flow: { wind: [4, 0, 0] } },
      { name: 'accalmie', steps: 240, flow: { wind: [0, 0, 0] }, capture: false },
      { name: 'arrosage', label: 'sous arrosage (0,5 s)', steps: 30, tool: { ...WATER, point: [0, 0.5, 0], cameraForward: [-0.6, -0.1, -0.79] } },
    ],
  },
  piece: {
    label: 'Pièce avec cheminée', url: '/?scene=piece&preset=bois&tier=M', decor: true,
    shots: [
      { name: 'calme', label: 'calme', steps: 480, moving: true },
      { name: 'rafale', label: 'sous rafale (2 m/s² vers la droite)', steps: 120, flow: { wind: [2, 0, 0] } },
      { name: 'accalmie', steps: 240, flow: { wind: [0, 0, 0] }, capture: false },
      { name: 'arrosage', label: 'sous arrosage (0,5 s)', steps: 30, tool: { ...WATER, cameraForward: [-0.2, -0.2, -0.96] } },
      { name: 'eteint', label: 'après 3 s d’arrosage', steps: 150, tool: { ...WATER, cameraForward: [-0.2, -0.2, -0.96] } },
    ],
  },
  bougie: {
    label: 'Bougie sur table', url: '/?scene=bougie&preset=bougie&tier=M', decor: true,
    shots: [
      { name: 'calme', label: 'calme', steps: 300, moving: true },
      { name: 'souffle', label: 'sous un souffle (0,25 m/s²)', steps: 60, flow: { wind: [0.25, 0, 0] } },
    ],
  },
};

/** Page side (serialized): stop the loop, hold the quality, expose the stepping driver and the bench readback. */
async function installDriver() {
  const core = window.__FLAME_CORE__;
  core.stop();
  core.start = () => {};
  core.setFramingOffset(0);
  core.setRenderProfile(core.renderProfile); // quality back at the profile ceiling
  const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  core.resetSimulation();
  const half = (h) => { const s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 31, f = h & 1023;
    return e === 0 ? s * 2 ** -14 * (f / 1024) : e === 31 ? (f ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + f / 1024); };
  window.__C126__ = {
    async advance(steps) {
      for (let i = 0; i < steps; i += 1) { core.stepSimulation(); core.renderFrame(); await frame(); }
      await frame();
      return { simulationTime: core.solverForTools.simulationTime, quality: { raySteps: core.quality.raySteps, renderScale: core.quality.renderScale,
        detailOctaves: core.quality.detailOctaves }, hidden: document.hidden };
    },
    /** The haze forced off, or given back to the profile; `settle` ordinary images of the frozen field. */
    async mode(off, settle) {
      core.setHeatHazeMode(off ? 'off' : null);
      for (let k = 0; k < settle; k += 1) { core.renderFrame(); await frame(); }
      await frame();
      return core.heatHazeGain;
    },
    /** One more ordinary image of the frozen field. */
    async image() { core.renderFrame(); await frame(); await frame(); },
    /** One image without jitter or history: the same pixels each time for the same field and mode. */
    async fixed(off) {
      core.setHeatHazeMode(off ? 'off' : null);
      const volume = core.volume;
      for (let k = 0; k < 2; k += 1) { volume.jitterFrozen = true; volume.render(core.solver.simulationTime); await frame(); }
      await frame();
    },
    /**
     * The same deterministic image with the hazed composition in place and its gain at exactly 0:
     * what the composition itself changes when it has nothing to displace.
     */
    async zero() {
      core.setHeatHazeMode(null);
      const volume = core.volume, gain = volume.hazeGain.value;
      if (!(gain > 0)) return false;
      for (let k = 0; k < 2; k += 1) { volume.hazeGain.value = 0; volume.jitterFrozen = true; volume.render(core.solver.simulationTime); await frame(); }
      await frame();
      volume.hazeGain.value = gain;
      return true;
    },
    /** Explicit bench readback of the deviation target (never inside a frame). RG only. */
    async field() {
      const haze = core.volume.heatHazeField;
      if (!haze || !(core.heatHazeGain > 0)) return null;
      const backend = core.renderer.backend, device = backend.device;
      await device.queue.onSubmittedWorkDone();
      const gpu = backend.get(haze.pass.renderTarget.texture).texture, w = gpu.width, h = gpu.height;
      const bytesPerRow = Math.ceil(w * 8 / 256) * 256;
      const buffer = device.createBuffer({ size: bytesPerRow * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const encoder = device.createCommandEncoder();
      encoder.copyTextureToBuffer({ texture: gpu }, { buffer, bytesPerRow, rowsPerImage: h }, [w, h, 1]);
      device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);
      const data = new Uint16Array(buffer.getMappedRange().slice(0)); buffer.unmap(); buffer.destroy();
      const values = new Array(w * h * 2);
      for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
        const o = (y * bytesPerRow) / 2 + x * 4;
        values[(y * w + x) * 2] = half(data[o]); values[(y * w + x) * 2 + 1] = half(data[o + 1]);
      }
      const projection = core.camera.projectionMatrix.elements;
      return { size: [w, h], values, gain: core.heatHazeGain, projection: [projection[0], projection[5]] };
    },
  };
  return { profile: core.renderProfile, preset: core.presetId, tier: core.gridTier, dims: core.solverForTools.grid.dims,
    decor: core.extraProps?.children.length ?? 0, canvas: [core.canvas.width, core.canvas.height], visibility: document.visibilityState,
    recipeGain: core.heatHazeGain };
}

/** Displacement of the lookup (px, before the depth guards) at every pixel of the deviation target. */
export function displacement(field, width = VIEWPORT.width, height = VIEWPORT.height) {
  const [w, h] = field.size, pixels = new Float32Array(w * h * 2);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const i = y * w + x;
    const offset = hazeOffset([field.values[i * 2], field.values[i * 2 + 1]], field.gain, field.projection, [(x + 0.5) / w, (y + 0.5) / h]);
    pixels[i * 2] = offset[0] * width; pixels[i * 2 + 1] = offset[1] * height;
  }
  return pixels;
}

/** Maximum, mean and 95th percentile of the displacement where there is haze, its coverage and bounding box (image pixels). */
export function displacementStats(field) {
  const [w, h] = field.size, pixels = displacement(field), lengths = [];
  let max = 0, box = null, finite = true;
  for (let i = 0; i < w * h; i += 1) {
    const length = Math.hypot(pixels[i * 2], pixels[i * 2 + 1]);
    if (!Number.isFinite(length)) { finite = false; continue; }
    max = Math.max(max, length);
    if (length <= HAZED_PIXELS) continue;
    lengths.push(length);
    const x = i % w, y = Math.floor(i / w);
    box = box ? [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x + 1), Math.max(box[3], y + 1)] : [x, y, x + 1, y + 1];
  }
  lengths.sort((a, b) => a - b);
  const scale = [VIEWPORT.width / w, VIEWPORT.height / h];
  return { finite, maxPx: max, meanPx: lengths.length ? lengths.reduce((s, v) => s + v, 0) / lengths.length : 0,
    p95Px: lengths.length ? lengths[Math.floor(lengths.length * 0.95)] : 0, coverage: lengths.length / (w * h),
    box: box ? [Math.floor(box[0] * scale[0]), Math.floor(box[1] * scale[1]), Math.ceil(box[2] * scale[0]), Math.ceil(box[3] * scale[1])] : null };
}

/** Mean change of the displacement between two deviation targets (px), over the pixels hazed in either. */
export function displacementChange(a, b) {
  const pa = displacement(a), pb = displacement(b);
  let change = 0, size = 0, n = 0;
  for (let i = 0; i < pa.length / 2; i += 1) {
    const la = Math.hypot(pa[i * 2], pa[i * 2 + 1]), lb = Math.hypot(pb[i * 2], pb[i * 2 + 1]);
    if (Math.max(la, lb) <= HAZED_PIXELS) continue;
    change += Math.hypot(pa[i * 2] - pb[i * 2], pa[i * 2 + 1] - pb[i * 2 + 1]); size += (la + lb) / 2; n += 1;
  }
  return n ? { meanChangePx: change / n, meanPx: size / n, pixels: n } : { meanChangePx: 0, meanPx: 0, pixels: 0 };
}

/** Mean absolute difference of two images (0–255, mean of R, G, B), over the whole image and inside `box`. */
export function imageDifference(a, b, box) {
  let all = 0, inside = 0, max = 0, differing = 0;
  const [x0, y0, x1, y1] = box ?? [0, 0, 0, 0];
  for (let y = 0; y < a.height; y += 1) for (let x = 0; x < a.width; x += 1) {
    const i = 4 * (y * a.width + x);
    const d = (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2])) / 3;
    all += d; max = Math.max(max, d); if (d > 0) differing += 1;
    if (x >= x0 && x < x1 && y >= y0 && y < y1) inside += d;
  }
  const area = (x1 - x0) * (y1 - y0);
  return { mean: all / (a.width * a.height), meanInBox: area > 0 ? inside / area : null, max, differingShare: differing / (a.width * a.height) };
}

/** Grey image of |a − b| × gain, for the sheet. */
export function differenceImage(a, b, gain = 16) {
  const out = new PNG({ width: a.width, height: a.height });
  for (let i = 0; i < a.data.length; i += 4) {
    const d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
    out.data[i] = out.data[i + 1] = out.data[i + 2] = Math.min(255, d * gain); out.data[i + 3] = 255;
  }
  return PNG.sync.write(out);
}

const mean = (values) => values.reduce((s, v) => s + v, 0) / values.length;

async function campaign(values) {
  const port = Number(values.port), out = values.out, ids = values.scenes.split(',');
  assert.ok(Number.isInteger(port) && port >= 5200 && port !== 5199 && out, 'Usage : c126-heat-haze-browser.mjs --port <Portly> --out <dossier>');
  assert.ok(ids.every((id) => id in SCENES), 'Scène inconnue.');
  await mkdir(out, { recursive: true });
  tolerateLockProbes();
  const report = { method: 'flame-core-c126-heat-haze-v1', commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    dirty: execFileSync('git', ['status', '--porcelain', 'src'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean),
    host: os.cpus()[0].model, startedAt: new Date().toISOString(), profile: values.profile, series: SERIES,
    protocol: { viewport: '1280x900 DPR 1', headless: true, clock: 'loop stopped, one fixed step and one render per displayed frame, quality at the profile ceiling; field frozen for every comparison' }, scenes: [] };
  const save = () => writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  let release, browser;
  const deadline = Date.now() + Number(values['lock-wait']) * 1000;
  while (!release) {
    try { release = await acquireCampaignLock('C126 distorsion de chaleur'); }
    catch (error) {
      if (!error.message.startsWith('Campagne GPU déjà active') || Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true,
      args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0', '--window-size=1280,900'] });
    report.browser = browser.version();
    const base = 'http://127.0.0.1:' + port;
    for (const id of ids) {
      const scene = SCENES[id];
      const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
      const run = { id, label: scene.label, url: scene.url, loadBefore: os.loadavg(), shots: [], errors: [] };
      report.scenes.push(run);
      try {
        const page = await context.newPage();
        page.on('pageerror', (e) => run.errors.push(e.message));
        page.on('console', (m) => { if (m.type() === 'error') run.errors.push(m.text()); });
        await page.route(base + '/seed-profile', (route) => route.fulfill({ contentType: 'text/html', body: '<title>Profil</title>' }));
        await page.goto(base + '/seed-profile');
        await page.evaluate(async (profile) => {
          const { saveStudioProfile } = await import('/src/app/studioProfiles.ts');
          saveStudioProfile(profile, location.href);
        }, values.profile);
        await page.goto(base + scene.url);
        await page.bringToFront();
        await page.waitForFunction((decor) => window.__FLAME_CORE__?.isRunning && document.querySelector('.studio')?.dataset.phase === 'ready'
          && (!decor || window.__FLAME_CORE__.extraProps?.children.length > 0), scene.decor === true, { timeout: 240000 });
        await page.addStyleTag({ content: HIDE_UI });
        run.meta = await page.evaluate(installDriver);
        assert.equal(run.meta.profile, values.profile);
        assert.equal(run.meta.visibility, 'visible');
        const shoot = async (file) => PNG.sync.read(await page.screenshot({ ...(file ? { path: join(out, file) } : {}), animations: 'allow' }));
        for (const shot of scene.shots) {
          await page.evaluate(({ flow, tool }) => {
            const core = window.__FLAME_CORE__;
            if (flow) core.setFlow(flow);
            core.setToolInput(tool ?? null);
          }, { flow: shot.flow ?? null, tool: shot.tool ?? null });
          const state = await page.evaluate((steps) => window.__C126__.advance(steps), shot.steps);
          assert.equal(state.hidden, false, 'Onglet masqué.');
          if (shot.capture === false) continue;
          const entry = { name: shot.name, label: shot.label, steps: shot.steps, ...state };
          // Frozen field. Deviation target first (the image just rendered used it).
          const field = await page.evaluate(() => window.__C126__.field());
          entry.gain = field?.gain ?? 0;
          entry.displacement = field ? displacementStats(field) : null;
          const box = entry.displacement?.box ?? null;
          // 24 ordinary images each way: does the haze add flicker of its own on a still field?
          entry.still = {};
          for (const mode of ['sans', 'avec']) {
            const gain = await page.evaluate(({ off }) => window.__C126__.mode(off, 12), { off: mode === 'sans' });
            assert.equal(gain > 0, mode === 'avec', `distorsion ${mode}`);
            const diffs = [], boxed = [];
            let previous = await shoot(null);
            for (let k = 0; k < SERIES; k += 1) {
              await page.evaluate(() => window.__C126__.image());
              const image = await shoot(k === SERIES - 1 ? `${id}-${shot.name}-${mode}.png` : null);
              const d = imageDifference(image, previous, box);
              diffs.push(d.mean); if (d.meanInBox !== null) boxed.push(d.meanInBox);
              previous = image;
            }
            entry.still[mode] = { file: `${id}-${shot.name}-${mode}.png`, frameToFrame: mean(diffs), frameToFrameInBox: boxed.length ? mean(boxed) : null,
              frameToFrameWorst: Math.max(...diffs) };
          }
          // Deterministic pair: the haze alone.
          await page.evaluate(() => window.__C126__.fixed(true));
          const plain = await shoot(null);
          await page.evaluate(() => window.__C126__.fixed(true));
          const plainAgain = await shoot(null);
          await page.evaluate(() => window.__C126__.fixed(false));
          const hazed = await shoot(null);
          entry.effect = { ...imageDifference(hazed, plain, box), repeat: imageDifference(plainAgain, plain, box).max, file: `${id}-${shot.name}-ecart.png` };
          entry.effect.differingPixels = Math.round(entry.effect.differingShare * plain.width * plain.height);
          // The hazed composition with a gain of exactly 0 against the plain one: the composition alone.
          if (await page.evaluate(() => window.__C126__.zero())) {
            const zero = imageDifference(await shoot(null), plain, box);
            entry.zeroGain = { differingPixels: Math.round(zero.differingShare * plain.width * plain.height), max: zero.max };
          }
          await writeFile(join(out, entry.effect.file), differenceImage(hazed, plain));
          // A haze that displaces lookups by more than a pixel somewhere must change the image; the same mode twice must not.
          assert.equal(entry.effect.repeat, 0, 'image sans tramage non répétable');
          if (entry.displacement && entry.displacement.maxPx > 1) assert.ok(entry.effect.max > 0, 'la distorsion ne change aucun pixel');
          await page.evaluate(() => window.__C126__.mode(false, 4));
          if (shot.moving) {
            // The simulation advances: how fast the displacement itself changes from an image to the next.
            const fields = [await page.evaluate(() => window.__C126__.field())], changes = [];
            for (let k = 0; k < SERIES; k += 1) {
              await page.evaluate(() => window.__C126__.advance(1));
              fields.push(await page.evaluate(() => window.__C126__.field()));
              changes.push(displacementChange(fields[k], fields[k + 1]));
            }
            entry.moving = { frames: SERIES, meanChangePx: mean(changes.map((c) => c.meanChangePx)), meanPx: mean(changes.map((c) => c.meanPx)),
              worstChangePx: Math.max(...changes.map((c) => c.meanChangePx)), maxPx: Math.max(...fields.map((f) => displacementStats(f).maxPx)) };
          }
          run.shots.push(entry);
          const d = entry.displacement;
          console.log(`[c126] ${id} ${shot.name} t=${state.simulationTime.toFixed(2)} s gain ${entry.gain} : déplacement max ${d?.maxPx.toFixed(5)} px, moyen ${d?.meanPx.toFixed(2)} px sur ${((d?.coverage ?? 0) * 100).toFixed(1)} % ; `
            + `image à image sans ${entry.still.sans.frameToFrameInBox?.toFixed(3)} avec ${entry.still.avec.frameToFrameInBox?.toFixed(3)} ; écart seul ${entry.effect.mean.toFixed(3)} (max ${entry.effect.max.toFixed(1)}, ${entry.effect.differingPixels} pixels, répétition ${entry.effect.repeat}) ; `
            + `composition à gain nul : ${entry.zeroGain ? `${entry.zeroGain.differingPixels} pixels` : 'non mesurée'}`
            + (entry.moving ? ` ; en mouvement Δ ${entry.moving.meanChangePx.toFixed(3)} px/image pour ${entry.moving.meanPx.toFixed(3)} px` : ''));
          await save();
        }
        run.loadAfter = os.loadavg();
        assert.deepEqual(run.errors, []);
      } catch (error) { run.errors.push(String(error.stack ?? error)); console.log(`[c126] ${id} ÉCHEC : ${error.message}`); }
      finally { await context.close().catch(() => {}); await save(); }
    }
  } finally {
    await browser?.close().catch(() => {});
    release?.();
    report.endedAt = new Date().toISOString();
    report.complete = report.scenes.length === ids.length && report.scenes.every((scene) => scene.errors.length === 0);
    await save();
  }
  if (!report.complete) process.exitCode = 1;
}

/**
 * Page side (serialized): turn the haze off and on again `count` times on a frozen field and time
 * each first image (wall time until the GPU has finished it: shader builds and pipeline creation
 * included). The renderer's own resource counters before and after say whether anything leaks.
 */
async function toggleBench(count) {
  const core = window.__FLAME_CORE__;
  core.stop(); core.start = () => {};
  core.setFramingOffset(0);
  core.setRenderProfile(core.renderProfile);
  core.resetSimulation();
  const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  const device = core.renderer.backend.device;
  for (let i = 0; i < 240; i += 1) { core.stepSimulation(); core.renderFrame(); await frame(); }
  const state = () => { const target = core.volume.heatHazeField?.pass.renderTarget;
    return { memory: { ...core.renderer.info.memory }, gain: core.heatHazeGain, field: Boolean(core.volume.heatHazeField), target: target ? [target.width, target.height] : null }; };
  const timed = async (mode) => {
    await frame();
    const start = performance.now();
    core.setHeatHazeMode(mode); // the loop is stopped: this renders one image
    await device.queue.onSubmittedWorkDone();
    return performance.now() - start;
  };
  // A plain image re-rendered, as the yardstick of one image on this field.
  const plain = [];
  for (let k = 0; k < 8; k += 1) { await frame(); const start = performance.now(); core.renderFrame(); await device.queue.onSubmittedWorkDone(); plain.push(performance.now() - start); }
  const before = state(), off = [], on = [];
  let whileOff = null;
  for (let k = 0; k < count; k += 1) {
    off.push(await timed('off'));
    if (k === count - 1) { await frame(); core.renderFrame(); await frame(); whileOff = state(); }
    on.push(await timed(null));
  }
  await frame(); core.renderFrame(); await frame();
  return { profile: core.renderProfile, preset: core.presetId, count, plain, off, on, before, whileOff, after: state(), visibility: document.visibilityState };
}

async function toggles(values) {
  const port = Number(values.port), out = values.out, count = Number(values.toggles);
  assert.ok(Number.isInteger(port) && port >= 5200 && port !== 5199 && out && Number.isInteger(count) && count >= 1 && count <= 200);
  await mkdir(out, { recursive: true });
  tolerateLockProbes();
  const report = { method: 'flame-core-c126-heat-haze-toggles-v1', commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    dirty: execFileSync('git', ['status', '--porcelain', 'src'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean),
    host: os.cpus()[0].model, startedAt: new Date().toISOString(), profile: values.profile, loadBefore: os.loadavg() };
  let release, browser;
  while (!release) {
    try { release = await acquireCampaignLock('C126 bascules de la distorsion'); }
    catch (error) { if (!error.message.startsWith('Campagne GPU déjà active')) throw error; await new Promise((resolve) => setTimeout(resolve, 500)); }
  }
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0', '--window-size=1280,900'] });
    report.browser = browser.version();
    const base = 'http://127.0.0.1:' + port, errors = [];
    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.route(base + '/seed-profile', (route) => route.fulfill({ contentType: 'text/html', body: '<title>Profil</title>' }));
    await page.goto(base + '/seed-profile');
    await page.evaluate(async (profile) => { const { saveStudioProfile } = await import('/src/app/studioProfiles.ts'); saveStudioProfile(profile, location.href); }, values.profile);
    await page.goto(base + '/?tier=M&preset=bois');
    await page.bringToFront();
    await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && document.querySelector('.studio')?.dataset.phase === 'ready', null, { timeout: 240000 });
    const raw = await page.evaluate(toggleBench, count);
    const stats = (values_) => { const sorted = [...values_].sort((a, b) => a - b); return { median: sorted[Math.floor(sorted.length / 2)], max: sorted.at(-1), first: values_[0] }; };
    Object.assign(report, raw, { errors, loadAfter: os.loadavg(), summary: { plainMs: stats(raw.plain), offMs: stats(raw.off), onMs: stats(raw.on) } });
    console.log(`[c126] ${count} bascules (${raw.profile}) : image ordinaire ${report.summary.plainMs.median.toFixed(1)} ms ; arrêt ${report.summary.offMs.median.toFixed(1)} ms (max ${report.summary.offMs.max.toFixed(1)}) ; `
      + `reprise ${report.summary.onMs.median.toFixed(1)} ms (max ${report.summary.onMs.max.toFixed(1)}) ; textures ${raw.before.memory.textures} → ${raw.whileOff.memory.textures} (arrêt) → ${raw.after.memory.textures}, `
      + `cibles ${raw.before.memory.renderTargets} → ${raw.whileOff.memory.renderTargets} → ${raw.after.memory.renderTargets}, programmes ${raw.before.memory.programs} → ${raw.after.memory.programs}, passe à l’arrêt : ${raw.whileOff.field ? 'présente' : 'libérée'}`);
    await context.close();
  } finally {
    await browser?.close().catch(() => {});
    release?.();
    report.endedAt = new Date().toISOString();
    await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  }
  if (report.errors?.length) process.exitCode = 1;
}

/** Lays the captures of a campaign out in one PNG (headless page, no GPU work). */
async function sheet(directory, target) {
  const report = JSON.parse(await readFile(join(directory, 'report.json'), 'utf8'));
  const data = async (file) => `data:image/png;base64,${(await readFile(join(directory, file))).toString('base64')}`;
  const rows = [];
  for (const scene of report.scenes) for (const shot of scene.shots) {
    const d = shot.displacement;
    const caption = `${scene.label}, ${shot.label} — t = ${shot.simulationTime.toFixed(1)} s, gain ${shot.gain} : déplacement max ${d.maxPx.toFixed(1)} px, moyen ${d.meanPx.toFixed(2)} px sur ${(d.coverage * 100).toFixed(0)} % de l’image`;
    rows.push(`<section><h2>${caption}</h2><div><figure><img src="${await data(shot.still.sans.file)}"><figcaption>sans</figcaption></figure>`
      + `<figure><img src="${await data(shot.still.avec.file)}"><figcaption>avec</figcaption></figure>`
      + `<figure><img src="${await data(shot.effect.file)}"><figcaption>écart × 16 (même image, sans tramage)</figcaption></figure></div></section>`);
  }
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:24px;background:#111;color:#ddd;font:15px/1.4 system-ui,sans-serif;width:1968px}
h1{font-size:22px;margin:0 0 4px}p{margin:0 0 18px;color:#aaa}h2{font-size:15px;font-weight:600;margin:18px 0 6px}section div{display:flex;gap:12px}
figure{margin:0}img{display:block;width:640px;height:450px}figcaption{color:#999;font-size:13px;margin-top:3px}</style>
<h1>C126 — distorsion de chaleur, profil ${{ fluid: 'Fluide', balanced: 'Équilibré', detailed: 'Détaillé', ultra: 'Ultra' }[report.profile] ?? report.profile}</h1>
<p>${report.browser ? `Chrome ${report.browser} sans fenêtre` : ''}, 1280 × 900, grille M, commit ${report.commit.slice(0, 7)}. Champ simulé figé à chaque ligne ; « sans » et « avec » sont deux images ordinaires du même champ.</p>${rows.join('')}`;
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 2016, height: 900 }, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: 'load' });
    await page.screenshot({ path: target, fullPage: true });
  } finally { await browser.close(); }
  console.log(`[c126] planche : ${resolve(target)} (${rows.length} lignes)`);
}

async function main() {
  const { values } = parseArgs({ options: { port: { type: 'string' }, out: { type: 'string' }, scenes: { type: 'string', default: 'bois,brasier,piece,bougie' },
    profile: { type: 'string', default: 'detailed' }, 'lock-wait': { type: 'string', default: '7200' }, sheet: { type: 'string' }, 'sheet-out': { type: 'string' },
    toggles: { type: 'string' } } });
  if (values.sheet) await sheet(values.sheet, values['sheet-out'] ?? join(values.sheet, 'planche-avant-apres.png'));
  else if (values.toggles) await toggles(values);
  else await campaign(values);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
