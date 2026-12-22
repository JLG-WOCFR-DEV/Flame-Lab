// C182: observational cold-smoke verification, surveillance captures for non-C37 recipes,
// and 2 s fixed + 2 s orbit temporal replay at 60 steps/s on Fumée and Bois.
// Usage: npm run c182:check -- --port 5767 --out artifacts/refonte/C182
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { PNG, indicators } from '../recipes/analysis.mjs';
import { coolSmokeIndicators, comparePlumeCoverage } from '../recipes/cool-smoke.mjs';
import { RECIPES, VIEWPORT } from '../recipes/config.mjs';
import { getPreset } from '../../src/core/presets.ts';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { waitForCampaignLock } from './render-budget-analysis.mjs';

const HIDE_UI = 'body * { visibility: hidden !important; } canvas#flame-viewport { visibility: visible !important; }';
const FULL_CAL = { roi: [160, 80, 1120, 820], smokeRoi: [160, 80, 1120, 620], blueRoi: null, ceiling: [80, 120] };

const { values } = parseArgs({ options: { port: { type: 'string', default: '5767' }, out: { type: 'string', default: 'artifacts/refonte/C182' } } });
const port = Number(values.port), out = resolve(values.out);
assert.ok(Number.isInteger(port) && port >= 5200);
await mkdir(out, { recursive: true });
const base = `http://127.0.0.1:${port}`;

function downsampleTile(src, tw, th) {
  const out = Buffer.alloc(tw * th * 4);
  for (let y = 0; y < th; y++) {
    const sy = Math.floor((y / th) * src.height);
    for (let x = 0; x < tw; x++) {
      const sx = Math.floor((x / tw) * src.width);
      const si = (sy * src.width + sx) * 4;
      const di = (y * tw + x) * 4;
      out[di] = src.data[si]; out[di + 1] = src.data[si + 1]; out[di + 2] = src.data[si + 2]; out[di + 3] = 255;
    }
  }
  return out;
}

function buildStrip(tiles, tileW = 256, tileH = 180) {
  const cols = 4;
  const rows = Math.max(1, Math.ceil(tiles.length / cols));
  const sheet = new PNG({ width: cols * tileW, height: rows * tileH });
  for (let i = 0; i < sheet.data.length; i += 4) { sheet.data[i] = 12; sheet.data[i + 1] = 12; sheet.data[i + 2] = 16; sheet.data[i + 3] = 255; }
  tiles.forEach((tile, idx) => {
    const ox = (idx % cols) * tileW, oy = Math.floor(idx / cols) * tileH;
    const pixels = downsampleTile(tile, tileW, tileH);
    for (let y = 0; y < tileH; y++) {
      pixels.copy(sheet.data, ((oy + y) * sheet.width + ox) * 4, y * tileW * 4, (y + 1) * tileW * 4);
    }
  });
  return sheet;
}

function temporalDiff(a, b, cal) {
  const [x0, y0, x1, y1] = cal.roi;
  let sum = 0, count = 0;
  for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
    const i = (y * a.width + x) * 4;
    sum += (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2])) / 3;
    count++;
  }
  return Number((sum / Math.max(1, count)).toFixed(3));
}

async function installBench() {
  const core = window.__FLAME_CORE__;
  core.stop(); core.start = () => {};
  core.setFramingOffset(0);
  core.resetSimulation();
  const nextRaf = () => new Promise((r) => requestAnimationFrame(() => r()));
  window.__C182__ = {
    async advance(steps, renderEvery = 12) {
      for (let i = 0; i < steps; i++) {
        core.stepSimulation();
        if (i % renderEvery === 0 || i >= steps - 2) {
          core.volume.jitterFrozen = true;
          core.volume.render(core.solver.simulationTime);
          await nextRaf();
        }
      }
      return core.solverForTools.simulationTime;
    },
    async still(smokeOn) {
      if (smokeOn !== null) core.setSmokeLook?.(smokeOn);
      core.volume.invalidateDecorLight?.();
      for (let k = 0; k < 2; k++) {
        core.volume.jitterFrozen = true;
        core.volume.render(core.solver.simulationTime);
        await nextRaf();
      }
    },
    setCamera(pose) {
      core.setCameraPose(pose);
      core.volume.jitterFrozen = true;
      core.volume.render(core.solver.simulationTime);
    },
    detonate() { core.detonate?.(); },
    cameraPose() { return core.getCameraPose(); },
    async reset() { core.resetSimulation(); core.volume.invalidateDecorLight?.(); core.volume.jitterFrozen = true; core.volume.render(0); await nextRaf(); },
    cutSources() { core.solver.setBrushes([]); },
  };
}

