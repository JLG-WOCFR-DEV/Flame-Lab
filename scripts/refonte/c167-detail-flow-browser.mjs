// C167: the detail noise carried by the local flow (two-phase flowmap), looked at and timed. Headless
// Chrome on the real GPU, the studio entry (index.html), grid M, one render profile. Bench only.
//
// Every scene replays fixed simulated steps (loop stopped, quality at the profile ceiling). Then:
//   - stills: on the frozen field, one deterministic image (jitter frozen, no history) without and with
//     the flowmap, saved for the eye, and their difference;
//   - motion: `--motion` more steps, at each step one deterministic image each way; the mean change
//     between consecutive images says whether the flowmap pulses at its cycle (T = 0.6 s) or flickers;
//   - cost: on the frozen field, `--timed` ordinary images each way, the GPU queue drained after each:
//     the mean time of an image, without and with (a bench reading, not a frame-loop measure).
//
//   npm run detail-flow:browser -- --port <Portly> --out <dossier> [--scenes bois,brasier] [--profile detailed]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { PNG } from '../recipes/analysis.mjs';
import { differenceImage, imageDifference } from './c126-heat-haze-browser.mjs';

const VIEWPORT = { width: 1280, height: 900 };
const HIDE_UI = 'body * { visibility: hidden !important; } canvas#flame-viewport { visibility: visible !important; }';
const SCENES = {
  bois: { label: 'Feu de bois', url: '/?tier=M&preset=bois', steps: 480, gust: { steps: 150, wind: [4, 0, 0] } },
  brasier: { label: 'Brasier', url: '/?tier=M&preset=brasier', steps: 480, gust: { steps: 150, wind: [4, 0, 0] } },
  torche: { label: 'Torche', url: '/?tier=M&preset=torche', steps: 360 },
};

async function installDriver() {
  const core = window.__FLAME_CORE__;
  core.stop();
  core.start = () => {};
  core.setFramingOffset(0);
  core.setRenderProfile(core.renderProfile);
  core.resetSimulation();
  const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  const fixed = async (on) => {
    core.setDetailFlow(on);
    const volume = core.volume;
    for (let k = 0; k < 2; k += 1) { volume.jitterFrozen = true; volume.render(core.solver.simulationTime); await frame(); }
    await frame();
  };
  window.__C167__ = {
    async advance(steps, wind) {
      if (wind) core.setFlow({ wind });
      for (let i = 0; i < steps; i += 1) { core.stepSimulation(); core.renderFrame(); await frame(); }
      await frame();
      return { simulationTime: core.solverForTools.simulationTime, detailOctaves: core.quality.detailOctaves, hidden: document.hidden };
    },
    fixed,
    step() { core.stepSimulation(); },
    async timed(on, count) {
      core.setDetailFlow(on);
      const device = core.renderer.backend.device;
      for (let k = 0; k < 8; k += 1) { core.renderFrame(); await device.queue.onSubmittedWorkDone(); }
      const t0 = performance.now();
      for (let k = 0; k < count; k += 1) { core.renderFrame(); await device.queue.onSubmittedWorkDone(); }
      return (performance.now() - t0) / count;
    },
    state() { return { flow: core.detailFlow, profile: core.renderProfile, lattice: core.detailNoise }; },
  };
  return { profile: core.renderProfile, preset: core.presetId, dims: core.solverForTools.grid.dims, canvas: [core.canvas.width, core.canvas.height] };
}

const mean = (values) => values.reduce((s, v) => s + v, 0) / values.length;

