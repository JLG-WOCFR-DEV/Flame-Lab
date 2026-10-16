#!/usr/bin/env node
/**
 * Cold-liquid browser campaign. A running dev/preview server is required.
 * This script never starts a server, changes requestAnimationFrame, or reads
 * GPU state between the three explicit diagnostic checkpoints.
 *
 * Examples:
 *   node scripts/liquids/run-liquid-browser-campaign.mjs --url http://127.0.0.1:5199
 *   node scripts/liquids/run-liquid-browser-campaign.mjs --url http://127.0.0.1:5199 --grid 64 --frames 120 --headless
 *
 * The held-command interval is counted in native browser rAF callbacks. It
 * does not promise a fixed number of physics steps: requested dose is compared
 * with the solver's measured integrated time and requested/accepted/rejected
 * ledger at the checkpoint after pause.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function argument(name, fallback = undefined) {
  const index = process.argv.indexOf(`--${name}`);
  return index < 0 ? fallback : process.argv[index + 1];
}

const stamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
const outputDirectory = resolve(argument('out', `validation-artifacts/liquid-browser-${stamp}`));
const urlText = argument('url');
const grid = Number(argument('grid', '128'));
const heldFrames = Number(argument('frames', '120'));
const pauseFrames = Number(argument('pause-frames', '30'));
const rateLitresPerSecond = Number(argument('rate-lps', '0.5'));
const material = argument('material', 'water');
const thermalMode = argument('thermal', 'cold');
const materials = material === 'both' ? ['water', 'fuel'] : [material];
const headless = process.argv.includes('--headless');
const checkSwitches = process.argv.includes('--check-switches');
const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const runtimeSources = [
  'src/liquids/LiquidGpuSolver.ts','src/liquids/LiquidVisualRenderer.ts','src/liquids/shaders/LiquidVisualShaders.ts',
  'src/liquids/shaders/LiquidKernels.ts',
  'src/liquids/shaders/LiquidThermalKernels.ts',
  'src/liquids/shaders/LiquidThermalForces.ts',
  'src/liquids/scene.ts',
  'src/liquids/commands.ts',
  'src/components/LiquidViewport.tsx',
  'src/components/LiquidLab.tsx',
  'src/liquid-lab.css',
];
const limits = {
  fractionTolerance: 0.000001,
  solidFractionTolerance: 0.000001,
  massRelativeTolerance: 0.0001,
  massAbsoluteMillilitres: 0.0001,
  ledgerAbsoluteMillilitres: 0.0001,
  ledgerRelativeTolerance: 0.0001,
  requestedRateHeuristicTolerance: 0.2,
  pausedTimeToleranceSeconds: 0.000001,
  maxCfl: 0.45 * (1 + 0.00001),
  maxDivergenceDt: 0.00001,
};

const report = {
  schema: 'flame-lab-liquid-browser-campaign-v1',
  startedAt: new Date().toISOString(),
  url: urlText ?? null,
  config: { grid, heldFrames, pauseFrames, rateLitresPerSecond, material, thermalMode, headless, checkSwitches, limits },
  browser: null,
  sourceSha256: null,
  checkpoints: [],
  checks: [],
  screenshots: [],
  console: [],
  pageErrors: [],
  dose: null,
  frameTiming: null,
  ok: false,
  error: null,
};

function ensure(condition, label, details = undefined) {
  report.checks.push({ label, ok: Boolean(condition), details });
  if (!condition) throw new Error(`${label}${details === undefined ? '' : `: ${JSON.stringify(details)}`}`);
}

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

async function sourceHashes(archive = false) {
  const fileHashes = {};
  const combined = createHash('sha256');
  for (const relativePath of runtimeSources) {
    const contents = await readFile(join(sourceRoot, relativePath));
    if (archive) {
      const target = join(outputDirectory, 'source-before', relativePath);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, contents);
    }
    fileHashes[relativePath] = createHash('sha256').update(contents).digest('hex');
    combined.update(relativePath).update('\0').update(contents).update('\0');
  }
  const script = await readFile(fileURLToPath(import.meta.url));
  if (archive) {
    const target = join(outputDirectory, 'source-before/scripts/liquids/run-liquid-browser-campaign.mjs');
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, script);
  }
  return {
    runtime: combined.digest('hex'),
    script: createHash('sha256').update(script).digest('hex'),
    files: fileHashes,
  };
}

async function waitNativeFrames(page, count) {
  await page.evaluate((frames) => new Promise((resolveFrames, rejectFrames) => {
    if (typeof requestAnimationFrame !== 'function') {
      rejectFrames(new Error('requestAnimationFrame natif indisponible.'));
      return;
    }
    let remaining = frames;
    const next = () => {
      remaining -= 1;
      if (remaining <= 0) resolveFrames();
      else requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
  }), count);
}

/** One explicit GPU readback through the mounted liquid test API. */
async function checkpoint(page, label) {
  const sample = await page.evaluate(async (name) => {
    const api = window.__FLAME_LAB_LIQUID_TEST_API__;
    if (!api) throw new Error('API liquide démontée avant le bilan.');
    const snapshot = await api.diagnostic();
    if (!snapshot) throw new Error('Bilan liquide absent.');
    const { width, height, alphaW, alphaF, solid, u, v } = snapshot;
    const cells = width * height;
    if (alphaW.length !== cells || alphaF.length !== cells || solid.length !== cells) {
      throw new Error('Dimensions des champs liquides incohérentes.');
    }
    let minWater = Infinity;
    let maxWater = -Infinity;
    let minFuel = Infinity;
    let maxFuel = -Infinity;
    let maxMixture = -Infinity;
    let maxSolidLiquid = 0;
    let solidCells = 0;
    let nonFinite = 0;
    for (let i = 0; i < cells; i += 1) {
      const water = alphaW[i];
      const fuel = alphaF[i];
      if (!Number.isFinite(water) || !Number.isFinite(fuel)) nonFinite += 1;
      minWater = Math.min(minWater, water);
      maxWater = Math.max(maxWater, water);
      minFuel = Math.min(minFuel, fuel);
      maxFuel = Math.max(maxFuel, fuel);
      maxMixture = Math.max(maxMixture, water + fuel);
      if (solid[i]) {
        solidCells += 1;
        maxSolidLiquid = Math.max(maxSolidLiquid, Math.abs(water), Math.abs(fuel));
      }
    }
    for (const field of [u, v]) {
      for (let i = 0; i < field.length; i += 1) {
        if (!Number.isFinite(field[i])) nonFinite += 1;
      }
    }
    const committedFields = [alphaW, alphaF, u, v,
      ...Object.values(snapshot.thermal?.fields ?? {})];
    const committedBytes = new Uint8Array(committedFields.reduce((sum, field) => sum + field.byteLength, 0));
    let offset = 0;
    for (const field of committedFields) {
      committedBytes.set(new Uint8Array(field.buffer, field.byteOffset, field.byteLength), offset);
      offset += field.byteLength;
    }
    const fieldSha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', committedBytes)),
      byte => byte.toString(16).padStart(2, '0')).join('');
    let thermal = null;
    if (snapshot.thermal) {
      const totals = {};
      let invalidThermalValues = 0;
      for (const [key, values] of Object.entries(snapshot.thermal.fields)) {
        let sum = 0;
        for (const value of values) {
          if (!Number.isFinite(value) || value < 0) invalidThermalValues++;
          sum += value;
        }
        totals[key] = sum;
      }
      thermal = { mode: snapshot.thermal.mode, ledger: snapshot.thermal.ledger,
        diagnostics: snapshot.thermal.diagnostics, totals, invalidThermalValues };
    }
    return {
      label: name,
      capturedAt: new Date().toISOString(),
      width, height, dx: snapshot.dx, dy: snapshot.dy, depth: snapshot.depth,
      time: snapshot.time, steps: snapshot.steps,
      ledger: snapshot.ledger,
      diagnostics: snapshot.diagnostics,
      capabilities: snapshot.capabilities,
      fieldSha256,
      thermal,
      fields: {
        minWater, maxWater, minFuel, maxFuel, maxMixture,
        maxSolidLiquid, solidCells, nonFinite,
        uLength: u.length, vLength: v.length,
      },
    };
  }, label);
  report.checkpoints.push(sample);
  return sample;
}

