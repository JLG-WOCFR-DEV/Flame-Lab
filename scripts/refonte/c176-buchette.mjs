// C176.2: a log added to the burning hearth without a reset (?foyer=buches), headless Chrome, real GPU, grid M.
// For each instant: the wood pass alone changes only the cells of the new log (exact comparison, time frozen);
// then the log is dropped for real and its own release, char and heat are followed, with an image each time.
// `--bellows` blows on the foot of the added log for 4 s after landing. Reset: nothing of the added logs is left.
// Usage (Portly server first): npm run c176:buchette:browser -- --port 5311 [--at 60,180] [--after 10,45,90] [--bellows] [--out dir]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values: args } = parseArgs({ options: { port: { type: 'string', default: '5767' }, out: { type: 'string', default: 'artifacts/refonte/C176/buchette' },
  at: { type: 'string', default: '60,180,240' }, after: { type: 'string', default: '10,45,90' }, bellows: { type: 'boolean', default: false }, tag: { type: 'string', default: '' } } });
const out = resolve(args.out); await mkdir(out, { recursive: true });
const instants = args.at.split(',').map(Number), after = args.after.split(',').map(Number);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });

function install() {
  const core = window.__FLAME_CORE__; core.setPaused(true);
  const solver = core.solver, { woodField: field } = solver, [bx, by, bz] = field.dims;
  const reserve = solver.woodReserve.map.image.data, stride = bx * 4;
  window.__wood = async () => {
    const all = new Float32Array(bx * by * bz * 4);
    for (let z = 0; z < bz; z += 1) {
      const data = await core.renderer.backend.copyTextureToBuffer(field.texture, 0, 0, bx, by, z);
      for (let y = 0; y < by; y += 1) all.set(data.subarray(y * stride, y * stride + bx * 4), (y + by * z) * bx * 4);
    }
    return all;
  };
  window.__run = async (seconds) => {
    const steps = Math.round(seconds * 60);
    for (let k = 1; k <= steps; k += 1) {
      core.stepSimulation();
      if (k % 30 === 0) await core.renderer.backend.device.queue.onSubmittedWorkDone();
    }
  };
  /** Wood of the first logs, and of each added place. */
  window.__sum = async () => {
    const wood = await window.__wood(), zero = () => ({ wood: 0, released: 0, hot: 0, charred: 0, cells: 0 });
    const parts = { old: zero(), added: [zero(), zero()] };
    for (let i = 0; i < bx * by * bz; i += 1) {
      const slot = [0, 1, 2, 3].findIndex((s) => reserve[i * 4 + s] > 127), part = slot < 0 ? parts.old : parts.added[slot];
      if (!(wood[i * 4] > 0)) continue;
      part.wood += wood[i * 4]; part.released += wood[i * 4 + 2]; part.cells += 1;
      if (wood[i * 4 + 1] > 0.45) part.hot += 1; if (wood[i * 4 + 3] > 0.5) part.charred += 1;
    }
    const round = (p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Number(v.toFixed(4))]));
    return { time: Number(solver.simulationTime.toFixed(2)), fire: Number(core.metrics.activity.fire.toFixed(3)), old: round(parts.old), added: parts.added.map(round) };
  };
  /** The wood pass alone, time frozen: how many cells of the others changed, and the state of the new ones. */
  window.__freeze = async (slot) => {
    const before = await window.__wood(), keep = solver.woodReserve.slot.value.clone();
    solver.woodReserve.slot.value.set(+(slot === 0), +(slot === 1), 0, 0);
    core.renderer.compute([solver.woodAddPass, solver.woodPasses.copy]);
    const now = await window.__wood(); solver.woodReserve.slot.value.copy(keep);
    // Place 1 is not in the wood occupancy: the next pyrolysis empties its cells again.
    let changed = 0, fresh = 0, wrong = 0;
    for (let i = 0; i < bx * by * bz; i += 1) {
      const mine = reserve[i * 4 + slot] > 127, same = [0, 1, 2, 3].every((c) => before[i * 4 + c] === now[i * 4 + c]);
      if (!mine) { changed += same ? 0 : 1; continue; }
      fresh += 1; if (Math.abs(now[i * 4] - reserve[i * 4 + slot] / 255) > 1e-3 || now[i * 4 + 1] || now[i * 4 + 2] || now[i * 4 + 3]) wrong += 1;
    }
    return { changed, fresh, wrong };
  };
}

