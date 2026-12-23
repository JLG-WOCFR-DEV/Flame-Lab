// C188: luminous sheets (render/flameSheets.ts) and spread wood gas, headless Chrome, real GPU.
//   images: each recipe frozen at its instant, the same image without then with the sheets;
//   cost: GPU time of the march on that frozen image, off and on in turn in one page (A/B, B/A…), and of the gas passes alone;
//   film: PNG sequences off/on of the same steps, for a side by side clip (movement cannot be judged on a still).
// Usage (Portly server first): npm run c188:nappes:browser -- --port 5311 [--mode images,cost,film] [--only buches,bois] [--tier M] [--profile detailed] [--out dir]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values: args } = parseArgs({ options: { port: { type: 'string', default: '5767' }, out: { type: 'string', default: 'artifacts/refonte/C188' },
  mode: { type: 'string', default: 'images,cost' }, only: { type: 'string', default: 'buches,bois,torche,brasier' }, tier: { type: 'string', default: 'M' },
  profile: { type: 'string', default: '' }, size: { type: 'string', default: '900x700' }, frames: { type: 'string', default: '90' } } });
const out = resolve(args.out), modes = args.mode.split(','), [width, height] = args.size.split('x').map(Number);
await mkdir(out, { recursive: true });
const SCENES = {
  buches: { query: 'preset=bois&foyer=buches', at: 45, pose: { position: [1.21, 0.72, 1.52], target: [0, 0.45, 0], fov: 40 } },
  bois: { query: 'preset=bois', at: 6 }, torche: { query: 'preset=torche', at: 6 }, brasier: { query: 'preset=brasier', at: 8 },
  lance: { query: 'preset=lance', at: 5 }, cabane: { query: 'preset=cabane', at: 30 }, tornade: { query: 'preset=tornade', at: 8 }, explosion: { query: 'preset=explosion', at: 2 },
};
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-webgpu-developer-features'] });
const errors = [], report = { lot: 'C188', args, browser: browser.version(), scenes: {} };

async function open(name) {
  const scene = SCENES[name], page = await browser.newPage({ viewport: { width, height } }); page.setDefaultTimeout(240000);
  page.on('pageerror', (e) => errors.push(`${name} : ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name} : ${m.text()}`); });
  await page.goto(`http://127.0.0.1:${args.port}/core.html?${scene.query}&tier=${args.tier}&nappes=off`);
  await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning);
  await page.addStyleTag({ content: 'body > *:not(canvas):not(:has(canvas)), .panel, .hud, aside, header, #hud { display: none !important; }' });
  await page.evaluate(async ({ at, pose, profile }) => {
    const core = window.__FLAME_CORE__; core.stop(); if (profile) core.setRenderProfile(profile); core.resetSimulation();
    const device = core.renderer.backend.device, frame = () => new Promise((r) => requestAnimationFrame(r));
    window.__steps = async (n) => { for (let k = 1; k <= n; k += 1) { core.stepSimulation(); if (k % 24 === 0) await device.queue.onSubmittedWorkDone(); } };
    window.__draw = async (on, frames) => { core.setFlameSheets(on); for (let k = 0; k < frames; k += 1) { core.renderFrame(); await frame(); } };
    await window.__steps(Math.round(at * 60)); if (pose) core.setCameraPose(pose);
  }, { at: scene.at, pose: scene.pose ?? null, profile: args.profile });
  return page;
}

async function cost(page) {
  return page.evaluate(async () => {
    const core = window.__FLAME_CORE__, queue = core.renderer.backend.device.queue;
    const { installTslDiagnostics } = await import('/src/core-app/traceTsl.ts');
    const trace = installTslDiagnostics(core);
    const measure = async (section, frames, work) => {
      trace.reset();
      for (let k = 0; k < frames; k += 1) { trace.beginFrame(k); work(); trace.endFrame(); await queue.onSubmittedWorkDone(); await new Promise((r) => requestAnimationFrame(r)); }
      const sums = new Map();
      for (const r of await trace.read()) if (r.section === section) sums.set(r.frameIndex, (sums.get(r.frameIndex) ?? 0) + Number(BigInt(r.endNs) - BigInt(r.startNs)) / 1e6);
      return [...sums.values()].sort((a, b) => a - b)[sums.size >> 1];
    };
    const march = { off: [], on: [] };
    // The GPU starts at full clock: the first window reads up to 40 % low, whichever state it draws. Thrown away.
    await window.__draw(false, 12); await measure('raymarch', 80, () => core.renderFrame());
    for (const on of [false, true, true, false, false, true, true, false]) { await window.__draw(on, 12); march[on ? 'on' : 'off'].push(await measure('raymarch', 40, () => core.renderFrame())); }
    const gas = core.solverForTools.vapourPasses?.length ? [] : null, step = [];
    for (let k = 0; k < 3; k += 1) {
      if (gas) gas.push(await measure('simulation', 40, () => core.renderer.compute(core.solverForTools.vapourPasses)));
      step.push(await measure('simulation', 40, () => core.stepSimulation()));
    }
    return { march, gas, step };
  });
}

async function film(page, name) {
  const dir = join(out, `film-${name}`); await mkdir(dir, { recursive: true });
  const canvas = page.locator('canvas').first();
  // One simulation, each instant drawn without then with the sheets: the two clips differ by the drawing only.
  for (let k = 0; k < Number(args.frames); k += 1) {
    await page.evaluate(() => window.__steps(2));
    for (const on of [false, true]) { await page.evaluate((v) => window.__draw(v, 8), on); await canvas.screenshot({ path: join(dir, `${on ? 'nappes' : 'avant'}-${String(k).padStart(3, '0')}.png`) }); }
  }
}

async function run(name) {
  const page = await open(name), got = report.scenes[name] = {};
  if (modes.includes('images')) for (const on of [false, true]) {
    await page.evaluate((v) => window.__draw(v, 14), on);
    assert.equal(await page.evaluate(() => window.__FLAME_CORE__.flameSheets), on);
    await page.screenshot({ path: join(out, `${name}-${args.tier}${args.profile && `-${args.profile}`}-${on ? 'nappes' : 'avant'}.png`) });
  }
  if (modes.includes('cost')) {
    Object.assign(got, await cost(page));
    // Medians: a single fast window must not decide.
    const median = (list) => { const s = list.toSorted((a, b) => a - b), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; }, off = median(got.march.off), on = median(got.march.on);
    got.marchMs = { off, on, change: on / off - 1 };
    console.log(`${name} : marche ${off.toFixed(2)} → ${on.toFixed(2)} ms (${(got.marchMs.change * 100).toFixed(0)} %) · pas ${Math.min(...got.step).toFixed(2)} ms${got.gas ? ` dont gaz ${Math.min(...got.gas).toFixed(2)} ms` : ''}`,
      JSON.stringify(got.march, (_, v) => (typeof v === 'number' ? Number(v.toFixed(2)) : v)));
  }
  if (modes.includes('film')) await film(page, name);
  await page.close();
}

try {
  const names = args.only.split(',');
  // Timings one scene after the other, images and clips together.
  if (modes.includes('cost')) for (const name of names) await run(name); else await Promise.all(names.map(run));
} finally {
  await browser.close();
  await writeFile(join(out, `report-${modes.join('-')}-${args.tier}${args.profile && `-${args.profile}`}.json`), JSON.stringify({ ...report, errors }, null, 2) + '\n');
}
assert.deepEqual(errors, []);
console.log('[C188] PASS');
