// C83: GPU budget per pass of the studio render profiles, headless Chrome on the real GPU, held quality.
// Bench only: timestamps on the existing device (src/core-app/traceTsl.ts), read after
// each window, never inside it. One-variable A/Bs on top of each profile's ceiling.
//
// C83 review: every variant replays the SAME simulated steps from the same field. Before
// each window the simulation is reset (C72: same jitter sequence) and advanced by `warm`
// frames of exactly one step each with the base solver; the field hash (read once, outside
// the window) proves it identical. The window then runs `frames` frames of exactly one
// step each with the variant. Rounds alternate A/B and B/A (the witness first, then last).
// Totals are the union of the frame's GPU ranges (render-budget-analysis.mjs); the raw
// ranges are archived. A window that stops producing frames (device loss, stopped engine)
// is rejected after a bounded wait; Chrome is closed and the lock released in `finally`.
//
// C83 second review: the frame loop is held between the warm-up, the field hash and the
// window, and after it (render-budget-harness.mjs); the real step counts at the window's
// first and last frame and its effective parameters are recorded, and a divergence rejects
// the window (retried once). The lock wait and the page set-up calls are bounded.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { roundOrder, summarizeBudget, waitForCampaignLock, withTimeout } from './render-budget-analysis.mjs';
import { installPageHarness } from './render-budget-harness.mjs';

// render: FlameRenderParams patch; solver: maccormack / pressureCycles; bloomScale.
export const VARIANTS = {
  base: {},
  glow0: { render: { fireGlow: 0 } },
  ms0: { render: { multiScatter: 0 } },
  oct0: { render: { detailOctaves: 0 } },
  oct1: { render: { detailOctaves: 1 } },
  oct2: { render: { detailOctaves: 2 } },
  floor0: { render: { floorShadow: 0 } },
  sharp0: { render: { sharpen: 0 } },
  skip0: { render: { emptySpaceSkip: 0 } },
  mac0: { solver: { maccormack: false } },
  p1: { solver: { pressureCycles: 1 } },
  steps96: { render: { raySteps: 96 } },
  steps128: { render: { raySteps: 128 } },
  steps192: { render: { raySteps: 192 } },
  old: { render: { detailOctaves: 2, raySteps: 192 } },
  light16: { render: { lightSteps: 16 } },
  scale50: { render: { renderScale: 0.5 } },
  scale70: { render: { renderScale: 0.7 } },
  bloom50: { bloomScale: 0.5 },
  stride2: { render: { lightUpdateStride: 2 } },
  // C125: the CPU point light of before instead of the light field (no field pass, no field read).
  point: { fireLight: 'point' },
  // C126: no heat haze (the composition of before, no deviation pass); hazeOn forces it in the profiles without.
  haze0: { heatHaze: 'off' },
  hazeOn: { heatHaze: 'on' },
  // C127: where the detail noise is read (the 64³ volume of before, or its lattices) and how many octaves.
  vol1: { detailNoise: 'volume', render: { detailOctaves: 1 } },
  vol2: { detailNoise: 'volume', render: { detailOctaves: 2 } },
  lat1: { detailNoise: 'lattice', render: { detailOctaves: 1 } },
  lat2: { detailNoise: 'lattice', render: { detailOctaves: 2 } },
  // C167: the detail noise carried by the local flow (two-phase flowmap) instead of the uniform rise.
  flowOn: { detailFlow: true },
  // C167: the flowmap reading its noise in the lattices (C127) instead of the 64³ volume.
  flowLat: { detailFlow: true, detailNoise: 'lattice' },
  lat: { detailNoise: 'lattice' },
  // C178: the sculpted smoke (its light pass and its march material).
  fumee: { smokeLook: true },
};