const release = await waitForCampaignLock(() => acquireCampaignLock('C182 fumée froide et temporel'), { timeoutMs: 300000 });
let browser;
const report = {
  lot: 'C182',
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  startedAt: new Date().toISOString(),
  fumee: { instants: [] },
  explosion: {},
  chalumeau: {},
  surveillance: {},
  temporal: {},
  errors: [],
};

try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  const openPage = async (preset, extra = '') => {
    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('pageerror', (e) => report.errors.push(`${preset}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') report.errors.push(`${preset}: ${m.text()}`); });
    await page.goto(`${base}/?tier=M&preset=${preset}${extra}`);
    await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && document.querySelector('.studio')?.dataset.phase === 'ready', null, { timeout: 120000 });
    await page.addStyleTag({ content: HIDE_UI });
    await page.evaluate(installBench);
    const shoot = async (name) => PNG.sync.read(await page.screenshot({ path: join(out, `${name}.png`) }));
    return { context, page, shoot };
  };

  // 1. Fumée: compare without vs with C178 across 12, 20, 40, 50 s (20/40 reference, 12/50 held out).
  const fumeeCal = RECIPES.fumee;
  {
    const { context, page, shoot } = await openPage('fumee');
    try {
      await page.evaluate((cam) => window.__C182__.setCamera(cam), fumeeCal.camera);
      await page.evaluate(() => window.__C182__.still(false));
      const bg = await shoot('fumee-bg');
      const targets = [12, 20, 40, 50];
      let doneSteps = 0;
      for (const sec of targets) {
        const want = sec * 60;
        await page.evaluate((n) => window.__C182__.advance(n, 30), want - doneSteps);
        doneSteps = want;
        await page.evaluate(() => window.__C182__.still(false));
        const offPng = await shoot(`fumee-${sec}s-sans`);
        await page.evaluate(() => window.__C182__.still(true));
        const onPng = await shoot(`fumee-${sec}s-avec`);
        const histOff = indicators(offPng, bg, 'fumee', fumeeCal);
        const histOn = indicators(onPng, bg, 'fumee', fumeeCal);
        const coolOff = coolSmokeIndicators(offPng, bg, 'fumee', fumeeCal);
        const coolOn = coolSmokeIndicators(onPng, bg, 'fumee', fumeeCal);
        const entry = {
          time: sec,
          role: sec === 20 || sec === 40 ? 'annotated-check' : 'held-out',
          historicalNeutralSmoke: { off: histOff.smokeArea, on: histOn.smokeArea },
          coolSmoke: { off: coolOff, on: coolOn },
          plumeCoverageDelta: comparePlumeCoverage(coolOn, coolOff, 0.10),
        };
        report.fumee.instants.push(entry);
        console.log(`C182 fumee ${sec}s (${entry.role}): neutral ${histOff.smokeArea}→${histOn.smokeArea}, plume ${coolOff.plumeArea}→${coolOn.plumeArea} (cool=${coolOn.coolSmokeArea}), edge ${coolOff.edgeContrast}→${coolOn.edgeContrast}`);
      }
    } finally { await context.close(); }
  }

  // 2. Explosion (pre-flash, flash, post-flash) + Chalumeau negative control.
  {
    const { context, page, shoot } = await openPage('explosion');
    try {
      await page.evaluate(() => window.__C182__.still(true));
      const bg = await shoot('explosion-bg');
      await page.evaluate(() => window.__C182__.advance(60, 15));
      await page.evaluate(() => window.__C182__.detonate());
      await page.evaluate(() => window.__C182__.advance(8, 2));
      await page.evaluate(() => window.__C182__.still(true));
      const flash = await shoot('explosion-flash');
      await page.evaluate(() => window.__C182__.advance(90, 15));
      await page.evaluate(() => window.__C182__.still(true));
      const post = await shoot('explosion-post');
      report.explosion = {
        flash: coolSmokeIndicators(flash, bg, 'explosion', FULL_CAL),
        post: coolSmokeIndicators(post, bg, 'explosion', FULL_CAL),
      };
      console.log(`C182 explosion: flash clipped=${report.explosion.flash.clippedHighlights}, post plume=${report.explosion.post.plumeArea} (cool=${report.explosion.post.coolSmokeArea})`);
    } finally { await context.close(); }
  }
  {
    const { context, page, shoot } = await openPage('chalumeau');
    try {
      await page.evaluate(() => window.__C182__.still(false));
      const bg = await shoot('chalumeau-bg');
      await page.evaluate(() => window.__C182__.advance(180, 30));
      await page.evaluate(() => window.__C182__.still(false));
      const img = await shoot('chalumeau-180');
      report.chalumeau = coolSmokeIndicators(img, bg, 'chalumeau', FULL_CAL);
      console.log(`C182 chalumeau (témoin bleu): coolSmoke=${report.chalumeau.coolSmokeArea}, neutral=${report.chalumeau.neutralSmokeArea}, plume=${report.chalumeau.plumeArea}`);
    } finally { await context.close(); }
  }

  // 3. Surveillance cases for the other 5 non-C37 recipes.
  for (const [id, steps] of [['cabane', 240], ['festival', 180], ['couloir', 120], ['arene', 180], ['tornade', 240]]) {
    const { context, page, shoot } = await openPage(id);
    try {
      await page.evaluate(() => window.__C182__.still(null));
      const bg = await shoot(`surv-${id}-bg`);
      await page.evaluate((n) => window.__C182__.advance(n, 30), steps);
      await page.evaluate(() => window.__C182__.still(null));
      const img = await shoot(`surv-${id}`);
      report.surveillance[id] = { steps, ...coolSmokeIndicators(img, bg, id, FULL_CAL) };
      console.log(`C182 surveillance ${id}: plume=${report.surveillance[id].plumeArea}, clipped=${report.surveillance[id].clippedHighlights}`);
    } finally { await context.close(); }
  }

  // 4. Temporal replay: 2 s fixed camera + 2 s orbit at 60 steps/s on Fumée and Bois.
  const stripTiles = [];
  for (const id of ['fumee', 'bois']) {
    const { context, page, shoot } = await openPage(id);
    try {
      const cal = RECIPES[id];
      const baseCam = getPreset(id).camera;
      await page.evaluate((cam) => window.__C182__.setCamera(cam), baseCam);
      await page.evaluate(() => window.__C182__.still(null));
      const bg = await shoot(`temp-${id}-bg`);
      await page.evaluate(() => window.__C182__.advance(360, 30)); // warm to 6 s

      const fixedDiffs = [], orbitDiffs = [];
      let prev = null;
      for (let k = 0; k < 4; k++) { // 2 s fixed, sample every 0.5 s (30 steps)
        await page.evaluate(() => window.__C182__.advance(30, 10));
        await page.evaluate(() => window.__C182__.still(null));
        const frame = await shoot(`temp-${id}-fix-${k}`);
        if (k === 0 || k === 3) stripTiles.push(frame);
        if (prev) fixedDiffs.push(temporalDiff(prev, frame, cal));
        prev = frame;
      }

      const [px, py, pz] = baseCam.position;
      const [tx, ty, tz] = baseCam.target;
      const dx = px - tx, dz = pz - tz;
      const rad = Math.hypot(dx, dz), a0 = Math.atan2(dz, dx);
      for (let k = 1; k <= 4; k++) { // 2 s orbit (90° sweep)
        const angle = a0 + (k / 4) * (Math.PI / 2);
        await page.evaluate((pose) => window.__C182__.setCamera(pose), {
          ...baseCam, position: [tx + Math.cos(angle) * rad, py, tz + Math.sin(angle) * rad],
        });
        await page.evaluate(() => window.__C182__.advance(30, 10));
        await page.evaluate(() => window.__C182__.still(null));
        const frame = await shoot(`temp-${id}-orb-${k}`);
        if (k === 2 || k === 4) stripTiles.push(frame);
        if (prev) orbitDiffs.push(temporalDiff(prev, frame, cal));
        prev = frame;
      }

      // Extinction check: cut sources and verify decay 1 s later.
      await page.evaluate(() => window.__C182__.cutSources());
      await page.evaluate(() => window.__C182__.advance(60, 15));
      await page.evaluate(() => window.__C182__.still(null));
      const cutImg = await shoot(`temp-${id}-after-cut`);
      const cutStats = coolSmokeIndicators(cutImg, bg, id, cal);
      const lastClip = coolSmokeIndicators(prev, bg, id, cal).clippedHighlights;
      report.temporal[id] = { fixedDiffs, orbitDiffs, clippedAtOrbitEnd: lastClip, afterCut1s: cutStats };
      console.log(`C182 temporal ${id}: fixed=${fixedDiffs}, orbit=${orbitDiffs}, afterCutPlume=${cutStats.plumeArea}, clipped=${lastClip}`);
    } finally { await context.close(); }
  }

  const strip = buildStrip(stripTiles);
  await writeFile(join(out, 'bande-temporelle.png'), PNG.sync.write(strip));
} finally {
  await browser?.close();
  release();
  report.endedAt = new Date().toISOString();
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
if (report.errors.length) {
  console.error('C182 erreurs:', report.errors);
  process.exitCode = 1;
}
