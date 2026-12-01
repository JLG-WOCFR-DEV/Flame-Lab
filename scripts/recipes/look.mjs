#!/usr/bin/env node
/**
 * C75 look tool: render variants on the SAME simulated field, for judging and
 * for cost. The simulation is advanced with the C37 fixed clock, held, then
 * each variant only changes render parameters. No verdict, no reference.
 *
 *   node scripts/recipes/look.mjs <spec.json> --out <new-dir> [--port 5401]
 *
 * spec: { mode: 'images' | 'cost' | 'sequence', ids, times, variants: [{ label, render?, renderById?, scale?, steps?, lightSteps?, bloomScale?, detailNoise?, combustion?, combustionById? }],
 *         settle?, frames?, rounds?, tier?, reducedMotion?, drive?: { <id>: { camera?, tool?, view?, pilot? } } }
 *   images   one PNG per recipe × instant × variant, after `settle` frames on the held field.
 *   cost     GPU time per section (timestamp queries) per variant, held field, `frames` images,
 *            variants interleaved over `rounds` (A B … then reversed).
 *   sequence `frames` consecutive images of the running simulation per variant, from each instant.
 * `scale` / `steps` are bench quality settings (one page load per distinct pair); `render` is a
 * FlameRenderParams patch applied on top of the recipe; `renderById[id]` adds a per-recipe patch.
 * C127: `detailNoise` ('volume' | 'lattice') forces where the raymarch reads its detail noise.
 * C127: spec `renderTimeOffset` (seconds) draws the held field at a later rendered time (noise scroll of a long session).
 * C83: `lightSteps` (light-pass rebuild) and `bloomScale` (bloom resolution) complete a profile's
 * settings; absent, the recipe's light steps and the page's bloom scale are kept (16 and 0.5 in
 * Équilibré), as before.
 * C81: `combustion` / `combustionById[id]` is a simulation patch applied before the first step;
 * variants with different simulation patches get their own page load and simulation, advanced to
 * the same simulated instants (pairs « avant / après » of a kernel change).
 * C80 : `fuelProfile: false` éteint les profils des brosses de la recette avant le premier pas.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import os from 'node:os';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { acquireCampaignLock } from '../refonte/flame-server-guard.mjs';
import { summarize } from '../refonte/trace-analysis.mjs';
import { installClock, ROOT, hash, json } from './capture.mjs';
import { tolerateLockProbes } from './lock.mjs';
import { VIEWPORT, QUALITY, RECIPES, HIDE_UI } from './config.mjs';

const command = (file, args) => execFileSync(file, args, { cwd: ROOT, encoding: 'utf8', timeout: 30000 }).trim();
const status = () => JSON.parse(command('portly', ['status', '--json']));
const delay = (ms) => new Promise((done) => setTimeout(done, ms));
const LOT = process.env.FLAME_LOT ?? basename(ROOT);
const PROJECT = `Flame ${LOT}`, SERVER = `${PROJECT}/recipes`;
const SERVER_COMMAND = LOT === basename(ROOT) ? 'node scripts/recipes/serve.mjs' : `node scripts/recipes/serve.mjs ${LOT}`;
const fileTime = (time) => String(time).replace('.', '_');

function url(port, id, tier, quality, mode) {
  const target = new URL(`http://127.0.0.1:${port}/core.html`);
  for (const [key, value] of Object.entries({ preset: id, tier, trace: 1, traceGpu: mode === 'cost' ? 1 : 0,
    traceFreeze: 1, traceRaySteps: quality.steps, traceRenderScale: quality.scale, traceMaxSubsteps: 1,
    ...(mode === 'cost' ? { tracePause: 1 } : {}), traceDpr: 1, traceWidth: VIEWPORT.width, traceHeight: VIEWPORT.height })) {
    target.searchParams.set(key, String(value));
  }
  return target.href;
}

/** Page side: apply a render patch on top of the recipe look, then render `settle` held frames. */
async function applyVariant({ render, settle, lightSteps, bloomScale, detailNoise, renderTimeOffset }) {
  const core = window.__FLAME_CORE__;
  // C127: the volume is drawn at the simulated time plus an offset (bench only, set once per page): the
  // field is the one of the instant, the detail noise is read where a long session would read it.
  if (renderTimeOffset && window.__LOOK_TIME__ === undefined) {
    const volume = core.volume, render = volume.render.bind(volume);
    volume.render = (time) => render(time + renderTimeOffset);
    window.__LOOK_TIME__ = renderTimeOffset;
  }
  // C127: source of the detail noise of the raymarch ('volume', 'lattice'); absent, the profile's choice.
  core.setDetailNoise?.(detailNoise ?? null);
  window.__LOOK_BASE__ ??= structuredClone({ ...core.renderParams });
  const base = window.__LOOK_BASE__;
  const bloom = core.volume.bloomPass;
  window.__LOOK_BLOOM__ ??= bloom?.getResolutionScale?.() ?? null;
  // Quality keys are held by the bench (traceFreeze); never patch them here. Light steps only
  // through the explicit variant setting (C83), the recipe's otherwise.
  const { raySteps: _r, renderScale: _s, lightSteps: _l, ...look } = { ...base, ...render };
  const steps = lightSteps ?? base.lightSteps;
  core.setRenderParams(steps === core.renderParams.lightSteps ? look : { ...look, lightSteps: steps });
  const scale = bloomScale ?? window.__LOOK_BLOOM__;
  if (scale !== null && scale !== bloom?.getResolutionScale?.()) core.volume.setBloomScale(scale);
  for (let i = 0; i < settle; i += 1) {
    await new Promise((done) => requestAnimationFrame(done));
    core.renderFrame();
  }
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  return { ...core.renderParams, bloomScale: bloom?.getResolutionScale?.() ?? null, detailNoise: core.detailNoise ?? 'volume', renderTimeOffset: window.__LOOK_TIME__ ?? 0 };
}

