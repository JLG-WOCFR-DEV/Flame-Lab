#!/usr/bin/env node
// C215: the retouches, in the real studio. Headless Chrome, real GPU. It judges sizes and amounts, not beauty.
//   grids  the home fire on L is at least as wide and as tall as on M
//   lay    the match is small, the kindling catches without a round bubble
//   crate  the boards stay dark on the ground after the blow
//   can    the watering can, whole, beside the water, on a desktop and on a phone
// Usage (Portly server first): npm run c215:retouches:browser -- --port 5311 [--out dir]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5311' }, out: { type: 'string', default: 'artifacts/refonte/C215' } } });
const out = resolve(values.out); await mkdir(out, { recursive: true });
const errors = [], rows = [];
const check = (name, ok, detail) => { rows.push({ name, ok: Boolean(ok), detail }); console.log(ok ? '  ok ' : 'FAUX ', name, JSON.stringify(detail)); };

async function scene(name, search, viewport, run) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage({ viewport, ...(viewport.width < 600 ? { hasTouch: true, isMobile: true } : {}) }); page.setDefaultTimeout(90_000);
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text().slice(0, 300)}`); });
    await page.goto(`http://127.0.0.1:${values.port}/${search}`);
    await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready' && Boolean(window.__FLAME_CORE__));
    await page.evaluate(() => {
      const core = window.__FLAME_CORE__, queue = core.renderer.backend.device.queue, sheet = new OffscreenCanvas(480, 300), g = sheet.getContext('2d', { willReadFrequently: true });
      window.hold = () => { core.setPaused(true); core.stop(); };
      window.steps = async (n) => { for (let i = 1; i <= n; i += 1) { if (i % 6 === 0 || i === n) core.stepOnce(); else core.stepSimulation(); if (i % 24 === 0) await queue.onSubmittedWorkDone(); } await queue.onSubmittedWorkDone(); };
      window.pixels = () => { core.renderFrame(); g.drawImage(document.querySelector('#flame-viewport'), 0, 0, 480, 300); return g.getImageData(0, 0, 480, 300).data; };
      /** World point → 0…1 across the picture. */
      window.at = (point) => { core.camera.updateMatrixWorld(); const v = core.camera.position.clone().set(...point).project(core.camera); return [(v.x + 1) / 2, (1 - v.y) / 2]; };
    });
    await run(page, (id) => page.screenshot({ path: join(out, `${name}-${id}.png`) }));
  } catch (error) { check(`${name} : parcours complet`, false, String(error.stack).slice(0, 400)); } finally { await browser.close(); }
}
const WIDE = { width: 1280, height: 800 };

