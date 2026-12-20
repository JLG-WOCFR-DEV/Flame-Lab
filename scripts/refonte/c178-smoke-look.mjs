// C178: the sculpted smoke looked at, checked and timed. Headless Chrome on the real GPU, the studio
// entry, grid M. Each scene replays fixed steps on its own page; pages run one after the other (they
// share the GPU). On the frozen field: one deterministic image without and with the look (and each part
// alone with --parts), then the GPU time of `--timed` ordinary images each way, in alternating windows.
//
//   npm run c178:fumee:browser -- --port <Portly> --out <dossier> [--scenes fumee,bois,explosion] [--parts]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { PNG } from '../recipes/analysis.mjs';
import { imageDifference } from './c126-heat-haze-browser.mjs';

const HIDE_UI = 'body * { visibility: hidden !important; } canvas#flame-viewport { visibility: visible !important; }';
const SCENES = { fumee: { steps: 540 }, bois: { steps: 420 }, brasier: { steps: 420 }, torche: { steps: 300 }, cabane: { steps: 420 }, tornade: { steps: 420 }, explosion: { steps: 150, detonate: [30, 90] } };
const OFF = { rim: 0, openness: 0, tears: 0, tone: 0, shoulder: 0 };

async function install() {
  const core = window.__FLAME_CORE__;
  core.stop(); core.start = () => {};
  core.setFramingOffset(0); core.resetSimulation();
  const frame = () => new Promise((done) => requestAnimationFrame(() => done()));
  window.__C178__ = {
    async advance(steps) { for (let i = 0; i < steps; i += 1) { core.stepSimulation(); if (i % 8 === 0 || i > steps - 4) { core.renderFrame(); await frame(); } } return core.solverForTools.simulationTime; },
    detonate() { core.detonate?.(); },
    async still(on, params) {
      core.setSmokeLook(on, params);
      // The decor light refreshes every other frame: refreshed here, or the first image would show the one of a step before.
      core.volume.invalidateDecorLight();
      for (let k = 0; k < 2; k += 1) { core.volume.jitterFrozen = true; core.volume.render(core.solver.simulationTime); await frame(); }
      core.volume.jitterFrozen = false; await frame();
    },
    async timed(on, count) {
      core.setSmokeLook(on);
      const queue = core.renderer.backend.device.queue;
      for (let k = 0; k < 6; k += 1) { core.renderFrame(); await queue.onSubmittedWorkDone(); }
      const times = [];
      for (let k = 0; k < count; k += 1) { const t = performance.now(); core.renderFrame(); await queue.onSubmittedWorkDone(); times.push(performance.now() - t); }
      return times.sort((a, b) => a - b)[count >> 1];
    },
  };
  return { preset: core.presetId, profile: core.renderProfile, defaults: { ...core.volume.smokeLookParams }, detonate: typeof core.detonate };
}

const { values } = parseArgs({ options: { port: { type: 'string' }, out: { type: 'string' }, scenes: { type: 'string', default: 'fumee,bois,explosion' },
  parts: { type: 'boolean', default: false }, timed: { type: 'string', default: '40' }, set: { type: 'string' } } });
const ids = values.scenes.split(',');
assert.ok(Number(values.port) >= 5200 && values.out && ids.every((id) => id in SCENES), 'Usage : --port <Portly> --out <dossier> [--scenes …]');
await mkdir(values.out, { recursive: true });
const base = `http://127.0.0.1:${values.port}`;
const report = { method: 'flame-core-c178-smoke-look-v1', commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  dirty: execFileSync('git', ['status', '--porcelain', 'src'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean), startedAt: new Date().toISOString(), scenes: [] };
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
try {
  for (const id of ids) {
    const run = { id, errors: [], shots: [] }; report.scenes.push(run);
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    try {
      const page = await context.newPage();
      page.on('pageerror', (e) => run.errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error' || /WGSL|shader|pipeline/i.test(m.text())) run.errors.push(m.text().slice(0, 600)); });
      await page.goto(`${base}/?tier=M&preset=${id}`);
      await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && document.querySelector('.studio')?.dataset.phase === 'ready', null, { timeout: 120000 });
      await page.addStyleTag({ content: HIDE_UI });
      run.meta = await page.evaluate(install);
      const look = { ...run.meta.defaults, ...(values.set ? JSON.parse(values.set) : {}) };
      const shoot = async (name) => PNG.sync.read(await page.screenshot({ path: join(values.out, `${id}-${name}.png`) }));
      for (const [index, more] of (SCENES[id].detonate ?? [null]).entries()) {
        if (more === null) await page.evaluate((n) => window.__C178__.advance(n), SCENES[id].steps);
        else { if (index === 0) { await page.evaluate((n) => window.__C178__.advance(n), SCENES[id].steps); await page.evaluate(() => window.__C178__.detonate()); } await page.evaluate((n) => window.__C178__.advance(n), more); }
        const tag = index ? `-${index + 1}` : '';
        await page.evaluate(() => window.__C178__.still(false)); const off = await shoot(`sans${tag}`);
        await page.evaluate((p) => window.__C178__.still(true, p), look); const on = await shoot(`avec${tag}`);
        await page.evaluate(() => window.__C178__.still(false)); const again = await shoot(`sans-bis${tag}`);
        run.shots.push({ tag, difference: imageDifference(off, on), back: imageDifference(off, again).max });
        if (values.parts) for (const key of Object.keys(OFF)) { await page.evaluate((p) => window.__C178__.still(true, p), { ...OFF, [key]: look[key] }); await shoot(`${key}${tag}`); }
      }
      await page.evaluate((p) => window.__C178__.still(true, p), look);
      const n = Number(values.timed); run.ms = { sans: [], avec: [] };
      if (n > 0) for (let k = 0; k < 3; k += 1) for (const mode of ['sans', 'avec']) run.ms[mode].push(await page.evaluate(([on, count]) => window.__C178__.timed(on, count), [mode === 'avec', n]));
    } catch (error) { run.errors.push(String(error?.stack ?? error)); } finally { await context.close(); }
    console.log(`${id}: erreurs ${run.errors.length}${run.errors.length ? ' — ' + run.errors[0] : ''} | ${run.shots.map((s) => `écart moyen ${s.difference.mean.toFixed(2)}, retour max ${s.back}`).join(' ; ')} | ms sans ${run.ms?.sans.map((x) => x.toFixed(2))} avec ${run.ms?.avec.map((x) => x.toFixed(2))}`);
  }
} finally { await browser.close(); report.endedAt = new Date().toISOString(); await writeFile(join(values.out, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
// Without an image each way, or if switching off does not give the image of before back, the trial fails.
if (report.scenes.some((run) => run.errors.length || !run.shots.length || run.shots.some((s) => s.back !== 0))) { console.error('ÉCHEC'); process.exitCode = 1; }
