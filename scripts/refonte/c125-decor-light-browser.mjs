// C125: what the fire's light does on its decor, measured on images. Headless Chrome on the
// real GPU, the normal studio entry (index.html), grid M. Bench only: nothing here ships.
//
// Every scene replays the SAME simulated steps on any tree (base or head): the frame loop is
// stopped, the quality is put back at the profile ceiling (the governor never runs: frame()
// is not called), and the script drives the core's own step and one-shot render, one step
// per displayed frame. The images of two trees therefore show the same fire; only the light
// model differs. Observations are DOM screenshots only: no field, texture or GPU readback.
//
//   node scripts/refonte/c125-decor-light-browser.mjs --port <Portly> --out <dossier>
//     [--scenes bois,piece,bougie,cabane,couloir] [--profile balanced] [--model point|field] [--gains 8,32]
//
// --model forces the light model through FlameCore.setFireLightModel when the tree has it
// (head only); without it the profile decides.
// --gains (head only): after the first shot of each scene, on that same frozen field, the image
// is taken with the point light, with no fire light at all, and with the light field at each
// gain. The gain that puts as much fire light on screen as the point light did is reported
// (sum over the image of the linear difference to the image without fire light).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { PNG } from '../recipes/analysis.mjs';
import { tolerateLockProbes } from '../recipes/lock.mjs';

const VIEWPORT = { width: 1280, height: 900 };
const HIDE_UI = 'body * { visibility: hidden !important; } canvas#flame-viewport { visibility: visible !important; }';

/**
 * Scenes of the state of affairs. `shots` run in order on one page; each advances the
 * simulation by `steps` fixed steps with the given inputs, then captures.
 * `series`: that many consecutive frames are also captured (flicker and correlation).
 * Regions are [x0, y0, x1, y1] in the 1280 × 900 screenshot.
 */
export const SCENES = {
  bois: {
    url: '/?tier=M&preset=bois',
    // Floor patches left and right of the logs, and the flame body.
    // The flame body above the floor line (no lit floor or log in it).
    regions: { solGauche: [250, 600, 470, 720], solDroite: [820, 600, 1040, 720], flamme: [520, 280, 760, 540], solAvant: [200, 790, 1080, 890] },
    shots: [
      { name: 'calme', steps: 480, series: 90 },
      { name: 'rafale', steps: 150, flow: { wind: [4, 0, 0] } },
      { name: 'accalmie', steps: 240, flow: { wind: [0, 0, 0] } },
      // Under the watering can: first while the fire weakens, then once it is out.
      { name: 'arrosage', steps: 30, tool: { tool: 'eau', active: true, point: [0, 0.35, 0], cameraForward: [-0.6, -0.1, -0.79] } },
      { name: 'eteint', steps: 150, tool: { tool: 'eau', active: true, point: [0, 0.35, 0], cameraForward: [-0.6, -0.1, -0.79] } },
    ],
  },
  piece: {
    url: '/?scene=piece&preset=bois&tier=M', decor: true,
    // Left wall, back wall beside the hood, ceiling: all hidden from the hearth by the hood and the jambs.
    regions: { murGauche: [20, 260, 320, 600], murFond: [340, 230, 600, 430], plafond: [150, 150, 520, 195], sol: [100, 700, 800, 880], atre: [650, 480, 890, 640], flamme: [765, 515, 810, 585] },
    shots: [
      { name: 'calme', steps: 480, series: 60 },
      { name: 'arrosage', steps: 30, tool: { tool: 'eau', active: true, point: [0, 0.35, 0], cameraForward: [-0.2, -0.2, -0.96] } },
      { name: 'eteint', steps: 150, tool: { tool: 'eau', active: true, point: [0, 0.35, 0], cameraForward: [-0.2, -0.2, -0.96] } },
    ],
  },
  bougie: {
    url: '/?scene=bougie&preset=bougie&tier=M', decor: true,
    regions: { table: [250, 560, 1030, 760], flamme: [560, 200, 720, 470] },
    shots: [{ name: 'calme', steps: 300, series: 60 }, { name: 'souffle', steps: 60, flow: { wind: [0.25, 0, 0] } }],
  },
  cabane: {
    url: '/?tier=M&preset=cabane',
    regions: { sol: [150, 640, 1130, 860], murs: [380, 300, 900, 620] },
    shots: [{ name: 'allumage', steps: 600 }, { name: 'embrasement', steps: 900, series: 30, calibrate: true }],
  },
  // Open recipes without props: calibration of the gain only (floor of the studio).
  brasier: { url: '/?tier=M&preset=brasier', regions: { sol: [100, 700, 1180, 880] }, shots: [{ name: 'calme', steps: 480 }] },
  torche: { url: '/?tier=M&preset=torche', regions: { sol: [100, 700, 1180, 880] }, shots: [{ name: 'calme', steps: 360 }] },
  lance: { url: '/?tier=M&preset=lance', regions: { sol: [100, 700, 1180, 880] }, shots: [{ name: 'calme', steps: 360 }] },
  fumee: { url: '/?tier=M&preset=fumee', regions: { sol: [100, 700, 1180, 880] }, shots: [{ name: 'calme', steps: 480 }] },
  arene: { url: '/?tier=M&preset=arene', regions: { sol: [100, 700, 1180, 880] }, shots: [{ name: 'calme', steps: 360 }] },
  couloir: {
    url: '/?tier=M&preset=couloir',
    regions: { murs: [0, 100, 1280, 800] },
    shots: [
      { name: 'veilleuse', steps: 60, tool: { tool: 'porte', active: false, point: [0, 1.4, -0.2], cameraForward: [1, 0, 0] } },
      { name: 'jet', steps: 150, series: 30, calibrate: true, tool: { tool: 'porte', active: true, point: [0, 1.4, -0.2], cameraForward: [1, 0, 0] } },
      { name: 'apres', steps: 90, tool: { tool: 'porte', active: false, point: [0, 1.4, -0.2], cameraForward: [1, 0, 0] } },
    ],
  },
};

