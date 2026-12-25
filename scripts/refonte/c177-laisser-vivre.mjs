#!/usr/bin/env node
// C177: a fire one leaves alone, in the real studio. Headless Chrome, real GPU. It judges places and amounts, not beauty.
//   seve     the pockets of sap: rhythm, one place for the flash, the jet and the sparks, silence when wet or out
//   soin     the hearth left to itself in fireplace mode: it adds its own logs, and they catch
//   bureau, mobile   the buttons, the mode without interface, the hand given back, the sound put back
// Usage (Portly server first): npm run c177:vivre:browser -- --port 5311 [--out dir] [--only seve,bureau]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5311' }, out: { type: 'string', default: 'artifacts/refonte/C177' }, only: { type: 'string' } } });
const out = resolve(values.out); await mkdir(out, { recursive: true });
const errors = [], rows = [];
const check = (name, ok, detail) => { rows.push({ name, ok: Boolean(ok), detail }); console.log(ok ? '  ok ' : 'FAUX ', name, JSON.stringify(detail)); };

async function scene(name, search, viewport, run) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const page = await browser.newPage({ viewport, ...(viewport.width < 600 ? { hasTouch: true, isMobile: true } : {}) }); page.setDefaultTimeout(90_000);
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text().slice(0, 300)}`); });
    await page.goto(`http://127.0.0.1:${values.port}/${search}`);
    await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready' && Boolean(window.__FLAME_CORE__));
    await page.evaluate(() => {
      const core = window.__FLAME_CORE__, queue = core.renderer.backend.device.queue, sheet = new OffscreenCanvas(480, 300), g = sheet.getContext('2d', { willReadFrequently: true });
      window.hold = () => { core.setPaused(true); core.stop(); };
      /** `each` sees the scene after every step. */
      window.steps = async (n, each) => { for (let i = 1; i <= n; i += 1) { core.stepSimulation(); if (each?.(i) === false) break; if (i % 24 === 0) await queue.onSubmittedWorkDone(); } await queue.onSubmittedWorkDone(); };
      window.pixels = () => { core.renderFrame(); g.drawImage(document.querySelector('#flame-viewport'), 0, 0, 480, 300); return g.getImageData(0, 0, 480, 300).data; };
    });
    await run(page, (id) => page.screenshot({ path: join(out, `${name}-${id}.png`) }));
  } catch (error) { check(`${name} : parcours complet`, false, String(error.stack).slice(0, 400)); } finally { await browser.close(); }
}
const WIDE = { width: 1280, height: 800 }, PHONE = { width: 390, height: 844 };

const seve = () => scene('seve', '?tier=M', WIDE, async (page, shot) => {
  await page.keyboard.press('h');
  const rhythm = await page.evaluate(async () => {
    const core = window.__FLAME_CORE__, times = []; window.hold(); core.resetSimulation(); let last = core.metrics.fx.saps ?? 0; const from = core.solver.simulationTime;
    await window.steps(60 * 60, () => { const now = core.metrics.fx.saps ?? 0; if (now > last) { times.push(+(core.solver.simulationTime - from).toFixed(2)); last = now; } });
    return { times, gaps: times.slice(1).map((t, i) => +(t - times[i]).toFixed(1)) };
  });
  check('sève : de temps en temps, jamais en rafale', rhythm.times.length >= 4 && rhythm.times.length <= 14 && Math.min(...rhythm.gaps) >= 3.5 && new Set(rhythm.gaps).size > 2, rhythm);
  // One burst seen from close by: the step before, then the flash, the jet, the sparks.
  const near = await page.evaluate(async () => {
    const core = window.__FLAME_CORE__, before = core.metrics.fx.saps; let found = null;
    await window.steps(60 * 30, () => { if (core.metrics.fx.saps > before) { found = core.keeper.burst.pop; return false; } });
    window.sap = found; const p = found.point, n = found.normal, eye = core.camera.position.clone(), far = [eye.x - p[0], eye.y - p[1], eye.z - p[2]], s = 0.55 / Math.hypot(...far);
    core.setCameraPose({ position: [p[0] + far[0] * s, p[1] + far[1] * s + 0.05, p[2] + far[2] * s], target: [p[0], p[1] + 0.06, p[2]], fov: 40 }); core.renderFrame();
    return { point: p.map((v) => +v.toFixed(3)), normal: n.map((v) => +v.toFixed(2)), power: +found.power.toFixed(2), brushes: core.activeBrushIds?.() ?? null };
  });
  await shot('0');
  for (const [id, n] of [['1', 2], ['2', 3], ['3', 6], ['4', 12], ['5', 24]]) { await page.evaluate(async (k) => { await window.steps(k); window.__FLAME_CORE__.renderFrame(); }, n); await shot(id); }
  check('sève : un point du bois, face ouverte', near.point[1] > 0.02 && Math.hypot(near.point[0], near.point[2]) < 0.7 && Math.abs(Math.hypot(...near.normal) - 1) < 0.02, near);
  const quiet = await page.evaluate(async () => { const core = window.__FLAME_CORE__, before = core.metrics.fx.saps; core.setWoodPace(12); await window.steps(60 * 22); const fell = core.metrics.fx.saps; await window.steps(60 * 25); return { during: fell - before, after: core.metrics.fx.saps - fell, pace: core.woodPace }; });
  check('sève : plus rien sur des braises', quiet.after === 0 && quiet.pace === 1, quiet);
});

