// C212: « Tornade » and « Explosion » played step by step in the real studio. Headless Chrome, real GPU.
// It judges amounts, not beauty.
//   whirl  tall, narrow, still standing after 20 s, and its bright bands climb round the column
//   blast  nothing before, a ball that grows and rises, a ground that is not white, dark smoke then a fire on
//          the ground; a second blast works; a reset gives back the same first image
// Usage (Portly server first): npm run c212:scenes:browser -- --port 5311 [--out dir]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5311' }, out: { type: 'string', default: 'artifacts/refonte/C212' } } });
const out = resolve(values.out); await mkdir(out, { recursive: true });
const errors = [], rows = [];
const check = (name, ok, detail) => { rows.push({ name, ok: Boolean(ok), detail }); console.log(ok ? '  ok ' : 'FAUX ', name, JSON.stringify(detail)); };

async function scene(name, run) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 600 } }); page.setDefaultTimeout(60_000);
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
    await page.goto(`http://127.0.0.1:${values.port}/?preset=${name}`);
    await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready' && Boolean(window.__FLAME_CORE__));
    await page.evaluate(() => {
      const core = window.__FLAME_CORE__, queue = core.renderer.backend.device.queue; core.setPaused(true); core.stop(); core.setFramingOffset(0); core.resetSimulation();
      core.setCameraPose({ position: [5, 2, 5.9], target: [0, 1.7, 0], fov: 42 });
      const sheet = new OffscreenCanvas(240, 150), g = sheet.getContext('2d', { willReadFrequently: true });
      window.pixels = () => { core.renderFrame(); g.drawImage(document.querySelector('#flame-viewport'), 0, 0, 240, 150); return g.getImageData(0, 0, 240, 150).data; };
      /** Bright box of the fire, its area, dark smoke is left out; share of white ground. */
      window.measure = () => { const d = window.pixels(); let area = 0, sum = 0, white = 0, soil = 0; const over = new Array(150).fill(0), along = new Array(240).fill(0);
        for (let y = 0; y < 150; y += 1) for (let x = 0; x < 240; x += 1) { const k = (y * 240 + x) * 4, r = d[k]; if (x > 60 && x < 180 && y < 112 && r > 190 && r > d[k + 2] * 1.25) { area += 1; sum += y; over[y] += 1; along[x] += 1; } if (y > 118) { soil += 1; if (Math.min(r, d[k + 1], d[k + 2]) > 235) white += 1; } }
        // A lone ember is not the flame: only rows and columns with three bright points count.
        const span = (counts) => { const at = counts.flatMap((n, i) => (n >= 3 ? [i] : [])); return at.length ? at.at(-1) - at[0] : 0; };
        return { area, wide: span(along), tall: span(over), at: Math.round(sum / Math.max(1, area)), white: +(white / soil).toFixed(3) }; };
      window.steps = async (n) => { for (let i = 1; i <= n; i += 1) { if (i % 6 === 0 || i === n) core.stepOnce(); else core.stepSimulation(); if (i % 24 === 0) await queue.onSubmittedWorkDone(); } await queue.onSubmittedWorkDone(); };
    });
    await run(page, (id) => page.screenshot({ path: join(out, `${name}-${id}.png`) }));
  } catch (error) { check(`${name} : parcours complet`, false, String(error.stack).slice(0, 500)); } finally { await browser.close(); }
}

const whirl = () => scene('tornade', async (page, shot) => {
  const early = await page.evaluate(async () => { await window.steps(240); return window.measure(); }); await shot('4s');
  // Brightness of the left and right halves of a band at mid height: the arms pass in front, then behind.
  const turn = await page.evaluate(async () => { const rows = []; for (let i = 0; i < 40; i += 1) { await window.steps(3); const d = window.pixels(); let a = 0, b = 0; for (let y = 58; y < 70; y += 1) for (let x = 90; x < 150; x += 1) { const v = d[(y * 240 + x) * 4 + 1]; a += v; b += v * (x - 119.5); } rows.push(+(b / a).toFixed(2)); } return rows; });
  const late = await page.evaluate(async () => { await window.steps(840); return window.measure(); }); await shot('20s');
  check('tornade : haute et étroite, encore debout à 20 s', [early, late].every((m) => m.tall > 55 && m.tall > m.wide * 1.3 && m.tall < 108), { early, late });
  const mean = turn.reduce((s, v) => s + v) / turn.length, crossings = turn.filter((v, i) => i && (v > mean) !== (turn[i - 1] > mean)).length;
  // Two hearths at 1.8 turns/s pass 7.2 times in 2 s: about 14 crossings.
  check('tornade : les bandes tournent', crossings >= 10 && crossings <= 19 && Math.max(...turn) - Math.min(...turn) > 1, { crossings, turn: [Math.min(...turn), Math.max(...turn)] });
});
const blast = () => scene('explosion', async (page, shot) => {
  const seen = await page.evaluate(async () => { const core = window.__FLAME_CORE__; await window.steps(120); const first = [...window.pixels()], before = window.measure(); core.detonate(); const rows = []; for (let i = 0; i < 18; i += 1) { await window.steps(6); rows.push(window.measure()); }
    window.first = first; return { before, rows }; });
  await shot('1.8s');
  const ball = seen.rows.slice(0, 9), peak = Math.max(...ball.map((m) => m.area));
  check('explosion : une petite mèche, puis une boule', seen.before.area < 60 && peak > 1200, [seen.before.area, ...ball.map((m) => m.area)]);
  check('explosion : la boule monte', ball[6].at < ball[1].at - 6, ball.map((m) => m.at));
  check('explosion : le sol n’est jamais blanc', Math.max(...seen.rows.map((m) => m.white)) < 0.05, Math.max(...seen.rows.map((m) => m.white)));
  const after = await page.evaluate(async () => { const core = window.__FLAME_CORE__; await window.steps(480); const fire = window.measure(); core.detonate(); await window.steps(30); const again = window.measure();
    core.resetSimulation(); await window.steps(120); const d = window.pixels(); let gap = 0; for (let k = 0; k < d.length; k += 4) gap += Math.abs(d[k] - window.first[k]) + Math.abs(d[k + 1] - window.first[k + 1]) + Math.abs(d[k + 2] - window.first[k + 2]); return { fire, again, gap: +(gap / (d.length / 4 * 3)).toFixed(3) }; });
  await shot('relance');
  check('explosion : un feu reste au sol', after.fire.area > 100 && after.fire.area < peak * 0.6, after.fire);
  check('explosion : une deuxième part aussi', after.again.area > peak * 0.7, after.again.area);
  check('explosion : la relance rend la caisse et sa mèche', after.gap < 0.6, after.gap);
});

await Promise.all([whirl(), blast()]);
check('aucune erreur de page', errors.length === 0, errors.slice(0, 4));
await writeFile(join(out, 'scenes.json'), `${JSON.stringify(rows, null, 1)}\n`);
const bad = rows.filter((r) => !r.ok); console.log(`[c212:scenes] ${rows.length - bad.length}/${rows.length}`);
assert.equal(bad.length, 0);
