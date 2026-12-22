// C176.3: test local bellows stoking on ?foyer=buches (60, 180, 240, 420 s),
// 3 vorticity perturbations on the recovery instant, and 4 negative controls
// (wet log, cold witness, empty air, mid-blow recipe switch). Headless Chrome only.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { getPreset } from '../../src/core/presets.ts';
import { installClock } from '../recipes/capture.mjs';
import { HIDE_UI, QUALITY, benchUrl } from '../recipes/config.mjs';

const { values: args } = parseArgs({ options: {
  port: { type: 'string', default: '5767' },
  out: { type: 'string', default: 'artifacts/refonte/C176' },
  times: { type: 'string', default: '60,180,240,420' },
  'sheet-only': { type: 'boolean', default: false },
  // The controls alone need only the 180 s row (--times 180).
  'controls-only': { type: 'boolean', default: false },
} });

const OUT = resolve(args.out);
const TIMES = args.times.split(',').map(Number).sort((a, b) => a - b);
await mkdir(OUT, { recursive: true });
const CAMERA = getPreset('bois').camera;
const NEAR = { position: [0.85, 0.45, 1.05], target: [0, 0.16, 0], fov: 40 };

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
});

const report = {
  lot: 'C176.3',
  browser: browser.version(),
  date: new Date().toISOString(),
  times: {},
  vorticitySeeds: [],
  negativeControls: {},
  errors: [],
};

async function openBench(variant = 'buches', withClock = true) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(180000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack ?? e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(benchUrl(Number(args.port), 'bois', undefined, { ...QUALITY, maxSubsteps: 2 }));
  url.searchParams.set('tier', 'M');
  if (variant) url.searchParams.set('foyer', variant);
  await page.goto(url.href);
  await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && window.__FLAME_TRACE__);
  await page.addStyleTag({ content: HIDE_UI });
  if (withClock) {
    await page.evaluate(installClock, { camera: CAMERA, overrides: null, stepsPerFrame: 2 });
  }
  return { context, page, errors };
}

async function readWoodSummary(page, center = null, radius = 0.26) {
  return page.evaluate(async ({ center, radius }) => {
    const core = window.__FLAME_CORE__;
    const solver = core.solverForTools;
    const field = solver.woodField;
    if (!field) return null;
    const [bx, by, bz] = field.dims;
    const stride = bx * 4;
    const h = solver.grid.cellSize;
    const { min } = solver.bounds;
    const o0 = field.offset;
    let totalWood = 0, totalReleased = 0, localReleased = 0, localThetaSum = 0, localCount = 0;
    let hotCells = 0, eligibleCells = 0, maxTheta = 0;
    let bestTarget = null, bestScore = -1;
    const r2 = radius * radius;
    for (let z = 0; z < bz; z++) {
      const data = await core.renderer.backend.copyTextureToBuffer(field.texture, 0, 0, bx, by, z);
      for (let y = 0; y < by; y++) {
        for (let x = 0; x < bx; x++) {
          const o = y * stride + x * 4;
          const w = data[o], theta = data[o + 1], e = data[o + 2], c = data[o + 3];
          if (!(w > 0) && !(c > 0)) continue;
          const wx = min.x + (o0[0] + x + 0.5) * h;
          const wy = min.y + (o0[1] + y + 0.5) * h;
          const wz = min.z + (o0[2] + z + 0.5) * h;
          totalWood += w;
          totalReleased += e;
          if (theta > maxTheta) maxTheta = theta;
          if (theta >= 0.35 || e > 5e-4) hotCells += 1;
          if (w > 0.05 && theta > 0.28) {
            eligibleCells += 1;
            const score = (e > 0 ? 0.5 : 0) + theta * Math.min(1, w / 0.2);
            if (score > bestScore && wy > 0.06) {
              bestScore = score;
              bestTarget = [wx, wy, wz];
            }
          }
          if (center) {
            const dx = wx - center[0], dy = wy - center[1], dz = wz - center[2];
            if (dx * dx + dy * dy + dz * dz <= r2) {
              localReleased += e;
              localThetaSum += theta;
              localCount += 1;
            }
          }
        }
      }
    }
    const priming = core.recipeBrushes.filter((b) => b.enabled && b.fuelRate > 0).length;
    return {
      priming,
      totalWood: Number(totalWood.toFixed(3)),
      totalReleased: Number(totalReleased.toFixed(4)),
      localReleased: Number(localReleased.toFixed(4)),
      localMeanTheta: localCount > 0 ? Number((localThetaSum / localCount).toFixed(4)) : 0,
      hotCells,
      eligibleCells,
      maxTheta: Number(maxTheta.toFixed(4)),
      bestTarget,
    };
  }, { center, radius });
}

