#!/usr/bin/env node
// C217: a place for each large scene, in the real studio. Headless Chrome, real GPU. It judges light and room, not beauty.
//   tornade    opens on the plain; dust and clouds move while the fire is held still; another décor and back
//   explosion  opens in the quarry, dark; the stone sends the flash back; the boards land on the flat floor
//   mobile     both scenes on a phone, the seven décors of the panel can all be reached and pressed
// Usage (Portly server first): npm run c217:lieux:browser -- --port 5311 [--out dir] [--only tornade]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5311' }, out: { type: 'string', default: 'artifacts/refonte/C217' }, only: { type: 'string' } } });
const out = resolve(values.out); await mkdir(out, { recursive: true });
const errors = [], rows = [];
const check = (name, ok, detail) => { rows.push({ name, ok: Boolean(ok), detail }); console.log(ok ? '  ok ' : 'FAUX ', name, JSON.stringify(detail)); };
const WIDE = { width: 1280, height: 800 }, PHONE = { width: 390, height: 844 };

async function scene(name, search, viewport, run) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage({ viewport, ...(viewport.width < 600 ? { hasTouch: true, isMobile: true } : {}) }); page.setDefaultTimeout(90_000);
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text().slice(0, 300)}`); });
    const open = async (query) => {
      await page.goto(`http://127.0.0.1:${values.port}/${query}`);
      await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready' && Boolean(window.__FLAME_CORE__)); await page.waitForTimeout(700); // The waiting picture fades.
      await page.evaluate(() => {
        const core = window.__FLAME_CORE__, queue = core.renderer.backend.device.queue, sheet = new OffscreenCanvas(480, 300), g = sheet.getContext('2d', { willReadFrequently: true });
        window.hold = () => { core.setPaused(true); core.stop(); };
        window.steps = async (n) => { for (let i = 1; i <= n; i += 1) { if (i % 6 === 0 || i === n) core.stepOnce(); else core.stepSimulation(); if (i % 24 === 0) await queue.onSubmittedWorkDone(); } await queue.onSubmittedWorkDone(); };
        window.pixels = () => { core.renderFrame(); g.drawImage(document.querySelector('#flame-viewport'), 0, 0, 480, 300); return g.getImageData(0, 0, 480, 300).data; };
        /** Mean light of a part of the picture (shares of its width and height). */
        window.light = ([x0, y0, x1, y1]) => { const d = window.pixels(); let sum = 0, n = 0; for (let y = Math.round(y0 * 300); y < y1 * 300; y += 1) for (let x = Math.round(x0 * 480); x < x1 * 480; x += 1) { const k = (y * 480 + x) * 4; sum += (d[k] + d[k + 1] + d[k + 2]) / 3; n += 1; } return +(sum / n).toFixed(1); };
        window.place = () => ({ id: core.ambienceId, parts: [...new Set(core.scene.getObjectByName('core/ambience').children.map((o) => o.name.replace('core/', '')))], ground: core.scene.background.getHexString() });
      });
    };
    await open(search); await run(page, (id) => page.screenshot({ path: join(out, `${name}-${id}.png`) }), open);
  } catch (error) { check(`${name} : parcours complet`, false, String(error.stack).slice(0, 400)); } finally { await browser.close(); }
}

const tornade = () => scene('tornade', '?preset=tornade&tier=M', WIDE, async (page, shot, open) => {
  await page.evaluate(async () => { window.hold(); await window.steps(300); }); const at = await page.evaluate(() => window.place()); await shot('5s');
  check('la Tornade s’ouvre dans la plaine', at.id === 'plaine' && at.parts.includes('plain-ground') && !at.parts.some((p) => p.startsWith('clearing')), at);
  // Same fire, eight seconds apart on the clock of the décor: what differs is the dust and the clouds.
  const moved = await page.evaluate(async () => { const core = window.__FLAME_CORE__, time = core.weather.time, next = () => new Promise((r) => requestAnimationFrame(r)), change = async (y0, y1, step) => { await next(); const a = window.pixels(), was = time.value; await next(); core.advanceWeather = () => { time.value = was + step; }; const b = window.pixels(); delete core.advanceWeather; let sum = 0, n = 0; for (let y = Math.round(y0 * 300); y < y1 * 300; y += 1) for (let x = 0; x < 480; x += 1) { if (x > 150 && x < 320) continue; const k = (y * 480 + x) * 4; sum += Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]); n += 2; } return +(sum / n).toFixed(2); }; return { still: await change(0.7, 1, 0), dust: await change(0.72, 1, 1), sky: await change(0.02, 0.3, 8) }; });
  check('la poussière et les nuages tournent', moved.dust > moved.still + 1 && moved.sky > moved.still + 0.3, moved);
  const swap = await page.evaluate(() => { const core = window.__FLAME_CORE__, seen = []; for (const id of ['clairiere', 'forge', null]) { core.setAmbience(id); window.pixels(); seen.push(core.ambienceId); } return { seen, ...window.place() }; });
  check('changer de décor puis revenir', swap.seen.join() === 'clairiere,forge,plaine' && swap.parts.every((p) => p.startsWith('plain')), swap);
  await open('?preset=bois&decor=plaine&tier=S'); const other = await page.evaluate(() => window.place()); check('un lien pose la plaine sous une autre recette', other.id === 'plaine', other); await page.evaluate(async () => { window.hold(); await window.steps(120); }); await shot('bois');
  await open('?preset=torche&tier=S'); const torch = await page.evaluate(() => [window.place(), window.__FLAME_CORE__.scene.fog]); check('les autres recettes gardent le studio', torch[0].id === 'studio' && torch[0].parts.length === 0 && torch[1] === null, torch);
});