const soin = () => scene('soin', '?tier=M', WIDE, async (page, shot) => {
  await page.keyboard.press('h');
  // The slow wood would need eleven minutes: the clock is pushed by the fast pace up to the first log, then left slow.
  const seen = await page.evaluate(async () => {
    const core = window.__FLAME_CORE__, session = core.foyerSession, level = () => +session.hearthLevel(core.preset, core.solver.simulationTime).toFixed(2), at = () => +session.clock(core.solver.simulationTime).toFixed(0);
    window.hold(); core.resetSimulation(); await window.steps(60 * 30); core.setHearthside(true); const slow = core.woodPace, log = [];
    core.setWoodPace(12); let logs = core.logFeed.count ?? session.feed.landings().length;
    for (let i = 0; i < 30 && log.length < 3; i += 1) { let grew = false; await window.steps(60, () => { const now = session.feed.landings().filter(Number.isFinite).length; if (now > logs) { logs = now; grew = true; return false; } }); if (grew) log.push({ at: at(), level: level() }); }
    const after = []; for (let i = 0; i < 4; i += 1) { await window.steps(120); after.push([at(), level()]); }
    return { slow, log, after, pace: core.woodPace, lit: core.logFeed.lit };
  }); await shot('nourri');
  check('cheminée : le bois brûle lentement', seen.slow === 0.35, seen.slow);
  check('cheminée : elle remet du bois avant de faiblir', seen.log.length >= 2 && seen.log[0].level > 0.2 && seen.lit !== false && seen.after.every(([, l]) => l > 0.2), seen);
  const left = await page.evaluate(() => { const core = window.__FLAME_CORE__; core.setHearthside(false); return { pace: core.woodPace, on: core.hearthside }; });
  check('cheminée : le bois reprend son rythme ensuite', left.pace === 1 && left.on === false, left);
});

