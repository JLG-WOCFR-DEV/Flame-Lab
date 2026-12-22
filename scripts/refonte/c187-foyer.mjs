// C187: bark, charcoal, coal bed and stones of the burning logs (?foyer=buches), headless Chrome, real GPU, grid M.
//   views: four cameras at each age (new look; `--bois c171` for the drawing of before), one page per age group, in parallel;
//   tools: water on a hot log and on the coals, then the bellows, then a reset: heat of the bed read on the CPU, one image each;
//   cost: GPU time of the scene pass at 60 s, same frozen image, old and new pages measured in turn (A/B then B/A).
// Usage (Portly server first): npm run c187:foyer:browser -- --port 5311 [--mode views,tools,cost] [--ages 8+60,180,240,420] [--tier M] [--out dir]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values: args } = parseArgs({ options: { port: { type: 'string', default: '5767' }, out: { type: 'string', default: 'artifacts/refonte/C187/vues' },
  mode: { type: 'string', default: 'views,tools,cost' }, ages: { type: 'string', default: '8+60,180,240,420' }, tier: { type: 'string', default: 'M' },
  bois: { type: 'string', default: 'c187' }, size: { type: 'string', default: '1000x640' } } });
const out = resolve(args.out); await mkdir(out, { recursive: true });
const [width, height] = args.size.split('x').map(Number), modes = args.mode.split(',');
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-webgpu-developer-features'] });
const CAMERAS = {
  large: { position: [1.21, 0.62, 1.52], target: [0, 0.3, 0], fov: 40 }, pres: { position: [0.62, 0.42, 0.78], target: [0, 0.13, 0.02], fov: 40 },
  dessus: { position: [0.1, 1.5, 0.35], target: [0, 0.05, 0], fov: 40 }, arriere: { position: [-0.85, 0.4, -1], target: [0, 0.15, 0], fov: 40 },
};
const errors = [], report = { lot: 'C187', args, views: [] };

async function open(bois) {
  const page = await browser.newPage({ viewport: { width, height } }); page.setDefaultTimeout(300000);
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://127.0.0.1:${args.port}/core.html?preset=bois&tier=${args.tier}&foyer=buches&bois=${bois}`);
  await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning);
  await page.addStyleTag({ content: 'body > *:not(canvas):not(:has(canvas)), .panel, .hud, aside, header, #hud { display: none !important; }' });
  await page.evaluate(() => {
    const core = window.__FLAME_CORE__; core.stop(); core.resetSimulation();
    window.__run = async (seconds) => { for (let k = 1, n = Math.round(seconds * 60); k <= n; k += 1) { core.stepSimulation(); if (k % 24 === 0) await core.renderer.backend.device.queue.onSubmittedWorkDone(); } };
    window.__look = async (pose, frames = 12) => { core.setCameraPose(pose); for (let k = 0; k < frames; k += 1) { core.renderFrame(); await new Promise((r) => requestAnimationFrame(r)); } };
    window.__bed = () => { const heat = core.hearth?.bed.heat.heat; return heat ? Array.from(heat) : null; };
  });
  return page;
}
const shoot = async (page, camera, name) => { await page.evaluate((p) => window.__look(p), CAMERAS[camera]); await page.screenshot({ path: join(out, `${name}-${camera}.png`) }); };
const mean = (v) => v.reduce((s, x) => s + x, 0) / v.length;

async function views(group) {
  const page = await open(args.bois); let time = 0;
  for (const age of group) {
    await page.evaluate((s) => window.__run(s), age - time); time = age;
    for (const camera of Object.keys(CAMERAS)) await shoot(page, camera, `${args.bois}-${args.tier}-${String(age).padStart(3, '0')}`);
    const bed = await page.evaluate(() => window.__bed());
    assert.equal(bed !== null, args.bois === 'c187', 'lit de braises');
    report.views.push({ age, bed: bed && Number(mean(bed).toFixed(3)) });
    console.log(`vues ${age} s${bed ? ` · lit ${mean(bed).toFixed(3)}` : ''}`);
  }
  await page.close();
}