/** Page side (serialized): stop the loop, hold the quality, expose the stepping driver. */
async function installDriver(model) {
  const core = window.__FLAME_CORE__;
  core.stop();
  core.start = () => {};
  core.setFramingOffset(0);
  if (model && typeof core.setFireLightModel === 'function') core.setFireLightModel(model);
  core.setRenderProfile(core.renderProfile); // quality back at the profile ceiling
  const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  core.resetSimulation();
  window.__C125__ = {
    async advance(steps) {
      for (let i = 0; i < steps; i += 1) { core.stepSimulation(); core.renderFrame(); await frame(); }
      await frame();
      return { simulationTime: core.solverForTools.simulationTime, quality: { raySteps: core.quality.raySteps, renderScale: core.quality.renderScale,
        detailOctaves: core.quality.detailOctaves }, hidden: document.hidden };
    },
    light() {
      const l = core.fireLight;
      return { model: typeof core.fireLightModel === 'string' ? core.fireLightModel : 'point',
        point: l ? { visible: l.visible, intensity: l.intensity, position: l.position.toArray(), color: l.color.getHex(), castShadow: l.castShadow, decay: l.decay } : null };
    },
  };
  return { profile: core.renderProfile, preset: core.presetId, tier: core.gridTier, dims: core.solverForTools.grid.dims,
    decor: core.extraProps?.children.length ?? 0, canvas: [core.canvas.width, core.canvas.height], visibility: document.visibilityState };
}