function checkFields(sample) {
  const { fields } = sample;
  ensure(sample.width === grid && sample.height === grid * 0.75,
    `${sample.label}: grille attendue`, { width: sample.width, height: sample.height, grid });
  ensure(finiteNumber(sample.time) && sample.time >= 0 && Number.isInteger(sample.steps) && sample.steps >= 0,
    `${sample.label}: temps et pas valides`, { time: sample.time, steps: sample.steps });
  ensure(fields.nonFinite === 0, `${sample.label}: champs finis`, fields.nonFinite);
  ensure(fields.solidCells > 0, `${sample.label}: bac solide présent`, fields.solidCells);
  ensure(fields.minWater >= -limits.fractionTolerance && fields.maxWater <= 1 + limits.fractionTolerance
    && fields.minFuel >= -limits.fractionTolerance && fields.maxFuel <= 1 + limits.fractionTolerance
    && fields.maxMixture <= 1 + limits.fractionTolerance,
  `${sample.label}: fractions bornées`, fields);
  ensure(fields.maxSolidLiquid <= limits.solidFractionTolerance,
    `${sample.label}: cellules solides sèches`, fields.maxSolidLiquid);
  ensure(sample.diagnostics.halt === false && sample.diagnostics.flag === 0,
    `${sample.label}: solveur sans arrêt`, sample.diagnostics);
  ensure(sample.diagnostics.pressureFailure === 0
    && sample.diagnostics.maxCfl <= limits.maxCfl
    && sample.diagnostics.maxDivergenceDt <= limits.maxDivergenceDt,
  `${sample.label}: CFL, pression et divergence bornés`, sample.diagnostics);
  ensure(finiteNumber(sample.diagnostics.maxCfl)
    && finiteNumber(sample.diagnostics.pressureResidual2)
    && finiteNumber(sample.ledger.displacedAirKg),
  `${sample.label}: diagnostics finis`, sample.diagnostics);
  ensure(thermalMode === 'cold' ? sample.thermal === null : sample.thermal?.mode === thermalMode,
    `${sample.label}: modèle thermique attendu`);
  if (sample.thermal) {
    ensure(sample.thermal.invalidThermalValues === 0, `${sample.label}: inventaires thermiques finis et positifs`);
    ensure(Object.values(sample.thermal.diagnostics).every(finiteNumber), `${sample.label}: diagnostics thermiques finis`);
  }
}