async function nearShot(page) {
  await page.evaluate((pose) => { const c = window.__FLAME_CORE__; c.setCameraPose(pose); c.renderFrame(); c.renderFrame(); }, NEAR);
  const shot = await page.screenshot();
  await page.evaluate((pose) => { const c = window.__FLAME_CORE__; c.setCameraPose(pose); c.renderFrame(); }, CAMERA);
  return shot.toString('base64');
}

function summarizePair(t, target, start, w, b) {
  const summary = {
    target,
    eligibleCells: start.eligibleCells,
    primingAfter: b.t20.priming,
    start,
    witness: w,
    bellows: b,
    delta08LocalReleased: Number((b.t08.localReleased - w.t08.localReleased).toFixed(4)),
    delta20LocalReleased: Number((b.t20.localReleased - w.t20.localReleased).toFixed(4)),
    delta20Theta: Number((b.t20.localMeanTheta - w.t20.localMeanTheta).toFixed(4)),
    decayAfterRelease: b.t40.localReleased < b.t20.localReleased || b.t40.localMeanTheta < b.t20.localMeanTheta,
    woodNeverGrew: b.t20.totalWood <= start.totalWood && b.t40.totalWood <= b.t20.totalWood,
  };
  console.log(`[C176.3] ${t}s elig=${summary.eligibleCells} rel0.8: ${w.t08.localReleased}→${b.t08.localReleased} (${summary.delta08LocalReleased}) rel2: ${w.t20.localReleased}→${b.t20.localReleased} θΔ=${summary.delta20Theta} rel4=${b.t40.localReleased} decay=${summary.decayAfterRelease}`);
  return summary;
}

async function runBellows(t, target, vorticity = null) {
  const active = await openBench('buches');
  if (vorticity !== null) {
    await active.page.evaluate((v) => window.__FLAME_CORE__.applyOverrides({ flow: { vorticity: v } }), vorticity);
  }
  await active.page.evaluate((s) => window.__RECIPES__.advance(s), t);
  const start = await readWoodSummary(active.page, target, 0.26);
  await active.page.evaluate((point) => {
    window.__FLAME_CORE__.setToolInput({ tool: 'souffle', active: true, point, cameraForward: [0, -0.35, -1] });
  }, target);
  await active.page.evaluate((s) => window.__RECIPES__.advance(s), t + 0.8);
  const t08 = await readWoodSummary(active.page, target, 0.26);
  await active.page.evaluate((s) => window.__RECIPES__.advance(s), t + 2.0);
  const t20 = await readWoodSummary(active.page, target, 0.26);
  const shot = vorticity === null ? await nearShot(active.page) : null;
  await active.page.evaluate(() => window.__FLAME_CORE__.setToolInput(null));
  await active.page.evaluate((s) => window.__RECIPES__.advance(s), t + 4.0);
  const t40 = await readWoodSummary(active.page, target, 0.26);
  report.errors.push(...active.errors);
  await active.context.close();
  return { start, states: { t08, t20, t40 }, shot };
}

async function runWitness(t, target, vorticity) {
  const w = await openBench('buches');
  await w.page.evaluate((v) => window.__FLAME_CORE__.applyOverrides({ flow: { vorticity: v } }), vorticity);
  await w.page.evaluate((s) => window.__RECIPES__.advance(s), t);
  const start = await readWoodSummary(w.page, target, 0.26);
  await w.page.evaluate((s) => window.__RECIPES__.advance(s), t + 0.8);
  const t08 = await readWoodSummary(w.page, target, 0.26);
  await w.page.evaluate((s) => window.__RECIPES__.advance(s), t + 2.0);
  const t20 = await readWoodSummary(w.page, target, 0.26);
  await w.page.evaluate((s) => window.__RECIPES__.advance(s), t + 4.0);
  const t40 = await readWoodSummary(w.page, target, 0.26);
  report.errors.push(...w.errors);
  await w.context.close();
  return { start, states: { t08, t20, t40 } };
}