/** Mean linear-ish luminance (Rec. 709 on sRGB bytes, 0–255) and luminance-weighted centroid of a region. */
export function regionStats(image, [x0, y0, x1, y1]) {
  let sum = 0, sx = 0, sy = 0, r = 0, g = 0, b = 0;
  for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) {
    const i = 4 * (y * image.width + x);
    const l = 0.2126 * image.data[i] + 0.7152 * image.data[i + 1] + 0.0722 * image.data[i + 2];
    sum += l; sx += l * x; sy += l * y; r += image.data[i]; g += image.data[i + 1]; b += image.data[i + 2];
  }
  const n = (x1 - x0) * (y1 - y0);
  return { mean: sum / n, centroid: sum > 0 ? [sx / sum, sy / sum] : null, rgb: [r / n, g / n, b / n] };
}

export function correlation(a, b) {
  const n = Math.min(a.length, b.length);
  const ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i += 1) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
}

const linear = (byte) => { const c = byte / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
/** Light added on screen by `image` over `dark` (same field, no fire light): sum of the positive linear differences. */
export function addedLight(image, dark) {
  let sum = 0;
  for (let i = 0; i < image.data.length; i += 4) {
    for (let c = 0; c < 3; c += 1) sum += Math.max(0, linear(image.data[i + c]) - linear(dark.data[i + c]));
  }
  return sum / (image.width * image.height);
}
const delta = (values) => values.slice(1).map((value, index) => value - values[index]);
const spread = (values) => {
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  return { mean, relativeStd: mean > 0 ? Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length) / mean : 0 };
};