function checkLedger(sample) {
  const ledger = sample.ledger;
  for (const material of ['Water', 'Fuel']) {
    const requested = ledger[`requested${material}M3`];
    const accepted = ledger[`accepted${material}M3`];
    const rejected = ledger[`rejected${material}M3`];
    const present = ledger[`present${material}M3`];
    const out = ledger[`out${material}M3`];
    const initial = ledger[`initial${material}M3`];
    const residual = ledger[`residual${material}M3`];
    ensure([requested, accepted, rejected, present, out, initial, residual].every(finiteNumber),
      `${sample.label}: ledger ${material} fini`);
    ensure([requested, accepted, rejected, present, out, initial].every(value => value >= -1e-8),
      `${sample.label}: ledger ${material} non négatif`);
    const ledgerToleranceM3 = Math.max(limits.ledgerAbsoluteMillilitres / 1_000_000,
      limits.ledgerRelativeTolerance * requested);
    ensure(Math.abs(requested - accepted - rejected) <= ledgerToleranceM3,
      `${sample.label}: demandé = admis + rejeté (${material})`,
      { requested, accepted, rejected, toleranceM3: ledgerToleranceM3 });
    const massBoundM3 = Math.max(limits.massAbsoluteMillilitres / 1_000_000,
      limits.massRelativeTolerance * (initial + accepted));
    ensure(Math.abs(residual) <= massBoundM3,
      `${sample.label}: résidu de masse ${material}`, { residual, massBoundM3 });
  }
}

