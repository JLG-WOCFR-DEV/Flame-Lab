// C211: what the gestures of the home scene do to the image, played step by step in the real studio. Headless
// Chrome, real GPU; the same simulated instants on every machine. It judges amounts, not beauty.
//   water       the flames lose at least a third of their light, steam rises, the fire is still alive afterwards
//   powder      flames and ground turn green (they were grey and orange)
//   detonation  a ball larger than the fire, a ground that is not white, no dimming before it
//   cabin       the hose gives steam there too
// Usage (Portly server first): npm run c211:gestes:browser -- --port 5311 [--out dir]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5311' }, out: { type: 'string', default: 'artifacts/refonte/C211' } } });
const out = resolve(values.out); await mkdir(out, { recursive: true });
const errors = [], rows = [];
const check = (name, ok, detail) => { rows.push({ name, ok: Boolean(ok), detail }); console.log(ok ? '  ok ' : 'FAUX ', name, JSON.stringify(detail)); };
const WIDE = { position: [0.9, 0.6, 2.2], target: [0, 0.5, 0], fov: 42 }, NEAR = { position: [0.7, 0.6, 1.3], target: [0, 0.4, 0], fov: 42 };

async function scene(name, query, before, pose, run) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 600 } }); page.setDefaultTimeout(60_000);
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
    await page.goto(`http://127.0.0.1:${values.port}/${query}`);
    await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready' && Boolean(window.__FLAME_CORE__));
    await page.evaluate(async ({ before, pose }) => {
      const core = window.__FLAME_CORE__, queue = core.renderer.backend.device.queue; core.setPaused(true); core.stop(); core.setFramingOffset(0); core.resetSimulation(); if (pose) core.setCameraPose(pose);
      for (let i = 1; i <= before * 60; i += 1) { core.stepSimulation(); if (i % 24 === 0) await queue.onSubmittedWorkDone(); }
      core.renderFrame();
      /** Mean linear-ish light of the flames (top 60 % of the image, bright pixels) and of the ground in front. */
      const sheet = new OffscreenCanvas(240, 150), g = sheet.getContext('2d', { willReadFrequently: true });
      window.measure = () => {
        core.renderFrame(); g.drawImage(document.querySelector('#flame-viewport'), 0, 0, 240, 150); const d = g.getImageData(0, 0, 240, 150).data;
        const flame = [0, 0, 0], ground = [0, 0, 0]; let bright = 0, white = 0, soil = 0;
        for (let y = 0; y < 150; y += 1) for (let x = 0; x < 240; x += 1) { const k = (y * 240 + x) * 4, c = [d[k], d[k + 1], d[k + 2]], top = Math.max(...c);
          if (y < 84 && top > 150) { bright += 1; for (let j = 0; j < 3; j += 1) flame[j] += c[j]; }
          if (y > 118) { soil += 1; if (Math.min(...c) > 235) white += 1; for (let j = 0; j < 3; j += 1) ground[j] += c[j]; } }
        return { flame: flame.map((v) => Math.round(v / Math.max(1, bright))), bright, ground: ground.map((v) => Math.round(v / soil)), white: +(white / soil).toFixed(3) };
      };
      window.steps = async (n, tool) => { for (let i = 0; i < n; i += 1) { if (tool) core.setToolInput(tool); if (i % 6 === 5 || i === n - 1) core.stepOnce(); else core.stepSimulation(); } await queue.onSubmittedWorkDone(); };
      window.pour = (x, y) => { const hit = core.pickWater(x, y), f = core.controls.target.clone().sub(core.camera.position).normalize(); return hit && { tool: 'eau', active: true, point: [...hit.impact.point], cameraForward: [f.x, f.y, f.z] }; };
    }, { before, pose });
    const shot = (id) => page.screenshot({ path: join(out, `${name}-${id}.png`) });
    await run(page, shot);
  } catch (error) { check(`${name} : parcours complet`, false, String(error.stack).slice(0, 500)); } finally { await browser.close(); }
}

