#!/usr/bin/env node
/**
 * Cold-water rest campaign on the existing Flame Lab server. Real headless
 * Chrome, native rAF, and one explicit GPU diagnostic after each 120 rAF batch.
 * No server is started here, and this script never replaces requestAnimationFrame.
 *
 * node scripts/liquids/run-liquid-rest-campaign.mjs --url http://127.0.0.1:5199 --grid 64
 * node scripts/liquids/run-liquid-rest-campaign.mjs --url http://127.0.0.1:5199 --grid 128 --seconds 60
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function argument(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index < 0 ? fallback : process.argv[index + 1];
}

const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const fixturePath = 'scripts/liquids/fixtures/cold-water-rest.json';
const scriptPath = 'scripts/liquids/run-liquid-rest-campaign.mjs';
const sourceFiles = [
  'src/liquids/LiquidGpuSolver.ts','src/liquids/LiquidVisualRenderer.ts','src/liquids/shaders/LiquidVisualShaders.ts',
  'src/liquids/shaders/LiquidKernels.ts',
  'src/liquids/shaders/LiquidThermalKernels.ts',
  'src/liquids/shaders/LiquidThermalForces.ts',
  'src/liquids/scene.ts',
  'src/liquids/commands.ts',
  'src/components/LiquidViewport.tsx',
  'src/components/LiquidLab.tsx',
  'src/liquid-lab.css',
  fixturePath,
  scriptPath,
];
const stamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
const outputDirectory = resolve(argument('out', `validation-artifacts/liquid-rest-${stamp}`));
const urlText = argument('url');
const grid = Number(argument('grid', '64'));
const seconds = Number(argument('seconds', '60'));
const maxWallMinutes = Number(argument('max-wall-minutes', '45'));
const maxSteps = Number(argument('max-steps', '250000'));
const framesPerCheckpoint = 120;
const limits = {
  massRelative: 0.001, // 0.1% target in the 2D roadmap for 60 s at rest.
  massAbsoluteM3: 1e-10,
  fraction: 1e-6,
  solidLiquid: 1e-6,
  maxCfl: 0.45 * (1 + 1e-5),
  maxDivergenceDt: 1e-5,
};
const report = {
  schema: 'flame-lab-liquid-rest-campaign-v1',
  startedAt: new Date().toISOString(), url: urlText ?? null,
  config: { grid, seconds, maxWallMinutes, maxSteps, framesPerCheckpoint, fixturePath, limits, headless: true },
  browser: null, scene: null, sourceSha256Before: null, sourceSha256After: null,
  checkpoints: [], checks: [], screenshots: [], console: [], pageErrors: [],
  summary: null, ok: false, error: null,
};

function ensure(condition, label, details) {
  report.checks.push({ label, ok: Boolean(condition), details });
  if (!condition) throw new Error(`${label}${details === undefined ? '' : `: ${JSON.stringify(details)}`}`);
}

function finiteNumber(value) { return typeof value === 'number' && Number.isFinite(value); }

async function sourceHashes(archive = false) {
  const files = {};
  const combined = createHash('sha256');
  for (const relativePath of sourceFiles) {
    const content = await readFile(join(sourceRoot, relativePath));
    if (archive) {
      const target = join(outputDirectory, 'source-before', relativePath);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content);
    }
    files[relativePath] = createHash('sha256').update(content).digest('hex');
    combined.update(relativePath).update('\0').update(content).update('\0');
  }
  return { combined: combined.digest('hex'), files };
}

async function waitNativeFrames(page, count) {
  await page.evaluate(frames => new Promise((resolveFrames, rejectFrames) => {
    if (typeof requestAnimationFrame !== 'function') return rejectFrames(new Error('rAF natif indisponible.'));
    let remaining = frames;
    const timeout = setTimeout(() => rejectFrames(new Error('rAF bloqué pendant une tranche de 120 frames.')), 120_000);
    const next = () => {
      remaining -= 1;
      if (remaining <= 0) { clearTimeout(timeout); resolveFrames(); }
      else requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
  }), count);
}

async function waitLiquidReady(page) {
  await page.waitForFunction(() => window.__FLAME_LAB_LIQUID_TEST_API__?.getState().ready === true,
    null, { timeout: 90_000 });
  await page.evaluate(async () => window.__FLAME_LAB_LIQUID_TEST_API__.waitUntilReady());
}

/** One user/test-triggered GPU readback; never called from a rAF callback. */
async function checkpoint(page, label, batch) {
  const sample = await page.evaluate(async ({ name, sequence }) => {
    const api = window.__FLAME_LAB_LIQUID_TEST_API__;
    if (!api) throw new Error('API liquide absente au checkpoint.');
    const snapshot = await api.diagnostic();
    if (!snapshot) throw new Error('Snapshot liquide absent.');
    const { width, height, alphaW, alphaF, solid, u, v } = snapshot;
    if (alphaW.length !== width * height || alphaF.length !== width * height || solid.length !== width * height) {
      throw new Error('Dimensions de champs incohérentes.');
    }
    let minWater = Infinity;
    let maxWater = -Infinity;
    let minFuel = Infinity;
    let maxFuel = -Infinity;
    let maxMixture = -Infinity;
    let maxSolidLiquid = 0;
    let solidCells = 0;
    let nonFinite = 0;
    for (let i = 0; i < width * height; i += 1) {
      const water = alphaW[i];
      const fuel = alphaF[i];
      if (!Number.isFinite(water) || !Number.isFinite(fuel)) nonFinite += 1;
      minWater = Math.min(minWater, water);
      maxWater = Math.max(maxWater, water);
      minFuel = Math.min(minFuel, fuel);
      maxFuel = Math.max(maxFuel, fuel);
      maxMixture = Math.max(maxMixture, water + fuel);
      if (solid[i]) { solidCells += 1; maxSolidLiquid = Math.max(maxSolidLiquid, Math.abs(water), Math.abs(fuel)); }
    }
    const velocity = {};
    for (const [name, field] of [['u', u], ['v', v]]) {
      let maxAbs = 0;
      let sumSquares = 0;
      for (const value of field) {
        if (!Number.isFinite(value)) nonFinite += 1;
        maxAbs = Math.max(maxAbs, Math.abs(value));
        sumSquares += value * value;
      }
      velocity[name] = { maxAbsMps: maxAbs, rmsMps: Math.sqrt(sumSquares / field.length), faces: field.length };
    }
    return {
      label: name, batch: sequence, capturedAt: new Date().toISOString(),
      width, height, dx: snapshot.dx, dy: snapshot.dy, depth: snapshot.depth,
      time: snapshot.time, steps: snapshot.steps, ledger: snapshot.ledger,
      diagnostics: snapshot.diagnostics, capabilities: snapshot.capabilities,
      thermalMode: snapshot.thermal?.mode ?? 'cold',
      fields: { minWater, maxWater, minFuel, maxFuel, maxMixture, maxSolidLiquid, solidCells, nonFinite },
      velocity,
    };
  }, { name: label, sequence: batch });
  report.checkpoints.push(sample);
  ensure(sample.width === grid && sample.height === grid * 0.75,
    `${label}: grille attendue`, [sample.width, sample.height]);
  ensure(sample.thermalMode === 'cold', `${label}: modèle froid`, sample.thermalMode);
  ensure(finiteNumber(sample.time) && Number.isInteger(sample.steps) && sample.steps >= 0,
    `${label}: temps et pas valides`, [sample.time, sample.steps]);
  ensure(sample.fields.nonFinite === 0 && sample.fields.solidCells > 0,
    `${label}: champs finis et bac solide présent`, sample.fields);
  ensure(sample.fields.minWater >= -limits.fraction && sample.fields.maxWater <= 1 + limits.fraction
    && sample.fields.minFuel >= -limits.fraction && sample.fields.maxFuel <= 1 + limits.fraction
    && sample.fields.maxMixture <= 1 + limits.fraction,
  `${label}: fractions bornées`, sample.fields);
  ensure(sample.fields.maxSolidLiquid <= limits.solidLiquid,
    `${label}: solides secs`, sample.fields.maxSolidLiquid);
  ensure(sample.diagnostics.flag === 0 && sample.diagnostics.halt === false,
    `${label}: solveur sans halt`, sample.diagnostics);
  ensure(sample.diagnostics.pressureFailure === 0 && finiteNumber(sample.diagnostics.maxCfl)
    && sample.diagnostics.maxCfl <= limits.maxCfl
    && finiteNumber(sample.diagnostics.maxDivergenceDt)
    && sample.diagnostics.maxDivergenceDt <= limits.maxDivergenceDt,
  `${label}: CFL et divergence bornés`, sample.diagnostics);
  ensure(finiteNumber(sample.velocity.u.maxAbsMps) && finiteNumber(sample.velocity.u.rmsMps)
    && finiteNumber(sample.velocity.v.maxAbsMps) && finiteNumber(sample.velocity.v.rmsMps),
  `${label}: vitesses finies`, sample.velocity);
  // Velocity is reported, not gated as a hydrostatic certificate.
  return sample;
}