async function main() {
  const { values } = parseArgs({ options: { port: { type: 'string' }, out: { type: 'string' }, scenes: { type: 'string', default: 'bois,piece,bougie,cabane,couloir' },
    profile: { type: 'string', default: 'balanced' }, model: { type: 'string' }, gains: { type: 'string' }, 'lock-wait': { type: 'string', default: '3600' } } });
  const port = Number(values.port), out = values.out, ids = values.scenes.split(',');
  assert.ok(Number.isInteger(port) && port >= 5200 && port !== 5199 && out, 'Usage : c125-decor-light-browser.mjs --port <Portly> --out <dossier>');
  assert.ok(ids.every((id) => id in SCENES), 'Scène inconnue.');
  assert.ok(values.model === undefined || values.model === 'point' || values.model === 'field');
  const gains = values.gains ? values.gains.split(',').map(Number) : null;
  assert.ok(!gains || gains.every((gain) => gain > 0));
  await mkdir(out, { recursive: true });
  tolerateLockProbes();
  const report = { method: 'flame-core-c125-decor-light-v1', commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    dirty: execFileSync('git', ['status', '--porcelain', 'src'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean),
    host: os.cpus()[0].model, startedAt: new Date().toISOString(), profile: values.profile, model: values.model ?? null,
    protocol: { viewport: '1280x900 DPR 1', headless: true, clock: 'loop stopped, one fixed step and one render per displayed frame, quality at the profile ceiling' }, scenes: [] };
  const save = () => writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  let release, browser;
  const deadline = Date.now() + Number(values['lock-wait']) * 1000;
  while (!release) {
    try { release = await acquireCampaignLock('C125 lumière du décor'); }
    catch (error) {
      if (!error.message.startsWith('Campagne GPU déjà active') || Date.now() > deadline) throw error;
      console.log(`[c125] ${error.message} Nouvelle tentative dans 10 s.`);
      await new Promise((resolve) => setTimeout(resolve, 10000));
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
      const run = { id, url: scene.url, loadBefore: os.loadavg(), shots: [], errors: [] };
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
        run.meta = await page.evaluate(installDriver, values.model ?? null);
        assert.equal(run.meta.profile, values.profile);
        assert.equal(run.meta.visibility, 'visible');
        const capture = async (name) => {
          const file = `${id}-${name}.png`;
          const bytes = await page.screenshot({ path: join(out, file), animations: 'allow' });
          const image = PNG.sync.read(bytes);
          return { file, regions: Object.fromEntries(Object.entries(scene.regions).map(([key, box]) => [key, regionStats(image, box)])) };
        };
        for (const shot of scene.shots) {
          await page.evaluate(({ flow, tool }) => {
            const core = window.__FLAME_CORE__;
            if (flow) core.setFlow(flow);
            core.setToolInput(tool ?? null);
          }, { flow: shot.flow ?? null, tool: shot.tool ?? null });
          const state = await page.evaluate((steps) => window.__C125__.advance(steps), shot.steps);
          assert.equal(state.hidden, false, 'Onglet masqué.');
          const entry = { name: shot.name, steps: shot.steps, ...state, light: await page.evaluate(() => window.__C125__.light()), ...(await capture(shot.name)) };
          if (shot.series) {
            // Consecutive frames, same inputs: how the light on the decor moves with the fire.
            const frames = [];
            for (let k = 0; k < shot.series; k += 1) {
              await page.evaluate(() => window.__C125__.advance(1));
              const image = PNG.sync.read(await page.screenshot({ animations: 'allow' }));
              frames.push({ regions: Object.fromEntries(Object.entries(scene.regions).map(([key, box]) => [key, regionStats(image, box).mean])),
                point: (await page.evaluate(() => window.__C125__.light())).point?.intensity ?? null });
            }
            const names = Object.keys(scene.regions), flame = names.find((key) => key === 'flamme');
            entry.series = { frames: shot.series, regions: Object.fromEntries(names.map((key) => [key, spread(frames.map((f) => f.regions[key]))])),
              // How much each decor region follows the flame body, frame by frame.
              withFlame: flame ? Object.fromEntries(names.filter((key) => key !== flame)
                .map((key) => [key, correlation(frames.map((f) => f.regions[key]), frames.map((f) => f.regions[flame]))])) : null,
              // Same on frame-to-frame differences: a slow common trend (the fire still growing) does not count.
              withFlameDelta: flame ? Object.fromEntries(names.filter((key) => key !== flame)
                .map((key) => [key, correlation(delta(frames.map((f) => f.regions[key])), delta(frames.map((f) => f.regions[flame])))])) : null,
              raw: frames };
            entry.seriesEnd = await capture(`${shot.name}-fin`);
          }
          if (gains && shot === (scene.shots.find((candidate) => candidate.calibrate) ?? scene.shots[0])) {
            // Same frozen field: only the light changes. 30 renders let the temporal filter settle.
            const shoot = async (model, gain) => {
              await page.evaluate(async ({ model, gain }) => {
                const core = window.__FLAME_CORE__;
                const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
                core.setFireLightModel(model);
                if (gain !== null) core.fireField.intensity = gain;
                // Light uniforms are refreshed once per display frame: one render per frame.
                for (let k = 0; k < 30; k += 1) { await frame(); core.renderFrame(); }
                await frame();
              }, { model, gain });
              return PNG.sync.read(await page.screenshot({ path: join(out, `${id}-gain-${model}${gain ?? ''}.png`), animations: 'allow' }));
            };
            const point = await shoot('point', null), dark = await shoot('field', 1e-9);
            const target = addedLight(point, dark);
            entry.gains = { point: target, field: [] };
            for (const gain of gains) {
              const added = addedLight(await shoot('field', gain), dark);
              entry.gains.field.push({ gain, added, matching: added > 0 ? gain * target / added : null });
            }
            console.log(`[c125] ${id} gains`, JSON.stringify(entry.gains));
            await page.evaluate((model) => window.__FLAME_CORE__.setFireLightModel(model), values.model ?? null);
          }
          run.shots.push(entry);
          console.log(`[c125] ${id} ${shot.name} t=${state.simulationTime.toFixed(2)} s`, JSON.stringify(Object.fromEntries(Object.entries(entry.regions).map(([k, v]) => [k, +v.mean.toFixed(2)]))));
          await save();
        }
        run.loadAfter = os.loadavg();
        assert.deepEqual(run.errors, []);
      } catch (error) { run.errors.push(String(error.stack ?? error)); console.log(`[c125] ${id} ÉCHEC : ${error.message}`); }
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

if (import.meta.url === `file://${process.argv[1]}`) await main();