const water = () => scene('eau', '?foyer=buches', 60, NEAR, async (page, shot) => {
  const seen = await page.evaluate(async () => { const c = window.__FLAME_CORE__, mean = async (n, tool) => { let sum = 0; for (let i = 0; i < n; i += 1) { await window.steps(12, tool); sum += window.measure().bright; } return Math.round(sum / n); };
    const before = await mean(5), tool = window.pour(0, -0.25); const during = await mean(12, tool), last = await mean(3, tool), steam = c.wetFuel.steam.length, hiss = c.metrics.fx.steam, wet = [...c.foyerSession.wetness.wetness.values].filter((v) => v > 0.5).length;
    return { before, during, last, steam, hiss: +hiss.toFixed(2), wet }; });
  await shot('arrosee');
  const after = await page.evaluate(async () => { const c = window.__FLAME_CORE__, t = c.toolInput; await window.steps(180, { ...t, active: false }); await window.steps(240); let sum = 0; for (let i = 0; i < 5; i += 1) { await window.steps(12); sum += window.measure().bright; } return { alive: Math.round(sum / 5), hiss: +c.metrics.fx.steam.toFixed(3) }; });
  check('eau : les flammes perdent au moins un tiers', seen.last < seen.before * 0.67, seen);
  check('eau : vapeur, grésillement et bois mouillé', seen.steam >= 15 && seen.hiss > 1 && seen.wet > 40, seen);
  check('eau : le feu n’est pas mort et le grésillement s’est tu', after.alive > seen.before * 0.15 && after.hiss < 0.05, after);
});
const powder = () => scene('poudre', '?foyer=buches', 30, WIDE, async (page, shot) => {
  const seen = await page.evaluate(async () => { const c = window.__FLAME_CORE__, before = window.measure(); c.throwPowder('cuivre'); await window.steps(54); return { before, after: window.measure() }; });
  await shot('cuivre');
  const { flame, ground } = seen.after;
  check('poudre : la flamme est verte', flame[1] > flame[0] * 1.25 && flame[1] > flame[2] * 1.15, seen);
  check('poudre : le sol aussi', ground[1] > ground[0] * 1.5 && seen.before.ground[0] > seen.before.ground[1], [seen.before.ground, ground]);
  const later = await page.evaluate(async () => { await window.steps(900); return window.measure(); });
  check('poudre : le feu retrouve son orange', later.flame[0] > later.flame[1] && later.ground[0] > later.ground[1], later);
});
const blast = () => scene('explosion', '?foyer=buches', 40, WIDE, async (page, shot) => {
  const seen = await page.evaluate(async () => { const c = window.__FLAME_CORE__, light = (m) => m.ground.reduce((a, b) => a + b), rows = [window.measure()]; c.detonate(); for (let i = 0; i < 16; i += 1) { await window.steps(3); rows.push(window.measure()); if (i === 7) window.ball = document.querySelector('#flame-viewport').toDataURL('image/png'); } return { bright: rows.map((r) => r.bright), light: rows.map(light), white: Math.max(...rows.map((r) => r.white)) }; });
  await writeFile(join(out, 'explosion-boule.png'), Buffer.from((await page.evaluate(() => window.ball)).split(',')[1], 'base64')); await shot('apres');
  check('explosion : une boule plus grande que le feu', Math.max(...seen.bright) > seen.bright[0] * 1.5, seen.bright);
  check('explosion : le sol s’éclaire sans brûler ni s’assombrir avant', seen.white < 0.05 && Math.max(...seen.light) > seen.light[0] * 1.3 && Math.min(...seen.light.slice(0, 6)) > seen.light[0] * 0.85, { light: seen.light, white: seen.white });
});
const cabin = () => scene('cabane', '?preset=cabane', 24, null, async (page, shot) => {
  const seen = await page.evaluate(async () => { const c = window.__FLAME_CORE__; c.startRescue(); await window.steps(480);
    const settle = () => new Promise((r) => setTimeout(r, 700)); await settle();
    const aim = (p) => { const v = c.camera.position.clone().set(...p).project(c.camera), t = window.pour(v.x, v.y); return t && [t, Math.hypot(...t.point.map((x, i) => x - c.rescue.hottest[i]))]; };
    // The far top of the roof is cold: water there wets, nothing more.
    const cold = window.pour(0.3, 0.32), away = cold && Math.hypot(...cold.point.map((x, i) => x - c.rescue.hottest[i])); if (cold) await window.steps(60, cold); const dry = c.wetFuel?.steam.length ?? 0;
    await settle(); const hot = aim(c.rescue.hottest); if (!hot) return null; await window.steps(90, hot[0]); return { away, dry, near: hot[1], burning: c.rescue.burning, steam: c.wetFuel?.steam.length ?? 0, hiss: c.metrics.fx.steam }; });
  await shot('arrosee'); check('cabane : l’eau y fume et grésille', seen && seen.steam >= 12 && seen.hiss > 1, seen);
  check('cabane : sur le bois froid, elle ne fume pas', seen && seen.away !== null && seen.dry === 0, seen && [seen.away, seen.dry]);
});

// Two studios at once at most.
await Promise.all([(async () => { await water(); await cabin(); })(), (async () => { await powder(); await blast(); })()]);
check('aucune erreur de page', errors.length === 0, errors.slice(0, 4));
await writeFile(join(out, 'gestes.json'), `${JSON.stringify(rows, null, 1)}\n`);
const bad = rows.filter((r) => !r.ok); console.log(`[c211:gestes] ${rows.length - bad.length}/${rows.length}`);
assert.equal(bad.length, 0);
