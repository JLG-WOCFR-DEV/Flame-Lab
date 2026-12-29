// C201: night clearing around the fire (render/nightClearing.ts), headless Chrome, real GPU.
//   images: each scene frozen at its instant, seen on the studio floor then in the clearing;
//   cost: time of a whole frozen frame, both décors in turn in one page, then the share of each part.
// Usage (Portly server first): npm run c201:clairiere:browser -- --port 5311 [--mode images,cost] [--only buches,bois,brasier] [--tier M] [--out dir]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values: args } = parseArgs({ options: { port: { type: 'string', default: '5767' }, out: { type: 'string', default: 'artifacts/refonte/C201' },
  mode: { type: 'string', default: 'images,cost' }, only: { type: 'string', default: 'buches,bois,brasier' }, tier: { type: 'string', default: 'M' },
  profile: { type: 'string', default: '' }, size: { type: 'string', default: '1100x760' }, seconds: { type: 'string', default: '' }, decors: { type: 'string', default: 'studio,clairiere' } } });
const out = resolve(args.out), modes = args.mode.split(','), decors = args.decors.split(','), [width, height] = args.size.split('x').map(Number);
await mkdir(out, { recursive: true });
const SCENES = {
  buches: { query: 'preset=bois&foyer=buches', at: 45, poses: { pres: { position: [1.21, 0.72, 1.52], target: [0, 0.45, 0], fov: 40 }, large: { position: [2.6, 0.95, 3.1], target: [0, 0.95, 0], fov: 46 } } },
  bois: { query: 'preset=bois', at: 6 }, brasier: { query: 'preset=brasier', at: 8 }, torche: { query: 'preset=torche', at: 6 }, bougie: { query: 'preset=bougie', at: 4 },
  tornade: { query: 'preset=tornade', at: 5 }, explosion: { query: 'preset=explosion', at: 1 }, // C217: --decors clairiere,plaine,carriere
};
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-webgpu-developer-features'] });
const errors = [], report = { lot: 'C201', args, browser: browser.version(), scenes: {} };
async function run(name) {
  const scene = SCENES[name], page = await browser.newPage({ viewport: { width, height } }); page.setDefaultTimeout(120000);
  page.on('pageerror', (e) => errors.push(`${name} : ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name} : ${m.text()}`); });
  await page.goto(`http://127.0.0.1:${args.port}/core.html?${scene.query}&tier=${args.tier}`);
  await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning);
  await page.addStyleTag({ content: 'body > *:not(canvas):not(:has(canvas)), .panel, .hud, aside, header, #hud { display: none !important; }' });
  await page.evaluate(async ({ at, profile }) => {
    const core = window.__FLAME_CORE__; core.stop(); if (profile) core.setRenderProfile(profile); core.resetSimulation();
    const queue = core.renderer.backend.device.queue;
    window.__draw = async (id, frames) => { if (core.ambienceId !== id) core.setAmbience(id); while (core.scene.getObjectByName('core/ambience').userData.forest === 'loading') { core.renderFrame(); await new Promise((r) => setTimeout(r, 30)); } for (let k = 0; k < frames; k += 1) { core.renderFrame(); await new Promise((r) => requestAnimationFrame(r)); } };
    for (let k = 1; k <= Math.round(at * 60); k += 1) { core.stepSimulation(); if (k % 24 === 0) await queue.onSubmittedWorkDone(); }
  }, { at: Number(args.seconds) || scene.at, profile: args.profile });
  const got = report.scenes[name] = {};
  if (modes.includes('images')) for (const [view, pose] of Object.entries(scene.poses ?? { recette: null })) {
    if (pose) await page.evaluate((p) => window.__FLAME_CORE__.setCameraPose(p), pose);
    for (const id of decors) { await page.evaluate((v) => window.__draw(v, 14), id); await page.screenshot({ path: join(out, `${name}-${view}-${id}.png`) }); }
  }
  if (modes.includes('cost')) {
    Object.assign(got, await page.evaluate(async (ids) => {
      const core = window.__FLAME_CORE__, queue = core.renderer.backend.device.queue, median = (list) => list.toSorted((a, b) => a - b)[list.length >> 1];
      // Whole frames, one per animation frame (three draws its passes once per frame), submitted then awaited:
      // the timers of single passes overlap on this GPU.
      const batch = async () => { const list = []; for (let k = 0; k < 12; k += 1) { await new Promise((r) => requestAnimationFrame(r)); const t = performance.now(); core.renderFrame(); await queue.onSubmittedWorkDone(); list.push(performance.now() - t); } return median(list); };
      const ms = Object.fromEntries(ids.map((id) => [id, []]));
      for (let round = 0; round < 10; round += 1) for (const id of round % 2 ? ids.toReversed() : ids) { await window.__draw(id, 4); await batch(); ms[id].push(await batch()); }
      const result = Object.fromEntries(ids.map((id) => [id, { median: median(ms[id]), least: Math.min(...ms[id]) }]));
      if (!ids.includes('clairiere')) return result;
      // Share of each part: the same frame with it hidden, in turn.
      await window.__draw('clairiere', 4);
      const parts = Object.groupBy(core.scene.getObjectByName('core/ambience').children.flatMap((mesh) => (mesh.name === 'core/clearing-scans' ? mesh.children : [mesh])), (mesh) => mesh.name.replace('core/clearing-', '')), shares = {};
      for (let round = 0; round < 5; round += 1) for (const [name, meshes] of Object.entries(parts)) {
        const shown = await batch(); for (const mesh of meshes) mesh.visible = false;
        await batch(); const hidden = await batch(); for (const mesh of meshes) mesh.visible = true;
        (shares[name] ??= []).push(shown - hidden);
      }
      return { ...result, parts: Object.fromEntries(Object.entries(shares).map(([name, list]) => [name, median(list)])) };
    }, decors));
    for (const id of decors) console.log(`${name} ${id} : image ${got[id].median.toFixed(2)} ms (minimum ${got[id].least.toFixed(2)})`);
    if (got.parts) console.log('  ' + Object.entries(got.parts).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(' · '), 'ms');
  }
  await page.close();
}
try {
  const names = args.only.split(','); assert.ok(names.every((n) => SCENES[n]));
  // Images may share the GPU, timings may not.
  if (modes.includes('cost')) for (const name of names) await run(name); else await Promise.all(names.map(run));
} finally { await browser.close(); }
await writeFile(join(out, 'report.json'), JSON.stringify({ ...report, errors }, null, 1));
console.log(`erreurs ${errors.length}`, errors.slice(0, 4)); if (errors.length) process.exitCode = 1;