const mode = (name, viewport) => scene(name, '?tier=S', viewport, async (page, shot) => {
  const phone = viewport.width < 600, press = (label) => page.getByRole('button', { name: label, exact: true })[phone ? 'tap' : 'click']();
  await page.waitForTimeout(1500); await shot('boutons');
  const row = await page.evaluate(() => { const all = [...document.querySelectorAll('.hearth-actions button')].map((b) => { const r = b.getBoundingClientRect(); return { label: b.getAttribute('aria-label') ?? b.textContent, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; }); return { all, inside: all.every((r) => r.x >= 0 && r.x + r.w <= innerWidth && r.y >= 0 && r.y + r.h <= innerHeight && r.w >= 36 && r.h >= 36), wide: document.documentElement.scrollWidth <= innerWidth }; });
  check(`${name} : les boutons tiennent`, row.inside && row.wide && row.all.length >= 3, row.all);
  await press('Accélérer le bois jusqu’aux braises'); const fast = await page.evaluate(() => [window.__FLAME_CORE__.woodPace, document.querySelector('.hearth-actions [aria-pressed="true"]') !== null]); await shot('accelere');
  await press('Accélérer le bois jusqu’aux braises'); const back = await page.evaluate(() => window.__FLAME_CORE__.woodPace);
  check(`${name} : accélérer, puis revenir`, fast[0] === 12 && fast[1] && back === 1, { fast, back });
  if (phone) await page.locator('.sound-toggle').tap();
  const before = await page.evaluate(() => { const core = window.__FLAME_CORE__; return { muted: JSON.stringify(Object.entries(localStorage).filter(([k]) => /audio|son/i.test(k))), eye: core.camera.position.toArray(), breath: core.metrics.fx?.breaths ?? 0 }; });
  await press('Mode cheminée'); await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('.hearthside-hint') ?? document.body).opacity) > 0.9 && document.querySelector('.hearthside-hint')).catch(() => undefined);
  const on = await page.evaluate(() => { const visible = [...document.querySelectorAll('.studio button, .studio header, .studio input')].filter((n) => n.checkVisibility({ opacityProperty: true, visibilityProperty: true })).length; const hint = document.querySelector('.hearthside-hint'); return { visible, muted: JSON.parse(localStorage.getItem('flame-lab:fire-audio:v1') ?? '{}').muted ?? false, hint: hint ? +getComputedStyle(hint).opacity : -1, mode: document.querySelector('.studio').dataset.hearthside, pace: window.__FLAME_CORE__.woodPace, full: Boolean(document.fullscreenElement), cursor: getComputedStyle(document.querySelector('#flame-viewport')).cursor }; });
  await shot('indice'); await page.waitForTimeout(4600); await shot('seul');
  const later = await page.evaluate(() => { const core = window.__FLAME_CORE__; return { hint: +getComputedStyle(document.querySelector('.hearthside-hint')).opacity, eye: core.camera.position.toArray() }; });
  const moved = Math.hypot(...later.eye.map((v, i) => v - before.eye[i])) / Math.hypot(...before.eye);
  check(`${name} : le feu seul, un mot puis plus rien`, on.visible === 0 && on.muted === false && on.hint > 0.5 && later.hint < 0.05 && on.mode === 'true' && on.pace === 0.35, { ...on, later: later.hint });
  check(`${name} : la caméra bouge à peine`, moved > 0.0005 && moved < 0.1, +moved.toFixed(4));
  const p = [viewport.width / 2, viewport.height * 0.6]; if (phone) await page.touchscreen.tap(...p); else await page.mouse.click(...p); await page.waitForTimeout(600);
  const end = await page.evaluate(() => { const core = window.__FLAME_CORE__; return { mode: document.querySelector('.studio').dataset.hearthside ?? null, pace: core.woodPace, muted: JSON.stringify(Object.entries(localStorage).filter(([k]) => /audio|son/i.test(k))), breath: core.metrics.fx?.breaths ?? 0, full: Boolean(document.fullscreenElement), buttons: document.querySelectorAll('.hearth-actions button').length }; });
  check(`${name} : un geste rend la main, et rien d’autre`, end.mode === null && end.pace === 1 && end.muted === before.muted && before.muted.includes('true') === phone && end.breath === before.breath && !end.full && end.buttons >= 3, { ...end, same: end.muted === before.muted }); await shot('rendu');
});

const started = Date.now(), wanted = Object.entries({ seve, bureau: () => mode('bureau', WIDE), mobile: () => mode('mobile', PHONE), soin }).filter(([name]) => !values.only || values.only.split(',').includes(name)).map(([, run]) => run);
await Promise.all([0, 1].map(async () => { while (wanted.length) await wanted.shift()(); }));
check('aucune erreur de page', errors.length === 0, errors);
await writeFile(join(out, 'vivre.json'), JSON.stringify({ date: new Date().toISOString(), seconds: Math.round((Date.now() - started) / 1000), rows }, null, 2));
const bad = rows.filter((row) => !row.ok).length; console.log(`[c177:vivre] ${rows.length - bad}/${rows.length} en ${Math.round((Date.now() - started) / 1000)} s`); assert.equal(bad, 0);