async function screenshot(page, name) {
  const path = join(outputDirectory, name);
  await page.screenshot({ path });
  report.screenshots.push(path);
}

async function main() {
  ensure(typeof urlText === 'string' && urlText.length > 0, 'URL du serveur requise (--url)');
  const serverUrl = new URL(urlText);
  ensure(['http:', 'https:'].includes(serverUrl.protocol), 'URL HTTP(S) requise');
  ensure(grid === 64 || grid === 128, 'Grille 64 ou 128 requise', grid);
  ensure(finiteNumber(seconds) && seconds > 0 && seconds <= 120, 'Durée simulée entre 0 et 120 s', seconds);
  ensure(finiteNumber(maxWallMinutes) && maxWallMinutes > 0 && maxWallMinutes <= 240,
    'Limite murale entre 0 et 240 min', maxWallMinutes);
  ensure(Number.isInteger(maxSteps) && maxSteps >= Math.ceil(seconds * 120) && maxSteps <= 2_000_000,
    'Limite de pas suffisante et bornée', maxSteps);
  const fixture = JSON.parse(await readFile(join(sourceRoot, fixturePath), 'utf8'));
  ensure(fixture.schemaVersion === 2 && fixture.thermalMode === 'cold' && fixture.domain.nx === 64
    && fixture.domain.ny === 48 && fixture.initial.length === 1 && fixture.initial[0].material === 'water',
  'Fixture de repos froide attendue', { name: fixture.name, domain: fixture.domain });
  const scene = grid === 64 ? fixture : {
    ...fixture, name: `${fixture.name} · 128 × 96`,
    domain: { ...fixture.domain, nx: 128, ny: 96 },
  };
  report.scene = { name: scene.name, domain: scene.domain, thermalMode: scene.thermalMode, initial: scene.initial };

  let chromium;
  try { ({ chromium } = await import('playwright')); }
  catch (error) { throw new Error(`Dépendance playwright absente : ${String(error)}`); }
  const browser = await chromium.launch({ channel: 'chrome', headless: true,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-features=TranslateUI'] });
  let page = null;
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    page = await context.newPage();
    page.setDefaultTimeout(120_000);
    page.on('console', message => {
      if (report.console.length < 120) report.console.push(`[${message.type()}] ${message.text().slice(0, 500)}`);
    });
    page.on('pageerror', error => report.pageErrors.push(String(error?.message ?? error).slice(0, 500)));
    page.on('crash', () => report.pageErrors.push('Renderer process crashed.'));
    await page.goto(serverUrl.href, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    report.browser = await page.evaluate(() => ({ userAgent: navigator.userAgent,
      webgpuAvailable: Boolean(navigator.gpu), secureContext: window.isSecureContext,
      nativeRafAvailable: typeof requestAnimationFrame === 'function' }));
    report.browser.chromeVersion = browser.version();
    ensure(report.browser.webgpuAvailable && report.browser.secureContext && report.browser.nativeRafAvailable,
      'Chrome WebGPU et rAF disponibles', report.browser);

    // The backend switch captures Volume3D state; wait until that state is ready.
    await page.waitForFunction(() => {
      const state = window.__FLAME_LAB_TEST_API__?.getState();
      return state?.status.phase === 'ready' && state.sceneBusy === false;
    }, null, { timeout: 90_000 });
    await page.getByRole('radio', { name: 'Atelier Liquides expérimentaux' }).click();
    await page.waitForFunction(() => window.__FLAME_LAB_TEST_API__?.getState().backend === 'planar2d');
    await waitLiquidReady(page);
    const panel = page.locator('.liquid-lab__panel');
    await panel.getByRole('button', { name: 'Pause', exact: true }).click();
    await page.waitForFunction(() => window.__FLAME_LAB_LIQUID_TEST_API__?.getState().paused === true);
    const fileInput = panel.getByLabel('Fichier de scène liquide');
    await fileInput.setInputFiles({ name: 'cold-water-rest.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(scene)) });
    await panel.locator('.liquid-lab__import').getByRole('button', { name: 'Appliquer et réinitialiser', exact: true }).click();
    await waitNativeFrames(page, 2);
    await waitLiquidReady(page);
    const settings = await page.evaluate(() => window.__FLAME_LAB_LIQUID_TEST_API__.getState());
    ensure(settings.scene.name === scene.name && settings.scene.thermalMode === 'cold'
      && settings.scene.domain.nx === grid && settings.paused && settings.ready,
    'Fixture importée via l’UI en pause', settings);
    const initial = await checkpoint(page, 'repos-initial', 0);
    ensure(initial.ledger.initialWaterM3 > 0 && initial.ledger.initialFuelM3 === 0,
      'Stock initial d’eau non nul, sans carburant', initial.ledger);
    await screenshot(page, 'liquid-rest-initial.png');

    await panel.getByRole('button', { name: 'Reprendre', exact: true }).click();
    await page.waitForFunction(() => window.__FLAME_LAB_LIQUID_TEST_API__?.getState().paused === false);
    const startedWallMs = Date.now();
    let previous = initial;
    let stalledBatches = 0;
    let batch = 0;
    while (previous.time - initial.time < seconds) {
      ensure(Date.now() - startedWallMs <= maxWallMinutes * 60_000,
        'Limite de temps mural respectée', { elapsedMinutes: (Date.now() - startedWallMs) / 60_000, maxWallMinutes });
      ensure(previous.steps - initial.steps < maxSteps,
        'Limite de pas respectée', { steps: previous.steps - initial.steps, maxSteps });
      batch += 1;
      await waitNativeFrames(page, framesPerCheckpoint);
      const current = await checkpoint(page, `repos-${String(batch).padStart(4, '0')}`, batch);
      ensure(current.time >= previous.time && current.steps >= previous.steps,
        'Horloge et pas monotones', { previous: [previous.time, previous.steps], current: [current.time, current.steps] });
      stalledBatches = current.steps === previous.steps ? stalledBatches + 1 : 0;
      ensure(stalledBatches < 3, 'Progression physique non bloquée sur trois tranches',
        { stalledBatches, time: current.time, steps: current.steps });
      console.log(`[liquid-rest] ${grid}×${grid * 0.75} · ${current.time.toFixed(3)} s / ${seconds} s · ${current.steps} pas`);
      previous = current;
    }
    await page.evaluate(() => window.__FLAME_LAB_LIQUID_TEST_API__.pause(true));
    await page.waitForFunction(() => window.__FLAME_LAB_LIQUID_TEST_API__?.getState().paused === true);
    await waitNativeFrames(page, 2);
    const final = await checkpoint(page, 'repos-final-pause', batch + 1);
    ensure(final.time - initial.time >= seconds, 'Durée simulée demandée atteinte',
      { initial: initial.time, final: final.time, seconds });
    ensure(final.steps - initial.steps <= maxSteps, 'Limite finale de pas respectée', final.steps - initial.steps);
    const initialWater = initial.ledger.initialWaterM3;
    const presentDrift = final.ledger.presentWaterM3 - initial.ledger.presentWaterM3;
    const massToleranceM3 = Math.max(limits.massAbsoluteM3, limits.massRelative * initialWater);
    ensure(finiteNumber(final.ledger.residualWaterM3)
      && Math.abs(final.ledger.residualWaterM3) <= massToleranceM3,
    `Résidu de masse eau après au moins ${seconds} s simulées dans la cible 0,1 %`,
    { residualWaterM3: final.ledger.residualWaterM3, massToleranceM3 });
    ensure(finiteNumber(presentDrift) && Math.abs(presentDrift) <= massToleranceM3
      && finiteNumber(final.ledger.outWaterM3) && final.ledger.outWaterM3 <= massToleranceM3,
    'Stock au repos et sortie bornés à 0,1 %', { presentDriftM3: presentDrift,
      outWaterM3: final.ledger.outWaterM3, massToleranceM3 });
    report.summary = {
      targetSimulatedSeconds: seconds, integratedSeconds: final.time - initial.time,
      steps: final.steps - initial.steps, batches: batch,
      elapsedWallSeconds: (Date.now() - startedWallMs) / 1000,
      initialWaterM3: initialWater, initialPresentWaterM3: initial.ledger.presentWaterM3,
      finalPresentWaterM3: final.ledger.presentWaterM3, presentDriftM3: presentDrift,
      outWaterM3: final.ledger.outWaterM3, residualWaterM3: final.ledger.residualWaterM3,
      massToleranceM3,
      peakObservedAbsUMps: Math.max(...report.checkpoints.map(item => item.velocity.u.maxAbsMps)),
      peakObservedAbsVMps: Math.max(...report.checkpoints.map(item => item.velocity.v.maxAbsMps)),
      velocityInterpretation: 'Staggered-face velocities in m/s, reported without a hydrostatic acceptance threshold.',
      hydrostaticCertified: false,
    };
    await screenshot(page, 'liquid-rest-final.png');
    ensure(report.pageErrors.length === 0, 'Aucune exception navigateur', report.pageErrors);
    ensure(!report.console.some(line => /(?:WGSL|shader|pipeline|WebGPU|GPUValidationError).*(?:error|fail|invalid)|(?:error|fail|invalid).*(?:WGSL|shader|pipeline|WebGPU)/i.test(line)),
      'Aucune erreur WebGPU/shader', report.console.filter(line => /WGSL|shader|WebGPU/i.test(line)));
    report.ok = true;
  } catch (error) {
    if (page) {
      try { await screenshot(page, 'liquid-rest-failure.png'); }
      catch { /* A crashed renderer cannot provide a screenshot. */ }
    }
    throw error;
  } finally {
    await browser.close().catch(() => undefined);
  }
}

await mkdir(outputDirectory, { recursive: true });
try {
  report.sourceSha256Before = await sourceHashes(true);
  await main();
} catch (error) {
  report.error = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  report.ok = false;
  process.exitCode = 1;
} finally {
  try {
    report.sourceSha256After = await sourceHashes();
    const unchanged = report.sourceSha256After.combined === report.sourceSha256Before?.combined;
    report.checks.push({ label: 'Sources inchangées pendant la campagne', ok: unchanged });
    if (!unchanged) {
      report.ok = false;
      report.error ??= 'Sources modifiées pendant la campagne.';
      process.exitCode = 1;
    }
  } catch (error) {
    report.ok = false;
    report.error ??= `SHA final indisponible : ${String(error)}`;
    process.exitCode = 1;
  }
  report.finishedAt = new Date().toISOString();
  await writeFile(join(outputDirectory, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`[liquid-rest] ${report.ok ? 'PASS' : 'FAIL'} · ${join(outputDirectory, 'report.json')}`);
  if (report.error) console.error(report.error);
}