async function tools() {
  const page = await open('c187');
  await page.evaluate(() => window.__run(60));
  const use = (tool, point, seconds) => page.evaluate(async ({ tool, point, seconds }) => {
    const core = window.__FLAME_CORE__; core.setToolInput({ tool, active: true, point, cameraForward: [-0.55, -0.35, -0.76] });
    await window.__run(seconds); core.setToolInput(null); await window.__run(0.3);
  }, { tool, point, seconds });
  // Cells of the bed within 7 cm of a point.
  const around = (bed, x, z) => mean(bed.filter((_, i) => Math.hypot(((i % 32 + 0.5) / 16 - 1) * 0.4 - x, ((Math.floor(i / 32) + 0.5) / 16 - 1) * 0.4 - z) < 0.07));
  const before = await page.evaluate(() => window.__bed());
  await shoot(page, 'pres', 'outils-0-avant');
  await use('eau', [0.02, 0.03, 0.2], 3); const water = await page.evaluate(() => window.__bed()); await shoot(page, 'pres', 'outils-1-eau-braises');
  await use('eau', [0.24, 0.13, -0.06], 3); await shoot(page, 'pres', 'outils-2-eau-buche');
  await use('souffle', [-0.12, 0.03, 0.05], 3); await shoot(page, 'pres', 'outils-3-souffle');
  const reset = await page.evaluate(async () => { const c = window.__FLAME_CORE__; c.resetSimulation(); c.stepSimulation(); return Math.max(...window.__bed()); });
  report.tools = { jet: [around(before, 0.02, 0.2), around(water, 0.02, 0.2)], away: [around(before, -0.15, -0.1), around(water, -0.15, -0.1)], reset };
  console.log('outils', JSON.stringify(report.tools));
  assert.ok(report.tools.jet[1] < report.tools.jet[0] * 0.4, 'l’eau éteint les braises visées');
  assert.ok(report.tools.away[1] > report.tools.away[0] * 0.8, 'les autres restent chaudes');
  assert.ok(reset < 0.01, 'lit froid après un reset');
  await page.close();
}

async function cost() {
  const pages = { c171: await open('c171'), c187: await open('c187') };
  await Promise.all(Object.values(pages).map((page) => page.evaluate(async () => {
    const core = window.__FLAME_CORE__; await window.__run(60);
    const { installTslDiagnostics } = await import('/src/core-app/traceTsl.ts');
    window.__trace = installTslDiagnostics(core);
    window.__cost = async (pose, frames) => {
      await window.__look(pose, 20); await core.renderer.backend.device.queue.onSubmittedWorkDone();
      window.__trace.reset();
      for (let k = 0; k < frames; k += 1) { window.__trace.beginFrame(k); core.renderFrame(); window.__trace.endFrame(); await core.renderer.backend.device.queue.onSubmittedWorkDone(); await new Promise((r) => requestAnimationFrame(r)); }
      const rows = await window.__trace.read(), sums = new Map();
      for (const r of rows) { const f = sums.get(r.frameIndex) ?? { scene: 0, total: 0 }; const ms = Number(BigInt(r.endNs) - BigInt(r.startNs)) / 1e6; f.total += ms; if (r.section === 'scene') f.scene += ms; sums.set(r.frameIndex, f); }
      const mid = (key) => [...sums.values()].map((f) => f[key]).sort((a, b) => a - b)[sums.size >> 1];
      return { scene: mid('scene'), total: mid('total') };
    };
  })));
  report.cost = {};
  for (const camera of ['large', 'pres']) {
    const got = { c171: [], c187: [] };
    for (const order of [['c171', 'c187'], ['c187', 'c171'], ['c171', 'c187'], ['c187', 'c171']]) for (const look of order) got[look].push(await pages[look].evaluate(([p]) => window.__cost(p, 60), [CAMERAS[camera]]));
    // The least loaded window of each: this machine is shared.
    const best = (look, key) => Math.min(...got[look].map((r) => r[key]));
    report.cost[camera] = { windows: got, sceneMs: { c171: best('c171', 'scene'), c187: best('c187', 'scene') }, extraMs: best('c187', 'scene') - best('c171', 'scene') };
    console.log(`coût ${camera} : passe de scène ${best('c171', 'scene').toFixed(2)} → ${best('c187', 'scene').toFixed(2)} ms`, JSON.stringify(Object.fromEntries(Object.entries(got).map(([k, v]) => [k, v.map((r) => Number(r.scene.toFixed(2)))]))));
  }
  for (const page of Object.values(pages)) await page.close();
}

try {
  await Promise.all([...(modes.includes('views') ? args.ages.split(',').map((g) => views(g.split('+').map(Number))) : []), ...(modes.includes('tools') ? [tools()] : [])]);
  if (modes.includes('cost')) await cost();
} finally {
  await browser.close();
  await writeFile(join(out, `report-${modes.join('-')}-${args.bois}-${args.tier}.json`), JSON.stringify({ ...report, errors }, null, 2) + '\n');
}
assert.deepEqual(errors, []);
console.log('[C187] PASS');