const errors = [];
async function scenario(at) {
  const page = await browser.newPage({ viewport: { width: 960, height: 640 } }); page.setDefaultTimeout(120000);
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://127.0.0.1:${args.port}/?preset=bois&tier=M&foyer=buches`);
  await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready');
  await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }' });
  await page.evaluate(install);
  await page.evaluate(() => { window.__FLAME_CORE__.resetSimulation(); });
  const shot = async (name) => { await page.evaluate(() => { const c = window.__FLAME_CORE__; c.renderFrame(); c.renderFrame(); }); await page.screenshot({ path: join(out, `${name}${args.tag}.png`) }); };
  await page.evaluate((s) => window.__run(s), at);
  const result = { at, before: await page.evaluate(() => window.__sum()), samples: [] };
  await shot(`${at}-avant`);
  result.accepted = await page.evaluate(() => [window.__FLAME_CORE__.addLog(), window.__FLAME_CORE__.addLog()]);
  await page.evaluate(() => window.__run(0.15)); await shot(`${at}-chute`);
  await page.evaluate(() => window.__run(0.2));
  result.feed = await page.evaluate(() => window.__FLAME_CORE__.logFeed);
  result.freeze = await page.evaluate(() => window.__freeze(1));
  let elapsed = 0.35;
  for (const t of after) {
    if (args.bellows && elapsed < 1) {
      await page.evaluate(async () => {
        const core = window.__FLAME_CORE__;
        for (let k = 0; k < 240; k += 1) { core.solver.setWoodBellows([-0.1, 0.2, 0], 0.26, 0.1, 1); const keep = core.solver.setWoodBellows; core.solver.setWoodBellows = () => {}; core.stepSimulation(); core.solver.setWoodBellows = keep; if (k % 30 === 0) await core.renderer.backend.device.queue.onSubmittedWorkDone(); }
        core.solver.setWoodBellows(null);
      });
      elapsed += 4;
    }
    await page.evaluate((s) => window.__run(s), t - elapsed); elapsed = t;
    result.samples.push({ after: t, ...await page.evaluate(() => window.__sum()) }); await shot(`${at}-plus${t}`);
  }
  // Reset: the box is the recipe's again, no added wood, no added solid.
  result.reset = await page.evaluate(async () => { const core = window.__FLAME_CORE__; core.resetSimulation(); core.stepSimulation(); core.renderFrame(); const s = await window.__sum(); return { count: core.logFeed.count, added: s.added.map((p) => p.cells), visible: core.addedLogs.filter((m) => m.visible).length }; });
  await page.close();
  console.log(JSON.stringify({ at, freeze: result.freeze, accepted: result.accepted, reset: result.reset, before: { released: result.before.old.released, fire: result.before.fire } }));
  for (const s of result.samples) console.log(`  +${s.after}s  bûche posée : débit ${s.added[0].released} chaud ${s.added[0].hot}/${s.added[0].cells} charbon ${s.added[0].charred} · anciennes ${s.old.released} · activité ${s.fire}`);
  return result;
}
const results = [];
try { results.push(...await Promise.all(instants.map(scenario))); } finally { await browser.close(); }
await writeFile(join(out, `report${args.tag}.json`), JSON.stringify({ lot: 'C176.2', args, results, errors }, null, 2) + '\n');
assert.deepEqual(errors, []);
for (const r of results) {
  assert.deepEqual(r.accepted, [true, false], 'une seule bûche en l’air');
  assert.deepEqual([r.freeze.changed, r.freeze.wrong], [0, 0], 'la pose ne touche que ses cellules'); assert.ok(r.freeze.fresh > 500);
  assert.deepEqual([r.feed.count, r.feed.falling], [1, false]);
  assert.deepEqual(r.reset, { count: 0, added: [0, 0], visible: 0 });
}
console.log('[C176.2] PASS');