const POUR_FROM = [0.05, 0.17, 0.1];
/** Mean flame between 12 and 20 s (the priming is out). */
const home = (tier) => async (found) => scene(`grille-${tier}`, `?tier=${tier}`, WIDE, async (page, shot) => {
  found[tier] = await page.evaluate(async () => {
    const core = window.__FLAME_CORE__; window.hold(); core.resetSimulation(); await window.steps(720); let area = 0, tall = 0, n = 0;
    for (let i = 0; i < 16; i += 1) { await window.steps(30); const d = window.pixels(); let top = 300;
      for (let y = 0; y < 225; y += 1) { let row = 0; for (let x = 120; x < 360; x += 1) { const k = (y * 480 + x) * 4; if (d[k] > 170 && d[k] > d[k + 2] * 1.4) row += 1; } area += row; if (row > 4 && y < top) top = y; }
      tall += 225 - Math.min(225, top); n += 1; }
    return { area: Math.round(area / n), tall: Math.round(tall / n) };
  }); await shot('20s');
});
const lay = () => scene('allumer', '?foyer=buches-froid&tier=M', WIDE, async (page, shot) => {
  const seen = await page.evaluate(async () => { const core = window.__FLAME_CORE__; window.hold(); core.layHearth(); await window.steps(6); core.lightHearth(); await window.steps(48);
    const look = core.kindling, stick = look.match.children[0].geometry.parameters.height, a = look.match.position.clone(), b = a.clone().add(core.camera.position.clone().set(0, stick, 0).applyQuaternion(look.match.quaternion)), p = window.at(a.toArray()), q = window.at(b.toArray());
    return { stick, screen: Math.hypot((p[0] - q[0]) * 1.6, p[1] - q[1]) }; }); await shot('allumette');
  check('allumette : une petite, encore visible', seen.stick <= 0.14 && seen.screen > 0.025 && seen.screen < 0.06, seen);
  // The first gas, seen from close by: a tongue is narrow, the bubble of before was as wide as tall.
  const first = await page.evaluate(async () => { const core = window.__FLAME_CORE__; core.setCameraPose({ position: [0.55, 0.4, 1], target: [0.08, 0.25, 0.08], fov: 34 }); const rows = [];
    await window.steps(48); const still = window.pixels();
    for (let i = 0; i < 12; i += 1) { await window.steps(4); const d = window.pixels(); let x0 = 480, x1 = 0, y0 = 300, y1 = 0; for (let y = 10; y < 128; y += 1) for (let x = 140; x < 380; x += 1) { const k = (y * 480 + x) * 4; if (d[k] - still[k] > 40 && d[k] > d[k + 2] * 1.8) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } } rows.push(x1 > x0 ? [x1 - x0, y1 - y0] : [0, 0]); } return rows; }); await shot('prise');
  const born = first.filter(([w]) => w > 6).slice(0, 3);
  check('prise : une langue, pas une bulle', born.length === 3 && born.every(([w]) => w < 60), first);
  const caught = await page.evaluate(async () => { const core = window.__FLAME_CORE__; for (let i = 0; i < 9 && core.hearthLighting.phase !== 'feu'; i += 1) await window.steps(60); return core.hearthLighting.phase; }); check('prise : le feu gagne les bûches', caught === 'feu', caught);
});
const crate = () => scene('caisse', '?preset=explosion', WIDE, async (page, shot) => {
  const seen = await page.evaluate(async () => { const core = window.__FLAME_CORE__; window.hold(); await window.steps(20); core.detonate(); await window.steps(420); const d = window.pixels(), mesh = core.crate.mesh, m = core.camera.matrixWorld.clone(), lights = [];
    for (let i = 0; i < mesh.count; i += 1) { mesh.getMatrixAt(i, m); const [x, y] = window.at([m.elements[12], m.elements[13] + 0.02, m.elements[14]]); if (x < 0.02 || x > 0.98 || y < 0.3 || y > 0.88) continue; const k = (Math.floor(y * 300) * 480 + Math.floor(x * 480)) * 4; lights.push(Math.round((d[k] + d[k + 1] + d[k + 2]) / 3)); }
    lights.sort((a, b) => a - b); return { boards: lights.length, median: lights[lights.length >> 1], lights }; }); await shot('sol');
  check('caisse : les planches retombées sont sombres', seen.boards >= 6 && seen.median < 60, seen);
});
const can = (name, viewport) => scene(name, '?tier=M', viewport, async (page, shot) => {
  await page.waitForTimeout(1200); await page.keyboard.press('4');
  const point = await page.evaluate((from) => { const [x, y] = window.at(from), r = document.querySelector('#flame-viewport').getBoundingClientRect(); return [r.left + x * r.width, r.top + y * r.height]; }, POUR_FROM);
  await page.mouse.move(...point); await page.waitForTimeout(200); await page.mouse.down();
  await page.waitForFunction(() => window.__FLAME_CORE__.waterSpray?.mesh.visible, undefined, { timeout: 15_000 }).catch(() => undefined);
  const seen = await page.evaluate(() => { const core = window.__FLAME_CORE__, spray = core.waterSpray?.mesh; if (!spray?.visible) return null; const pivot = spray.children[0], v = pivot.position.clone(), xs = [], ys = [];
    pivot.updateWorldMatrix(true, true); pivot.traverse((mesh) => { const at = mesh.geometry?.getAttribute('position'); if (at) for (let i = 0; i < at.count; i += 7) { const [x, y] = window.at(v.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld).toArray()); xs.push(x); ys.push(y); } });
    const inside = xs.filter((x, i) => x > 0 && x < 1 && ys[i] > 0 && ys[i] < 1).length / xs.length; return { inside: +inside.toFixed(2), wide: +(Math.max(...xs) - Math.min(...xs)).toFixed(3), tall: +(Math.max(...ys) - Math.min(...ys)).toFixed(3) }; });
  // After the measure: on a loaded machine the can empties while the picture is taken.
  await shot('verse'); await page.mouse.up(); const gone = await page.waitForFunction(() => !window.__FLAME_CORE__.waterSpray.mesh.visible, undefined, { timeout: 8000 }).then(() => true, () => false);
  check(`${name} : l’arrosoir est là, dans le cadre, puis s’en va`, seen && seen.inside > 0.6 && seen.wide > 0.05 && seen.tall < 0.4 && gone, { ...seen, gone });
});

const found = {};
await Promise.all([(async () => { await home('L')(found); await crate(); await can('arrosoir-telephone', { width: 390, height: 844 }); })(), (async () => { await home('M')(found); await lay(); await can('arrosoir', WIDE); })()]);
check('grille L : un feu au moins aussi large et haut qu’en M', found.L && found.M && found.L.area > found.M.area * 0.95 && found.L.tall > found.M.tall * 0.95, found);
check('aucune erreur de page', errors.length === 0, errors);
await writeFile(join(out, 'retouches.json'), JSON.stringify({ date: new Date().toISOString(), rows }, null, 2));
const bad = rows.filter((row) => !row.ok).length; console.log(`[c215:retouches] ${rows.length - bad}/${rows.length}`); assert.equal(bad, 0);