const WALL = [0.02, 0.24, 0.3, 0.42], GROUND = [0.05, 0.7, 0.95, 0.95];
const explosion = () => scene('explosion', '?preset=explosion&tier=M', WIDE, async (page, shot) => {
  await page.evaluate(async () => { window.hold(); await window.steps(30); }); const at = await page.evaluate(() => window.place()); await shot('caisse');
  check('l’Explosion s’ouvre dans la carrière', at.id === 'carriere' && at.parts.includes('quarry-blocks') && !at.parts.some((p) => p.startsWith('clearing')), at);
  const seen = await page.evaluate(async ({ WALL, GROUND }) => { const read = () => [window.light(WALL), window.light(GROUND)], rest = read(); window.__FLAME_CORE__.detonate(); let flash = [0, 0]; for (let i = 0; i < 10; i += 1) { await window.steps(4); const now = read(); flash = flash.map((v, k) => Math.max(v, now[k])); } return { rest, flash }; }, { WALL, GROUND }); await shot('eclair');
  check('sombre au repos', seen.rest[0] < 32 && seen.rest[1] < 40, seen.rest);
  check('la pierre et le sol renvoient l’éclair', seen.flash[0] > seen.rest[0] * 1.8 && seen.flash[1] > seen.rest[1] * 2.5, seen);
  const boards = await page.evaluate(async () => { const core = window.__FLAME_CORE__; await window.steps(400); const mesh = core.crate.mesh, m = core.camera.matrixWorld.clone(), list = []; for (let i = 0; i < mesh.count; i += 1) { mesh.getMatrixAt(i, m); list.push([Math.hypot(m.elements[12], m.elements[14]) / core.preset.worldHeight, m.elements[13]]); } return { far: +Math.max(...list.map(([r]) => r)).toFixed(2), high: +Math.max(...list.map(([, y]) => y)).toFixed(2) }; }); await shot('apres');
  check('les planches retombent sur le sol plat', boards.far < 2.6 && boards.high < 0.3, boards);
});

const mobile = () => scene('mobile', '?preset=tornade&tier=S', PHONE, async (page, shot, open) => {
  await page.evaluate(async () => { window.hold(); await window.steps(240); }); await shot('tornade');
  await page.locator('[aria-controls="ambience-panel"]').tap(); await page.waitForTimeout(300); await shot('panneau');
  const seen = []; for (const label of ['Studio', 'Clairière', 'Plaine', 'Carrière', 'Pleine lune', 'Forge', 'Sol mouillé']) {
    const button = page.locator('#ambience-panel [role="radio"]', { hasText: label }).first(); await button.scrollIntoViewIfNeeded(); const box = await button.boundingBox(); await button.tap(); await page.waitForTimeout(120);
    seen.push([label, await button.getAttribute('aria-checked'), Boolean(box && box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 844 && box.height >= 44)]); }
  check('téléphone : les sept décors se choisissent', seen.every(([, on, fits]) => on === 'true' && fits), seen);
  await open('?preset=explosion&tier=S'); await page.evaluate(async () => { window.hold(); await window.steps(20); window.__FLAME_CORE__.detonate(); await window.steps(30); }); await shot('explosion');
  const at = await page.evaluate(() => window.place()); check('téléphone : l’Explosion dans la carrière', at.id === 'carriere', at.id);
});

const started = Date.now(), wanted = Object.entries({ tornade, explosion, mobile }).filter(([name]) => !values.only || values.only.split(',').includes(name)).map(([, run]) => run);
await Promise.all([0, 1].map(async () => { while (wanted.length) await wanted.shift()(); }));
check('aucune erreur de page', errors.length === 0, errors);
await writeFile(join(out, 'lieux.json'), JSON.stringify({ date: new Date().toISOString(), seconds: Math.round((Date.now() - started) / 1000), rows }, null, 2));
const bad = rows.filter((row) => !row.ok).length; console.log(`[c217:lieux] ${rows.length - bad}/${rows.length} en ${Math.round((Date.now() - started) / 1000)} s`); assert.equal(bad, 0);