async function main() {
  const { values } = parseArgs({ options: { port: { type: 'string' }, out: { type: 'string' }, scenes: { type: 'string', default: 'bois,brasier,torche' },
    profile: { type: 'string', default: 'detailed' }, motion: { type: 'string', default: '72' }, timed: { type: 'string', default: '60' } } });
  const port = Number(values.port), out = values.out, ids = values.scenes.split(',');
  assert.ok(Number.isInteger(port) && port >= 5200 && out, 'Usage : c167-detail-flow-browser.mjs --port <Portly> --out <dossier>');
  assert.ok(ids.every((id) => id in SCENES), 'Scène inconnue.');
  await mkdir(out, { recursive: true });
  const report = { method: 'flame-core-c167-detail-flow-v1', commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    dirty: execFileSync('git', ['status', '--porcelain', 'src'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean),
    host: os.cpus()[0].model, startedAt: new Date().toISOString(), profile: values.profile, scenes: [] };
  const save = () => writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-size=1280,900'] });
  report.browser = browser.version();
  const base = 'http://127.0.0.1:' + port;
  try {
    for (const id of ids) {
      const scene = SCENES[id];
      const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
      const run = { id, label: scene.label, errors: [], shots: [] };
      report.scenes.push(run);
      try {
        const page = await context.newPage();
        page.on('pageerror', (e) => run.errors.push(e.message));
        page.on('console', (m) => { if (m.type() === 'error' || /WGSL|shader|pipeline/i.test(m.text())) run.errors.push(m.text()); });
        await page.route(base + '/seed-profile', (route) => route.fulfill({ contentType: 'text/html', body: '<title>Profil</title>' }));
        await page.goto(base + '/seed-profile');
        await page.evaluate(async (profile) => {
          const { saveStudioProfile } = await import('/src/app/studioProfiles.ts');
          saveStudioProfile(profile, location.href);
        }, values.profile);
        await page.goto(base + scene.url);
        await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && document.querySelector('.studio')?.dataset.phase === 'ready', null, { timeout: 240000 });
        await page.addStyleTag({ content: HIDE_UI });
        run.meta = await page.evaluate(installDriver);
        const shoot = async (file) => PNG.sync.read(await page.screenshot({ ...(file ? { path: join(out, file) } : {}) }));
        const shots = [{ name: 'calme', steps: scene.steps, wind: [0, 0, 0] }, ...(scene.gust ? [{ name: 'rafale', steps: scene.gust.steps, wind: scene.gust.wind }] : [])];
        for (const shot of shots) {
          const state = await page.evaluate(({ steps, wind }) => window.__C167__.advance(steps, wind), shot);
          assert.equal(state.hidden, false, 'Onglet masqué.');
          const entry = { name: shot.name, ...state };
          await page.evaluate(() => window.__C167__.fixed(false));
          const off = await shoot(`${id}-${shot.name}-sans.png`);
          await page.evaluate(() => window.__C167__.fixed(true));
          entry.flowOn = (await page.evaluate(() => window.__C167__.state())).flow;
          const on = await shoot(`${id}-${shot.name}-avec.png`);
          entry.still = imageDifference(off, on);
          await writeFile(join(out, `${id}-${shot.name}-ecart.png`), differenceImage(off, on, 8));
          // Cost on the frozen field.
          entry.msPerImage = { sans: await page.evaluate((n) => window.__C167__.timed(false, n), Number(values.timed)),
            avec: await page.evaluate((n) => window.__C167__.timed(true, n), Number(values.timed)) };
          entry.msPerImage.sansBis = await page.evaluate((n) => window.__C167__.timed(false, n), Number(values.timed));
          run.shots.push(entry);
          await save();
        }
        // Motion: consecutive deterministic images each way as the field advances.
        const motion = { sans: [], avec: [] };
        let previous = { sans: null, avec: null };
        for (let k = 0; k < Number(values.motion); k += 1) {
          await page.evaluate(() => window.__C167__.step());
          for (const mode of ['sans', 'avec']) {
            await page.evaluate((on) => window.__C167__.fixed(on), mode === 'avec');
            const image = await shoot(null);
            if (previous[mode]) motion[mode].push(imageDifference(previous[mode], image).mean);
            previous[mode] = image;
          }
        }
        const peak = (series) => { const m = mean(series); return { mean: m, max: Math.max(...series), maxOverMean: Math.max(...series) / m }; };
        run.motion = { steps: Number(values.motion), sans: peak(motion.sans), avec: peak(motion.avec), series: motion };
        await save();
      } catch (error) {
        run.errors.push(String(error?.stack ?? error));
        await save();
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
    report.endedAt = new Date().toISOString();
    await save();
  }
  for (const run of report.scenes) {
    console.log(`${run.id}: erreurs ${run.errors.length}${run.errors.length ? ' — ' + run.errors[0].slice(0, 200) : ''}`);
    for (const s of run.shots) console.log(`  ${s.name} t=${s.simulationTime?.toFixed(2)} oct=${s.detailOctaves} flow=${s.flowOn} écart moyen ${s.still.mean.toFixed(2)} max ${s.still.max.toFixed(0)} | ms/image sans ${s.msPerImage.sans.toFixed(2)} avec ${s.msPerImage.avec.toFixed(2)} sans-bis ${s.msPerImage.sansBis.toFixed(2)}`);
    if (run.motion) console.log(`  mouvement : sans moy ${run.motion.sans.mean.toFixed(2)} max/moy ${run.motion.sans.maxOverMean.toFixed(2)} | avec moy ${run.motion.avec.mean.toFixed(2)} max/moy ${run.motion.avec.maxOverMean.toFixed(2)}`);
  }
  // A scene with an error (page, WGSL, studio never ready) or without its measures makes the campaign fail.
  const failed = report.scenes.filter((run) => run.errors.length > 0 || !run.motion || run.shots.length === 0);
  if (failed.length) {
    console.error(`ÉCHEC : ${failed.map((run) => run.id).join(', ')} (rapport conservé : ${join(out, 'report.json')})`);
    process.exitCode = 1;
  }
}

await main();