/** Page side: `frames` paused frames of the live loop under GPU timestamps. */
async function measureVariant({ frames }) {
  const core = window.__FLAME_CORE__, trace = window.__FLAME_TRACE__;
  core.setPaused(true); core.start();
  const wait = (count) => new Promise((done) => { let n = 0; const off = core.onMetrics(() => { if (++n >= count) { off(); done(); } }); });
  await wait(30);
  await trace.reset();
  await wait(frames);
  core.stop();
  const raw = await trace.snapshot();
  return { ...raw, rafTimestampsMs: raw.frames.map((f) => f.rafMs), simulationTime: core.solverForTools.simulationTime };
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' }, port: { type: 'string', default: '5401' } } });
  assert.equal(positionals.length, 1, 'Spécification JSON requise.');
  const spec = JSON.parse(await readFile(resolve(positionals[0]), 'utf8'));
  const port = Number(values.port), mode = spec.mode ?? 'images', tier = spec.tier ?? 'M';
  assert.ok(['images', 'cost', 'sequence'].includes(mode) && Number.isInteger(port) && port >= 5200 && values.out);
  assert.ok(Array.isArray(spec.ids) && Array.isArray(spec.times) && Array.isArray(spec.variants) && spec.variants.length > 0);
  assert.equal(new Set(spec.variants.map((v) => v.label)).size, spec.variants.length, 'Libellés de variantes uniques requis.');
  const settle = spec.settle ?? 24, frames = spec.frames ?? 240, rounds = spec.rounds ?? 2;
  const out = resolve(ROOT, values.out);
  await mkdir(out, { recursive: false });
  tolerateLockProbes();
  let release;
  while (!release) {
    try { release = await acquireCampaignLock(`${LOT} look ${mode}`); }
    catch (error) {
      if (!error.message.startsWith('Campagne GPU déjà active')) throw error;
      console.log(`[look] ${error.message} Nouvelle tentative dans 5 s.`); await delay(5000);
    }
  }
  const report = { method: 'C75-look-held-field-v1', mode, startedAt: new Date().toISOString(), spec, settle, frames, rounds, tier,
    viewport: VIEWPORT, lot: LOT, commit: command('git', ['rev-parse', 'HEAD']), dirty: command('git', ['status', '--porcelain']),
    host: { platform: os.platform(), release: os.release(), cpu: os.cpus()[0].model }, loadBefore: os.loadavg(), runs: [], errors: [] };
  const save = () => writeFile(join(out, 'look.json'), json(report));
  let browser, serverOwned = false;
  try {
    const project = status().projects.find((p) => p.name === PROJECT);
    if (project) assert.equal(project.root, ROOT, 'Projet Portly rattaché à un autre worktree.');
    else command('portly', ['add-project', '--name', PROJECT, '--path', ROOT, '--json']);
    const registered = project?.servers.find((s) => s.name === 'recipes');
    if (registered) { assert.equal(registered.port, port); assert.equal(registered.command, SERVER_COMMAND); }
    else command('portly', ['add-server', '--project', PROJECT, '--name', 'recipes', '--command', SERVER_COMMAND, '--port', String(port), '--json']);
    serverOwned = true;
    if (registered?.state !== 'running') command('portly', ['start', SERVER, '--json']);
    let healthy = false;
    for (let attempt = 0; attempt < 60 && !healthy; attempt++) {
      healthy = Boolean(status().projects.find((p) => p.name === PROJECT)?.servers.find((s) => s.name === 'recipes' && s.state === 'running' && s.healthy));
      if (!healthy) await delay(500);
    }
    assert.ok(healthy, 'Serveur Portly non sain.');
    browser = await chromium.launch({ channel: 'chrome', headless: process.env.FLAME_HEADED !== '1', // C83: no window unless FLAME_HEADED=1 is asked
      args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0', '--window-size=1280,900'] });
    report.browser = browser.version(); report.headless = process.env.FLAME_HEADED !== '1';
    // One page load per recipe, per distinct bench quality and per distinct simulation patch.
    const simulationOf = (v, id) => ({ ...v.combustion, ...v.combustionById?.[id] });
    const keyOf = (v, id) => `${v.scale ?? QUALITY.renderScale}/${v.steps ?? QUALITY.raySteps}/${JSON.stringify(simulationOf(v, id))}/${v.fuelProfile !== false}`;
    for (const id of spec.ids) for (const key of [...new Set(spec.variants.map((v) => keyOf(v, id)))]) {
      const variants = spec.variants.filter((v) => keyOf(v, id) === key);
      const quality = { scale: variants[0].scale ?? QUALITY.renderScale, steps: variants[0].steps ?? QUALITY.raySteps };
      const combustion = simulationOf(variants[0], id);
      const fuelProfile = variants[0].fuelProfile !== false;
      // reducedMotion (reprise C76): jitter held at frame 0 and no temporal history, so two variants
      // sample the very same positions (comparison of the empty-space skip at identical phase).
      const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, reducedMotion: spec.reducedMotion ? 'reduce' : 'no-preference' });
      const page = await context.newPage();
      const run = { id, quality, combustion, fuelProfile, url: url(port, id, tier, quality, mode), frames: [], errors: [], warnings: [] };
      report.runs.push(run);
      page.on('pageerror', (e) => run.errors.push(e.message));
      page.on('console', (e) => { if (e.type() === 'error') run.errors.push(e.text()); if (e.type() === 'warning') run.warnings.push(e.text()); });
      try {
        await mkdir(join(out, id), { recursive: true });
        await page.goto(run.url);
        await page.bringToFront();
        await page.waitForFunction(() => window.__FLAME_CORE__ && window.__FLAME_TRACE__, null, { timeout: 120000 });
        await page.addStyleTag({ content: HIDE_UI });
        const drive = spec.drive?.[id] ?? {};
        const camera = drive.camera ?? RECIPES[id]?.camera ?? await page.evaluate(() => window.__FLAME_CORE__.getCameraPose());
        run.camera = camera;
        run.dims = await page.evaluate(() => window.__FLAME_CORE__.solverForTools.grid.dims);
        await page.evaluate(installClock, { camera, overrides: Object.keys(combustion).length ? { combustion } : null, stepsPerFrame: 1 });
        if (!fuelProfile) {
          await page.evaluate(async (recipe) => {
            const { getPreset } = await import('/src/core/presets.ts');
            const brushes = getPreset(recipe).brushes.map((brush) => ({ ...brush, fuelEdgeNoise: 0, fuelFalloff: 0 }));
            window.__FLAME_CORE__.solverForTools.setBrushes(brushes);
          }, id);
        }
        // Optional held inputs (first-person recipes): public façade only, as in C66.
        await page.evaluate(({ tool, view, pilot }) => {
          const core = window.__FLAME_CORE__;
          if (pilot !== undefined) core.setCarriedPilot(pilot);
          if (view !== undefined) core.setFirstPersonInput(view);
          if (tool !== undefined) core.setToolInput(tool);
        }, drive);
        for (const time of spec.times) {
          const metadata = await page.evaluate((t) => window.__RECIPES__.advance(t), time);
          assert.ok(Math.abs(time - metadata.simulationTime) < 1e-7 && metadata.visible, 'Arrêt simulé incorrect.');
          if (mode === 'images') {
            for (const variant of variants) {
              const params = await page.evaluate(applyVariant, { render: { ...variant.render, ...variant.renderById?.[id] }, settle, lightSteps: variant.lightSteps, bloomScale: variant.bloomScale, detailNoise: variant.detailNoise, renderTimeOffset: spec.renderTimeOffset });
              const file = `${id}/${fileTime(time)}s-${variant.label}.png`;
              const bytes = await page.screenshot({ path: join(out, file), animations: 'allow' });
              run.frames.push({ time, variant: variant.label, file, sha256: hash(bytes), params });
              console.log(`[look] ${id} ${time}s ${variant.label}`);
            }
          } else if (mode === 'cost') {
            const order = [];
            for (let round = 1; round <= rounds; round++) order.push(...(round % 2 ? variants : [...variants].reverse()).map((v) => ({ round, variant: v })));
            for (const { round, variant } of order) {
              const params = await page.evaluate(applyVariant, { render: { ...variant.render, ...variant.renderById?.[id] }, settle, lightSteps: variant.lightSteps, bloomScale: variant.bloomScale, detailNoise: variant.detailNoise, renderTimeOffset: spec.renderTimeOffset });
              const load = os.loadavg();
              const raw = await page.evaluate(measureVariant, { frames });
              assert.deepEqual(raw.errors, [], raw.errors.join('\n'));
              assert.ok(Math.abs(raw.simulationTime - time) < 1e-7, 'Le champ a avancé pendant la mesure.');
              const summary = summarize(raw);
              const sections = Object.fromEntries(Object.entries(summary.gpu?.sections ?? {}).map(([name, s]) => [name, s && { mean: s.mean, median: s.median, p95: s.p95, count: s.count }]));
              run.frames.push({ time, round, variant: variant.label, params, load, frames: raw.frames.length,
                gpuSamples: summary.gpu?.total.count ?? 0, totalMs: summary.gpu && { mean: summary.gpu.total.mean, median: summary.gpu.total.median, p95: summary.gpu.total.p95 },
                rafMs: { median: summary.raf.median, p95: summary.raf.p95 }, sections });
              console.log(`[look] ${id} ${time}s tour ${round} ${variant.label} : GPU ${summary.gpu?.total.median.toFixed(2) ?? '—'} ms (lumière ${sections.light?.median.toFixed(3) ?? '—'}, raymarch ${sections.raymarch?.median.toFixed(2) ?? '—'})`);
              await save();
            }
          } else {
            // Consecutive live frames per variant: each variant replays from a fresh page state is
            // not possible on a held field, so the sequence runs once per variant in spec order.
            assert.equal(variants.length, 1, 'Séquence : une variante par qualité et par passage.');
            const variant = variants[0];
            const params = await page.evaluate(applyVariant, { render: { ...variant.render, ...variant.renderById?.[id] }, settle, lightSteps: variant.lightSteps, bloomScale: variant.bloomScale, detailNoise: variant.detailNoise, renderTimeOffset: spec.renderTimeOffset });
            for (let frame = 1; frame <= frames; frame++) {
              const target = time + frame / 60;
              const step = await page.evaluate((t) => window.__RECIPES__.advance(t), target);
              assert.ok(Math.abs(target - step.simulationTime) < 1e-7);
              const file = `${id}/${fileTime(time)}s-${variant.label}-${String(frame).padStart(3, '0')}.png`;
              const bytes = await page.screenshot({ path: join(out, file), animations: 'allow' });
              run.frames.push({ time: target, frame, variant: variant.label, file, sha256: hash(bytes), ...(frame === 1 ? { params } : {}) });
            }
            console.log(`[look] ${id} ${time}s ${variant.label} : ${frames} images consécutives`);
          }
          await save();
        }
        run.observer = await page.evaluate(() => ({ hidden: window.__RECIPES__.hidden, error: window.__RECIPES__.error, status: document.getElementById('status')?.textContent }));
        assert.equal(run.observer.hidden, false); assert.equal(run.observer.error, null);
        assert.equal(run.errors.length, 0, run.errors.join('\n'));
      } finally { await context.close(); }
    }
  } catch (error) { report.errors.push(error.stack); }
  finally {
    try { await browser?.close(); } catch (error) { report.errors.push(`Fermeture navigateur : ${error.message}`); }
    try {
      if (serverOwned) {
        command('portly', ['stop', SERVER, '--json']);
        for (let attempt = 0; attempt < 40; attempt++) {
          report.serverAfter = status().projects.find((p) => p.name === PROJECT)?.servers.find((s) => s.name === 'recipes')?.state;
          if (report.serverAfter === 'stopped') break;
          await delay(250);
        }
      }
    } catch (error) { report.errors.push(`Arrêt Portly : ${error.message}`); }
    report.loadAfter = os.loadavg(); report.finishedAt = new Date().toISOString();
    report.complete = report.errors.length === 0;
    release(); await save();
  }
  if (!report.complete) { console.error(report.errors.join('\n')); process.exitCode = 1; }
  else console.log(`[look] Terminé : ${out}`);
}
main().catch((error) => { console.error(`[look] ${error.stack}`); process.exitCode = 1; });