async function main() {
  report.sourceSha256 = await sourceHashes(true);
  ensure(typeof urlText === 'string' && urlText.length > 0, 'URL du serveur requise (--url)');
  const serverUrl = new URL(urlText);
  ensure(['http:', 'https:'].includes(serverUrl.protocol), 'URL HTTP(S) requise', serverUrl.protocol);
  ensure(grid === 64 || grid === 128, 'Grille prise en charge', grid);
  ensure(['water', 'fuel', 'both'].includes(material), 'Matière prise en charge', material);
  ensure(['cold', 'reactive-v1'].includes(thermalMode), 'Modèle thermique pris en charge', thermalMode);
  ensure(Number.isInteger(heldFrames) && heldFrames >= 10 && heldFrames <= 600,
    'Nombre de frames tenu entre 10 et 600', heldFrames);
  ensure(Number.isInteger(pauseFrames) && pauseFrames >= 2 && pauseFrames <= 300,
    'Nombre de frames de pause entre 2 et 300', pauseFrames);
  ensure(finiteNumber(rateLitresPerSecond) && rateLitresPerSecond >= 0.05 && rateLitresPerSecond <= 5,
    'Débit entre 0,05 et 5 L/s', rateLitresPerSecond);

  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch (error) {
    throw new Error(`Dépendance playwright absente : ${error instanceof Error ? error.message : String(error)}`);
  }

  const browser = await chromium.launch({
    channel: 'chrome',
    headless,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-features=TranslateUI'],
  });
  let page = null;
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    page = await context.newPage();
    page.setDefaultTimeout(120_000);
    page.on('console', (message) => {
      if (report.console.length < 120) report.console.push(`[${message.type()}] ${message.text().slice(0, 500)}`);
    });
    page.on('pageerror', (error) => report.pageErrors.push(String(error?.message ?? error).slice(0, 500)));
    page.on('crash', () => report.pageErrors.push('Renderer process crashed.'));
    await page.goto(serverUrl.href, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    report.browser = await page.evaluate(() => ({
      userAgent: navigator.userAgent,
      webgpuAvailable: Boolean(navigator.gpu),
      secureContext: window.isSecureContext,
      nativeRafAvailable: typeof requestAnimationFrame === 'function',
    }));
    report.browser.chromeVersion = browser.version();
    ensure(report.browser.webgpuAvailable && report.browser.secureContext,
      'Chrome WebGPU disponible en contexte sûr', report.browser);
    ensure(report.browser.nativeRafAvailable, 'rAF natif disponible');

    // Backend switching first preserves the current Volume3D scene. Wait for
    // its runtime to be ready so the requested capture can actually succeed.
    await page.waitForFunction(() => {
      const state = window.__FLAME_LAB_TEST_API__?.getState();
      return state?.status.phase === 'ready' && state.sceneBusy === false;
    }, null, { timeout: 90_000 });
    console.log('[liquid-browser-campaign] Initial runtime ready; selecting Planar2D.');
    await page.getByRole('radio', { name: 'Atelier Liquides expérimentaux' }).click();
    await page.waitForFunction(() => window.__FLAME_LAB_TEST_API__?.getState().backend === 'planar2d', null, { timeout: 30_000 });
    await page.waitForFunction(() => Boolean(window.__FLAME_LAB_LIQUID_TEST_API__), null, { timeout: 90_000 });
    await page.evaluate(async () => {
      const api = window.__FLAME_LAB_LIQUID_TEST_API__;
      await Promise.race([
        api.waitUntilReady(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout initialisation liquide.')), 90_000)),
      ]);
    });
    ensure(await page.evaluate(() => window.__FLAME_LAB_LIQUID_TEST_API__?.getState().ready === true),
      'API liquide prête');

    const advanced = page.locator('details.liquid-lab__advanced');
    if (!(await advanced.evaluate((element) => element.open))) await advanced.locator('summary').click();
    if (grid === 64) {
      await page.getByLabel('Grille', { exact: true }).selectOption('64');
      await page.getByRole('button', { name: 'Appliquer et réinitialiser', exact: true }).click();
      await waitNativeFrames(page, 2);
      await page.evaluate(async () => {
        const api = window.__FLAME_LAB_LIQUID_TEST_API__;
        await Promise.race([
          api.waitUntilReady(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout grille 64×48.')), 90_000)),
        ]);
      });
    }
    if (thermalMode === 'reactive-v1') {
      await page.getByRole('button', { name: 'Chaleur et combustion · expérimental', exact: true }).click();
      await waitNativeFrames(page, 2);
      await page.waitForFunction(() => window.__FLAME_LAB_LIQUID_TEST_API__?.getState().ready === true,
        null, { timeout: 90_000 });
    }
    const settings = await page.evaluate(() => window.__FLAME_LAB_LIQUID_TEST_API__.getState());
    report.scene = { name: settings.scene.name, domain: settings.scene.domain, flowModel: settings.scene.flowModel,
      thermalMode: settings.scene.thermalMode };
    ensure(settings.scene.domain.nx === grid && settings.scene.domain.ny === grid * 0.75,
      'Scène et grille sélectionnées', settings.scene.domain);
    ensure(settings.ready, 'Solveur prêt après choix de grille');

    await page.evaluate(() => window.__FLAME_LAB_LIQUID_TEST_API__.pause(true));
    await page.waitForFunction(() => window.__FLAME_LAB_LIQUID_TEST_API__?.getState().paused === true);
    await waitNativeFrames(page, 2);
    const dry = await checkpoint(page, 'bac-vide');
    console.log('[liquid-browser-campaign] Empty-basin checkpoint captured.');
    checkFields(dry);
    checkLedger(dry);
    ensure(Math.abs(dry.ledger.presentWaterM3) <= 1e-8 && Math.abs(dry.ledger.presentFuelM3) <= 1e-8,
      'Bac initial vide', dry.ledger);

    await page.evaluate(() => window.__FLAME_LAB_LIQUID_TEST_API__.pause(false));
    await page.waitForFunction(() => window.__FLAME_LAB_LIQUID_TEST_API__?.getState().paused === false);
    await waitNativeFrames(page, 2);
    const held = materials.map((tool, index) => ({
      pointerId: 101 + index, tool, x: materials.length === 1 ? 1 : 0.8 + 0.4 * index, y: 1.2,
      radius: 0.05, litresPerSecond: rateLitresPerSecond, ignitionWatts: 0,
    }));
    report.frameTiming = await page.evaluate(async ({ command, frames }) => {
      const api = window.__FLAME_LAB_LIQUID_TEST_API__;
      const frameIntervals = [];
      const started = performance.now();
      let previous = started;
      api.setHeldCommands(command);
      try {
        await new Promise((resolveFrames, rejectFrames) => {
          if (typeof requestAnimationFrame !== 'function') {
            rejectFrames(new Error('requestAnimationFrame natif indisponible.'));
            return;
          }
          let remaining = frames;
          const next = () => {
            const now = performance.now();
            frameIntervals.push(now - previous);
            previous = now;
            remaining -= 1;
            if (remaining <= 0) resolveFrames();
            else requestAnimationFrame(next);
          };
          requestAnimationFrame(next);
        });
      } finally {
        api.setHeldCommands([]);
        api.pause(true);
      }
      frameIntervals.sort((a, b) => a - b);
      return {
        elapsedMs: previous - started,
        samples: frameIntervals.length,
        medianMs: frameIntervals[Math.floor(frameIntervals.length / 2)],
        p95Ms: frameIntervals[Math.min(frameIntervals.length - 1, Math.floor(frameIntervals.length * 0.95))],
        maxMs: frameIntervals.at(-1),
        scope: 'Native rAF intervals during the held command; no GPU timestamp query or per-frame readback.',
      };
    }, { command: held, frames: heldFrames });
    await page.waitForFunction(() => window.__FLAME_LAB_LIQUID_TEST_API__?.getState().paused === true);
    await waitNativeFrames(page, 2);
    const dosed = await checkpoint(page, `${material}-apres-versement`);
    console.log('[liquid-browser-campaign] Pouring checkpoint captured.');
    checkFields(dosed);
    checkLedger(dosed);
    const integratedSeconds = dosed.time - dry.time;
    const doseByMaterial = Object.fromEntries(materials.map(name => {
      const suffix = name === 'water' ? 'WaterM3' : 'FuelM3';
      const delta = key => dosed.ledger[key + suffix] - dry.ledger[key + suffix];
      return [name, { requestedM3: delta('requested'), acceptedM3: delta('accepted'), rejectedM3: delta('rejected') }];
    }));
    const totalDose = key => Object.values(doseByMaterial).reduce((sum, dose) => sum + dose[key], 0);
    const requestedM3 = totalDose('requestedM3');
    const acceptedM3 = totalDose('acceptedM3');
    const rejectedM3 = totalDose('rejectedM3');
    const expectedAtIntegratedTimeM3 = integratedSeconds * rateLitresPerSecond * materials.length / 1000;
    report.dose = {
      heldFrames, integratedSeconds, steps: dosed.steps - dry.steps,
      rateLitresPerSecond, requestedM3, acceptedM3, rejectedM3,
      doseByMaterial,
      expectedAtIntegratedTimeM3,
      requestedToIntegratedTimeRatio: expectedAtIntegratedTimeM3 > 0
        ? requestedM3 / expectedAtIntegratedTimeM3 : null,
      rateComparison: 'Heuristique seulement : le temps intégré inclut les rAF de transition sans commande.',
      rateWithinHeuristicTolerance: expectedAtIntegratedTimeM3 > 0
        ? Math.abs(requestedM3 - expectedAtIntegratedTimeM3)
          <= Math.max(1e-6, limits.requestedRateHeuristicTolerance * expectedAtIntegratedTimeM3)
        : false,
    };
    ensure(integratedSeconds > 0 && dosed.steps > dry.steps,
      'Temps GPU réellement intégré pendant le versement', report.dose);
    ensure(Object.values(doseByMaterial).every(dose => dose.requestedM3 > 0 && dose.acceptedM3 > 0),
      'Chaque matière effectivement demandée et admise', report.dose);

    const screenshot = join(outputDirectory, `liquid-${material}.png`);
    await page.screenshot({ path: screenshot });
    report.screenshots.push(screenshot);
    await waitNativeFrames(page, pauseFrames);
    const paused = await checkpoint(page, 'pause-stable');
    checkFields(paused);
    checkLedger(paused);
    ensure(paused.steps === dosed.steps
      && Math.abs(paused.time - dosed.time) <= limits.pausedTimeToleranceSeconds,
    'Pause sans pas ni avance physique', { before: { time: dosed.time, steps: dosed.steps }, after: { time: paused.time, steps: paused.steps } });
    ensure(paused.ledger.requestedWaterM3 === dosed.ledger.requestedWaterM3
      && paused.ledger.requestedFuelM3 === dosed.ledger.requestedFuelM3,
      'Pause sans dose différée');
    ensure(paused.fieldSha256 === dosed.fieldSha256, 'Champs engagés inchangés en pause');
    if (checkSwitches) {
      report.runtimeSwitches = [];
      const waitBackendReady = async backend => {
        await page.waitForFunction(expected => {
          const state = window.__FLAME_LAB_TEST_API__?.getState();
          return state?.backend === expected && state.status.phase === 'ready' && !state.sceneBusy;
        }, backend, { timeout: 90_000 });
      };
      await page.getByRole('radio', { name: 'Atelier Volume 3D' }).click();
      await waitBackendReady('volume3d');
      ensure(await page.evaluate(() => !window.__FLAME_LAB_LIQUID_TEST_API__),
        'API liquide libérée après passage3D');
      report.runtimeSwitches.push('Volume3D restored and ready');
      await page.getByRole('radio', { name: 'Atelier Flamme 2D' }).click();
      await page.waitForFunction(() => window.__FLAME_LAB_TEST_API__?.getState().backend === 'planar2d');
      await waitBackendReady('planar2d');
      ensure(await page.evaluate(() => !window.__FLAME_LAB_LIQUID_TEST_API__),
        'API liquide libérée dans le mode flamme historique');
      report.runtimeSwitches.push('Planar2D historical flame ready');
      await page.getByRole('radio', { name: 'Atelier Liquides expérimentaux' }).click();
      await page.waitForFunction(() => window.__FLAME_LAB_LIQUID_TEST_API__?.getState().ready === true,
        null, { timeout: 90_000 });
      report.runtimeSwitches.push('Planar2D liquids remounted and ready');
      console.log('[liquid-browser-campaign] Mode-switch smoke complete.');
    }
    ensure(report.pageErrors.length === 0, 'Aucune exception navigateur', report.pageErrors);
    ensure(!report.console.some(line => /(?:WGSL|shader|pipeline|WebGPU|GPUValidationError).*(?:error|fail|invalid)|(?:error|fail|invalid).*(?:WGSL|shader|pipeline|WebGPU)/i.test(line)),
      'Aucune erreur de compilation ou validation WebGPU', report.console.filter(line => /WGSL|shader|WebGPU/i.test(line)));
    report.sourceSha256After = await sourceHashes();
    ensure(JSON.stringify(report.sourceSha256After) === JSON.stringify(report.sourceSha256),
      'Sources de la campagne inchangées pendant la mesure');
    report.ok = true;
  } catch (error) {
    if (page) {
      try {
        const screenshot = join(outputDirectory, 'liquid-failure.png');
        await page.screenshot({ path: screenshot, timeout: 5000 });
        report.screenshots.push(screenshot);
      } catch {
        // A crashed renderer cannot provide a screenshot; the JSON still records failure.
      }
    }
    throw error;
  } finally {
    await browser.close().catch(() => undefined);
  }
}

await mkdir(outputDirectory, { recursive: true });
try {
  await main();
} catch (error) {
  report.error = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  await writeFile(join(outputDirectory, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`[liquid-browser-campaign] ${report.ok ? 'PASS' : 'FAIL'} · ${join(outputDirectory, 'report.json')}`);
  if (report.error) console.error(report.error);
}