const tiles = [];
try {
  // 1. Single continuous witness page across all requested timestamps (identical deterministic trajectory).
  const witnessData = {};
  {
    const witness = await openBench('buches');
    for (const t of TIMES) {
      await witness.page.evaluate((s) => window.__RECIPES__.advance(s), t);
      const probe = await readWoodSummary(witness.page);
      const target = probe.bestTarget ?? [0, 0.14, 0];
      const start = await readWoodSummary(witness.page, target, 0.26);
      await witness.page.evaluate((s) => window.__RECIPES__.advance(s), t + 0.8);
      const t08 = await readWoodSummary(witness.page, target, 0.26);
      await witness.page.evaluate((s) => window.__RECIPES__.advance(s), t + 2.0);
      const t20 = await readWoodSummary(witness.page, target, 0.26);
      const shot = await nearShot(witness.page);
      await witness.page.evaluate((s) => window.__RECIPES__.advance(s), t + 4.0);
      const t40 = await readWoodSummary(witness.page, target, 0.26);
      witnessData[t] = { target, start, states: { t08, t20, t40 }, shot };
    }
    report.errors.push(...witness.errors);
    await witness.context.close();
  }

  // 2. Bellows branches targeting the exact witness target at each instant.
  for (const t of TIMES) {
    const w = witnessData[t];
    const b = await runBellows(t, w.target);
    const summary = summarizePair(t, w.target, w.start, w.states, b.states);
    report.times[t] = summary;
    tiles.push({ label: `${t} s · témoin (débit ${w.states.t20.localReleased})`, data: w.shot });
    tiles.push({ label: `${t} s · souffle 2 s (débit ${b.states.t20.localReleased})`, data: b.shot });
  }

  // 3. Reproducibility across 3 vorticity perturbations on the best recovery instant (180 or 240 s).
  if (!args['sheet-only']) {
  const recoveryCandidates = [180, 240].filter((t) => report.times[t]);
  const recoveryTime = recoveryCandidates.sort((a, b) => report.times[b].delta20LocalReleased - report.times[a].delta20LocalReleased)[0] ?? 180;
  const recoveryTarget = report.times[recoveryTime]?.target ?? [0, 0.14, 0];
  for (const vorticity of args['controls-only'] ? [] : [2.2, 2.5, 2.8]) {
    const w = await runWitness(recoveryTime, recoveryTarget, vorticity);
    const b = await runBellows(recoveryTime, recoveryTarget, vorticity);
    const summary = summarizePair(recoveryTime, recoveryTarget, w.start, w.states, b.states);
    report.vorticitySeeds.push({
      vorticity,
      at: recoveryTime,
      delta08LocalReleased: summary.delta08LocalReleased,
      delta20LocalReleased: summary.delta20LocalReleased,
      delta20Theta: summary.delta20Theta,
      decayAfterRelease: summary.decayAfterRelease,
    });
  }

  // One page at a time: four side by side exhaust the GPU timestamp buffers of macOS (seen on 22/12).
  for (const run of [
  // 4. Negative control 1: wet log before blowing at 180 s.
  async () => {
    const sess = await openBench('buches');
    await sess.page.evaluate((s) => window.__RECIPES__.advance(s), 180);
    const target = report.times[180]?.target ?? (await readWoodSummary(sess.page)).bestTarget ?? [0, 0.14, 0];
    await sess.page.evaluate((from) => {
      const core = window.__FLAME_CORE__;
      const v = core.camera.position.clone().set(...from).project(core.camera);
      const aim = core.pickWater(v.x, v.y);
      core.setToolInput({ tool: 'eau', active: true, point: aim?.impact.point ?? from, cameraForward: [0, 0, -1] });
    }, target);
    await sess.page.evaluate((s) => window.__RECIPES__.advance(s), 181.5);
    const afterWater = await readWoodSummary(sess.page, target, 0.26);
    await sess.page.evaluate((point) => {
      window.__FLAME_CORE__.setToolInput({ tool: 'souffle', active: true, point, cameraForward: [0, -0.35, -1] });
    }, target);
    await sess.page.evaluate((s) => window.__RECIPES__.advance(s), 183.5);
    const afterBlow = await readWoodSummary(sess.page, target, 0.26);
    report.negativeControls.wetLog = {
      afterWaterLocalReleased: afterWater.localReleased,
      afterBlowLocalReleased: afterBlow.localReleased,
      delta: Number((afterBlow.localReleased - afterWater.localReleased).toFixed(4)),
    };
    report.errors.push(...sess.errors);
    await sess.context.close();
  },

  // 5. Negative control 2: cold witness (?foyer=temoin-froid) stays cold under bellows.
  async () => {
    const sess = await openBench('temoin-froid');
    await sess.page.evaluate((s) => window.__RECIPES__.advance(s), 2);
    await sess.page.evaluate(() => {
      window.__FLAME_CORE__.setToolInput({ tool: 'souffle', active: true, point: [0, 0.11, 0], cameraForward: [0, -0.3, -1] });
    });
    await sess.page.evaluate((s) => window.__RECIPES__.advance(s), 4);
    const cold = await readWoodSummary(sess.page, [0, 0.11, 0], 0.26);
    report.negativeControls.coldWitness = cold;
    report.errors.push(...sess.errors);
    await sess.context.close();
  },

  // 6. Negative control 3: blowing into empty air far from the logs at 180 s.
  async () => {
    const target = report.times[180]?.target ?? [0, 0.14, 0];
    const sess = await openBench('buches');
    await sess.page.evaluate((s) => window.__RECIPES__.advance(s), 180);
    await sess.page.evaluate(() => {
      window.__FLAME_CORE__.setToolInput({ tool: 'souffle', active: true, point: [0.38, 1.4, 0.35], cameraForward: [0, 0, -1] });
    });
    await sess.page.evaluate((s) => window.__RECIPES__.advance(s), 182);
    const emptyAir = await readWoodSummary(sess.page, target, 0.26);
    const witnessLocalReleased = report.times[180]?.witness.t20.localReleased ?? 0;
    report.negativeControls.emptyAir = {
      emptyAirLocalReleased: emptyAir.localReleased,
      witnessLocalReleased,
      delta: Number((emptyAir.localReleased - witnessLocalReleased).toFixed(4)),
    };
    report.errors.push(...sess.errors);
    await sess.context.close();
  },

  // 7. Negative control 4: recipe switch mid-blow (bois -> torche) on live clock (no installClock guard).
  async () => {
    const sess = await openBench('buches', false);
    await sess.page.evaluate(() => {
      window.__FLAME_CORE__.setToolInput({ tool: 'souffle', active: true, point: [0, 0.14, 0], cameraForward: [0, -0.3, -1] });
    });
    await sess.page.waitForTimeout(400);
    await sess.page.evaluate(() => window.__FLAME_CORE__.setPreset('torche'));
    await sess.page.waitForTimeout(600);
    const presetAfter = await sess.page.evaluate(() => window.__FLAME_CORE__.presetId);
    report.negativeControls.midBlowSwitch = { ok: sess.errors.length === 0 && presetAfter === 'torche', presetAfter };
    report.errors.push(...sess.errors);
    await sess.context.close();
  },
  ]) await run();
  }

  // 8. Build contact sheet PNG (4 rows × 2 cols) inside an isolated blank page.
  const sheetPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const sheetBase64 = await sheetPage.evaluate(async (tiles) => {
    const tw = 640, th = 400, cols = 2, rows = Math.ceil(tiles.length / cols);
    const canvas = document.createElement('canvas');
    canvas.width = tw * cols;
    canvas.height = th * rows;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0b0b0e';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < tiles.length; i++) {
      const img = new Image();
      img.src = `data:image/png;base64,${tiles[i].data}`;
      await img.decode();
      const x = (i % cols) * tw, y = Math.floor(i / cols) * th;
      ctx.drawImage(img, x, y, tw, th);
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(x, y, tw, 30);
      ctx.fillStyle = '#f5f2eb';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText(tiles[i].label, x + 12, y + 21);
    }
    return canvas.toDataURL('image/png').split(',')[1];
  }, tiles);
  await sheetPage.close();
  await writeFile(join(OUT, 'souffle-planche.png'), Buffer.from(sheetBase64, 'base64'));
} finally {
  await browser.close();
  if (!args['sheet-only']) await writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}

assert.deepEqual(report.errors, [], 'Erreurs page/console pendant C176.3');
if (!args['sheet-only']) {
  assert.equal(report.negativeControls.coldWitness.totalReleased, 0, 'Le témoin froid ne doit rien libérer');
  assert.equal(report.negativeControls.midBlowSwitch.ok, true, 'La bascule de recette en plein souffle doit réussir');
}
const anyEligible = [180, 240].some((t) => (report.times[t]?.eligibleCells ?? 0) > 0);
console.log(`[C176.3] Terminé (${anyEligible ? 'cellules éligibles présentes' : 'AUCUNE cellule éligible'}), ${args['sheet-only'] ? `planche ${join(OUT, 'souffle-planche.png')}` : `rapport ${join(OUT, 'report.json')}`}`);