async function main() {
  const { values } = parseArgs({ options: {
    port: { type: 'string' }, out: { type: 'string' },
    presets: { type: 'string', default: 'bois,brasier' }, profiles: { type: 'string', default: 'balanced,detailed,ultra' },
    variants: { type: 'string', default: 'base,oct1,oct2,steps192' }, rounds: { type: 'string', default: '2' },
    frames: { type: 'string', default: '120' }, warm: { type: 'string', default: '150' },
    'lock-wait': { type: 'string', default: '1800' },
    // C125: a studio decor scene (?scene=piece with --presets bois): the decor fills the scene pass.
    scene: { type: 'string' },
    // C181: configurable grid tier, viewport and foyer mode.
    tier: { type: 'string', default: 'M' },
    viewport: { type: 'string', default: '1280x900' },
    foyer: { type: 'string' },
  } });
  const port = Number(values.port), out = values.out;
  assert.ok(Number.isInteger(port) && port >= 5200 && out, 'Usage: render-budget-campaign.mjs --port <Portly> --out <dossier>');
  const presets = values.presets.split(','), profiles = values.profiles.split(','), variants = values.variants.split(',');
  const rounds = Number(values.rounds), frames = Number(values.frames), warmFrames = Number(values.warm), lockWaitS = Number(values['lock-wait']);
  const tier = values.tier;
  const [vw, vh] = values.viewport.split('x').map(Number);
  assert.ok(Number.isInteger(vw) && vw > 0 && Number.isInteger(vh) && vh > 0, 'viewport invalide');
  assert.ok(variants.every((v) => v in VARIANTS) && variants[0] === 'base');
  assert.ok(frames >= 30 && frames <= 590 && warmFrames >= 30 && rounds >= 1 && lockWaitS > 0);
  await mkdir(join(out, 'raw'), { recursive: true });
  const report = { method: 'flame-core-c83-render-budget-v2', commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    dirty: execFileSync('git', ['status', '--porcelain', 'src'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean),
    host: os.cpus()[0].model, cores: os.cpus().length, memoryGiB: os.totalmem() / 2 ** 30, startedAt: new Date().toISOString(),
    scene: values.scene ?? null, tier, viewport: [vw, vh], foyer: values.foyer ?? null, timestampStatus: 'unknown',
    protocol: { frames, warmFrames, rounds, variants, order: 'A/B then B/A',
      replay: 'resetSimulation + warm frames of exactly one step, base solver; frame loop held from the warm-up to the window and after it; field hash, window start/end steps and window parameters checked',
      held: 'profile ceiling, maxSubsteps 1, one step per frame, governor frozen', total: 'union of GPU ranges per frame (rangeTiming)',
      viewport: `${vw}x${vh} DPR 1`, headless: true }, runs: [], rejected: [] };
  let browser, release;
  const save = () => writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  const stop = (signal) => { report.interrupted = signal; browser?.close().catch(() => {}).finally(() => { release?.(); save().finally(() => process.exit(130)); }); };
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
  try {
    // One GPU campaign at a time on this machine: wait for the lock, within a bound, instead of measuring under contention.
    release = await waitForCampaignLock(() => acquireCampaignLock('C83 budget de rendu'), { timeoutMs: lockWaitS * 1000, log: console.log,
      // C126: a campaign that releases the lock between two recipes takes it back within a second.
      ...(process.env.FLAME_LOCK_POLL_MS ? { pollMs: Number(process.env.FLAME_LOCK_POLL_MS) } : {}) });
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: [
      '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-webgpu-developer-features', '--window-position=0,0', `--window-size=${vw},${vh}`,
    ] });
    report.browser = browser.version();
    const { RENDER_PROFILES } = await import('../../src/core/renderProfiles.ts');
    for (const preset of presets) for (const profile of profiles) {
      const context = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
      try {
        const page = await context.newPage(), errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
        page.on('crash', () => errors.push('Page plantée.'));
        const base = 'http://127.0.0.1:' + port;
        await page.route(base + '/seed-profile', (route) => route.fulfill({ contentType: 'text/html', body: '<title>Profil</title>' }));
        await page.goto(base + '/seed-profile');
        await withTimeout(page.evaluate(async (id) => {
          const { saveStudioProfile } = await import('/src/app/studioProfiles.ts');
          saveStudioProfile(id, location.href);
        }, profile), 60000, `Profil ${profile} non semé en 60 s (serveur Vite ?).`);
        const query = new URLSearchParams({ tier, preset });
        if (values.scene) query.set('scene', values.scene);
        if (values.foyer) query.set('foyer', values.foyer);
        await page.goto(`${base}/?${query.toString()}`);
        await page.bringToFront();
        await page.waitForFunction((decor) => window.__FLAME_CORE__?.isRunning && document.querySelector('.studio')?.dataset.phase === 'ready'
          && (!decor || window.__FLAME_CORE__.extraProps?.children.length > 0), Boolean(values.scene), { timeout: 240000 });
        const meta = await withTimeout(page.evaluate(installPageHarness, RENDER_PROFILES[profile].bloomScale),
          60000, `Harnais non installé en 60 s (${preset}/${profile}).`);
        if (!meta.supported) {
          report.timestampStatus = 'unavailable';
          report.rejected.push({ preset, profile, reason: 'indisponible : timestamp-query absent' });
          console.log(preset, profile, 'indisponible (timestamp-query absent)');
          continue;
        }
        report.timestampStatus = 'available';
        assert.deepEqual([meta.preset, meta.profile, meta.tier, meta.visibility], [preset, profile, tier, 'visible']);
        const call = (name, args) => withTimeout(page.evaluate(({ n, a }) => window.__C83__[n](a), { n: name, a: args }),
          60000 + (warmFrames + frames) * 1000, `Fenêtre ${preset}/${profile}/${name} sans réponse.`);
        // Compile every variant's pipelines once, outside any measured window.
        for (const name of variants) await call('run', { v: VARIANTS[name], frames: 30, warm: 30, compileOnly: true });
        let fieldHash = null;
        for (let round = 0; round < rounds; round += 1) {
          for (const name of roundOrder(variants, round)) {
            const loadBefore = os.loadavg();
            let raw;
            // A divergence (a stalled frame without its step, a moved field) rejects the window; retried once.
            for (let attempt = 0; !raw; attempt += 1) {
              try {
                const result = await call('run', { v: VARIANTS[name], frames, warm: warmFrames });
                if (fieldHash && result.field.hash !== fieldHash) throw new Error(`Divergence : champ ${result.field.hash.slice(0, 12)} au lieu de ${fieldHash.slice(0, 12)} ; mesure rejetée.`);
                raw = result;
              }
              catch (error) {
                report.rejected.push({ preset, profile, round, variant: name, attempt, reason: error.message, errors: errors.slice() });
                await save();
                if (attempt >= 1 || !error.message.includes('Divergence')) throw error;
                console.log(preset, profile, round, name, 'rejetée, reprise :', error.message);
              }
            }
            fieldHash ??= raw.field.hash;
            const summary = summarizeBudget(raw.ranges, raw.calls);
            const steps = raw.substeps.filter((s) => s !== null);
            const iv = raw.raf.slice(1).map((t, i) => t - raw.raf[i]).sort((a, b) => a - b);
            const row = { preset, profile, round, variant: name, loadBefore, loadAfter: os.loadavg(), meta,
              field: raw.field, sameField: raw.field.hash === fieldHash, startTime: raw.startTime, endTime: raw.simulationTime, steps: raw.steps,
              oneStepPerFrame: steps.length === raw.raf.length && steps.every((s) => s === 1),
              gpu: summary, fps: iv.length * 1000 / (raw.raf.at(-1) - raw.raf[0]), medianIntervalMs: median(iv),
              params: raw.params, solver: raw.solver, bloomScale: raw.bloomScale, fireLight: raw.fireLight, heatHaze: raw.heatHaze, detailNoise: raw.detailNoise, smokeLook: raw.smokeLook, detailFlow: raw.detailFlow, canvas: raw.canvas, visibility: raw.visibility, errors: errors.slice() };
            report.runs.push(row);
            const file = `raw/${preset}-${profile}-${round}-${name}.json`;
            await writeFile(join(out, file), JSON.stringify({ ranges: raw.ranges, calls: raw.calls, raf: raw.raf, substeps: raw.substeps }));
            row.rawFile = file;
            console.log(preset, profile, round, name, 'union', summary.unionMedianMs?.toFixed(2), 'marche', summary.marchMedianMs?.toFixed(2),
              'somme', summary.sumMedianMs?.toFixed(2), row.sameField ? 'champ=' : 'CHAMP≠', row.oneStepPerFrame ? '1 pas/img' : 'PAS≠', `charge ${loadBefore[0].toFixed(1)}`);
            await save();
          }
        }
        assert.deepEqual(errors, []);
      } finally { await withTimeout(context.close(), 30000, 'Contexte Chrome non fermé en 30 s.').catch((error) => console.log(error.message)); }
    }
  } finally {
    process.off('SIGINT', stop); process.off('SIGTERM', stop);
    try { await withTimeout(browser?.close() ?? Promise.resolve(), 30000, 'Chrome non fermé en 30 s.'); } catch (error) { console.log(error.message); }
    release?.();
    report.endedAt = new Date().toISOString();
    await save();
  }
}

const median = (values) => { const s = [...values].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };

if (import.meta.url === `file://${process.argv[1]}`) await main();
