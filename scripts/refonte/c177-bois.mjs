#!/usr/bin/env node
// C177: the time of the wood, on the real GPU. Headless Chrome. The hearth is stepped by hand; the wood is read
// back between the measures, never by the app. Compares the fire at the same age of the wood, at three speeds.
//   ordinaire  ×1 all along          rapide  ×12 from 40 s on          lent  ×0.35 from 40 s on
// Usage (Portly server first): npm run c177:bois:browser -- --port 5311 [--out dir] [--only rapide] [--until 200]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5311' }, out: { type: 'string', default: 'artifacts/refonte/C177' }, only: { type: 'string' }, until: { type: 'string' } } });
const out = resolve(values.out); await mkdir(out, { recursive: true });
const errors = [], rows = [], found = {};
const check = (name, ok, detail) => { rows.push({ name, ok: Boolean(ok), detail }); console.log(ok ? '  ok ' : 'FAUX ', name, JSON.stringify(detail)); };
const RUNS = { ordinaire: { pace: 1, ages: [40, 60, 90, 120] }, rapide: { pace: 12, ages: [40, 60, 90, 120, 180, 240, 285] }, lent: { pace: 0.35, ages: [40, 60] } };

async function scene(name, { pace, ages }) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 640 } }); page.setDefaultTimeout(120_000);
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text().slice(0, 300)}`); });
    await page.goto(`http://127.0.0.1:${values.port}/?tier=M`);
    await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready' && Boolean(window.__FLAME_CORE__));
    await page.evaluate(() => { const core = window.__FLAME_CORE__; core.setPaused(true); core.stop(); core.resetSimulation(); });
    await page.keyboard.press('h');
    const list = found[name] = [];
    for (const age of ages) {
      const row = await page.evaluate(async ({ age, pace }) => {
        const core = window.__FLAME_CORE__, session = core.foyerSession, solver = core.solver, backend = core.renderer.backend, device = backend.device, queue = device.queue;
        const clock = () => session.clock(solver.simulationTime), started = solver.simulationTime;
        if (clock() >= 39.9) core.setWoodPace(pace);
        let n = 0; let back = null; while (clock() < age - 1e-6) { core.stepSimulation(); n += 1; if (pace > 1 && clock() > 45 && back === null && core.woodPace === 1) back = +(solver.simulationTime - started).toFixed(1); if (n % 24 === 0) await queue.onSubmittedWorkDone(); if (n > 9000) break; }
        await queue.onSubmittedWorkDone();
        const gpu = backend.get(solver.woodField.texture).texture, [w, h, d] = [gpu.width, gpu.height, gpu.depthOrArrayLayers], row = Math.ceil(w * 16 / 256) * 256;
        const buffer = device.createBuffer({ size: row * h * d, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), encoder = device.createCommandEncoder();
        encoder.copyTextureToBuffer({ texture: gpu }, { buffer, bytesPerRow: row, rowsPerImage: h }, [w, h, d]); queue.submit([encoder.finish()]);
        await buffer.mapAsync(GPUMapMode.READ); const data = new Float32Array(buffer.getMappedRange().slice(0)); buffer.destroy();
        let wood = 0, gas = 0, glow = 0, coal = 0, bad = 0;
        for (let z = 0; z < d; z += 1) for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) { const o = ((z * h + y) * row) / 4 + x * 4, [a, b, c, e] = data.subarray(o, o + 4); if (![a, b, c, e].every(Number.isFinite)) bad += 1; wood += a; gas += c; if (b > 0.5) glow += 1; if (e > 0.9) coal += 1; }
        core.renderFrame(); return { age: +clock().toFixed(1), seconds: +(solver.simulationTime - started).toFixed(1), wood: Math.round(wood), gas: +gas.toFixed(2), glow, coal, bad, pace: core.woodPace, back, level: +session.hearthLevel(core.preset, solver.simulationTime).toFixed(2) };
      }, { age, pace });
      list.push(row); console.log('      ', name, JSON.stringify(row)); await page.screenshot({ path: join(out, `${name}-${String(age).padStart(3, '0')}.png`) });
    }
  } catch (error) { check(`${name} : parcours complet`, false, String(error.stack).slice(0, 400)); } finally { await browser.close(); }
}
const started = Date.now(), wanted = Object.entries(RUNS).filter(([name]) => !values.only || values.only.split(',').includes(name)).map(([name, run]) => () => scene(name, { ...run, ages: run.ages.filter((a) => a <= Number(values.until ?? 1e9)) }));
// Two pages at once, no more: the GPU is shared.
await Promise.all([0, 1].map(async () => { while (wanted.length) await wanted.shift()(); }));
if (!values.only && !values.until) {
  const at = (name, age) => found[name]?.find((r) => Math.abs(r.age - age) < 1);
  const near = (a, b, share) => a && b && Math.abs(a.gas - b.gas) <= share * b.gas;
  check('rapide : le feu garde sa force', [60, 90, 120].every((age) => near(at('rapide', age), at('ordinaire', age), 0.35)), [60, 90, 120].map((age) => [at('rapide', age)?.gas, at('ordinaire', age)?.gas]));
  check('lent : le feu garde sa force', near(at('lent', 60), at('ordinaire', 60), 0.35), [at('lent', 60)?.gas, at('ordinaire', 60)?.gas]);
  const end = found.rapide?.at(-1), spent = found.rapide?.slice(1).reduce((s, r) => s + (r.back ?? r.seconds), 0);
  check('rapide : des braises en une vingtaine de secondes', spent > 15 && spent < 25 && end.gas < 0.25 * at('rapide', 120).gas && end.coal > 500, { spent, end });
}
check('aucune valeur folle', Object.values(found).flat().every((r) => r.bad === 0), Object.values(found).flat().reduce((s, r) => s + r.bad, 0));
check('aucune erreur de page', errors.length === 0, errors);
await writeFile(join(out, 'bois.json'), JSON.stringify({ date: new Date().toISOString(), seconds: Math.round((Date.now() - started) / 1000), found, rows }, null, 2));
const bad = rows.filter((row) => !row.ok).length; console.log(`[c177:bois] ${rows.length - bad}/${rows.length} en ${Math.round((Date.now() - started) / 1000)} s`); assert.equal(bad, 0);
