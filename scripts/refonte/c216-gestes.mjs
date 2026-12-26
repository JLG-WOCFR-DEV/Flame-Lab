#!/usr/bin/env node
// C216: the gestures are heard in the real studio. Headless Chrome, real GPU, the page's own audio graph.
//   logs    the breath and the water: silent before, heard while held, silent after; the can runs out; mute; pause
//   candle  the « Souffler » button is heard too
//   approx  the same two gestures on the approximate engine
// Usage (Portly server first): npm run c216:gestes:browser -- --port 5311 [--out dir]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5311' }, out: { type: 'string', default: 'artifacts/refonte/C216' } } });
const out = resolve(values.out); await mkdir(out, { recursive: true });
const errors = [], rows = [];
const check = (name, ok, detail) => { rows.push({ name, ok: Boolean(ok), detail }); console.log(ok ? '  ok ' : 'FAUX ', name, JSON.stringify(detail)); };

/** Follows the page's sounds from the outside: which source feeds which gain, and how loud it is now. */
function probe() {
  const Native = window.AudioContext, made = window.sounds = [];
  window.AudioContext = class extends Native {
    constructor(...args) { super(...args); window.audio = this; }
    createBufferSource() { const source = super.createBufferSource(), sound = { source, gain: null, on: false }; made.push(sound);
      const connect = source.connect.bind(source), stop = source.stop.bind(source), start = source.start.bind(source);
      source.connect = (node, ...rest) => { if (node instanceof GainNode) sound.gain = node; return connect(node, ...rest); };
      source.start = (...a) => { sound.on = true; start(...a); }; source.stop = (...a) => { sound.on = false; stop(...a); };
      return source; }
  };
  const loop = (seconds) => Math.max(0, ...made.filter((s) => s.on && s.source.loop && s.gain && Math.abs(s.source.buffer.duration - seconds) < 0.01).map((s) => s.gain.gain.value));
  /** The loops are told apart by their length (LOOP_SECONDS). */
  window.hear = () => ({ state: window.audio?.state ?? null, souffle: +loop(5).toFixed(4), eau: +loop(4).toFixed(4) });
}
async function scene(name, search, run) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); page.setDefaultTimeout(60_000); await page.addInitScript(probe);
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text().slice(0, 300)}`); });
    await page.goto(`http://127.0.0.1:${values.port}/${search}`);
    await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready' && Boolean(window.__FLAME_CORE__));
    const hear = () => page.evaluate(() => window.hear());
    /** Waits on the sound itself: a loaded machine only makes it later. */
    const until = (key, loud, ms = 40_000) => page.waitForFunction(([k, l]) => l ? window.hear()[k] > 0.01 : window.hear()[k] < 0.002, [key, loud], { timeout: ms }).then(() => true, () => false);
    await run({ page, hear, until });
  } catch (error) { check(`${name} : parcours complet`, false, String(error.stack).slice(0, 400)); } finally { await browser.close(); }
}
const gestures = (name) => async ({ page, hear, until }) => {
  const box = await page.locator('#flame-viewport').boundingBox(), x = box.x + box.width / 2, y = box.y + box.height * 0.6;
  await page.keyboard.press('3'); await page.mouse.move(x, y);
  // The first press also unlocks the sound.
  await page.mouse.down(); const breath = await until('souffle', true), held = await hear(); await page.mouse.up(); const quiet = await until('souffle', false);
  check(`${name} : le souffle s’entend tant qu’on appuie`, breath && held.eau === 0 && quiet, { held, after: await hear() });
  await page.keyboard.press('4'); await page.waitForTimeout(150); const before = await hear();
  await page.mouse.down(); const water = await until('eau', true), pouring = await hear(), empty = await until('eau', false); const still = await page.evaluate(() => window.__FLAME_CORE__.metrics.fx.pour); await page.mouse.up();
  check(`${name} : l’eau s’entend, puis se tait quand l’arrosoir est vide`, before.eau < 0.002 && water && empty && still === 0, { pouring, still });
  return { x, y };
};
const logs = () => scene('buches', '?tier=S', async (kit) => {
  await gestures('bûches')(kit); const { page, hear, until } = kit;
  await page.keyboard.press('3'); await page.mouse.down(); const again = await until('souffle', true);
  await page.evaluate(() => window.__FLAME_CORE__.setPaused(true)); await page.waitForTimeout(300); const paused = await hear();
  await page.evaluate(() => window.__FLAME_CORE__.setPaused(false)); const back = await until('souffle', true); await page.mouse.up(); await until('souffle', false);
  check('bûches : la pause coupe le souffle, la reprise le rend', again && paused.state === 'suspended' && paused.souffle === 0 && back, paused);
  await page.locator('.sound-toggle').click(); await page.locator('#flame-viewport').hover(); await page.mouse.down(); await page.waitForTimeout(700); const muted = await hear(); await page.mouse.up();
  check('bûches : son coupé, geste muet', muted.state === 'suspended' && muted.souffle === 0, muted);
});
const candle = () => scene('bougie', '?preset=bougie&tier=S', async ({ page, hear, until }) => {
  await page.locator('#flame-viewport').click({ position: { x: 200, y: 300 } });
  await page.getByRole('button', { name: /Souffler/ }).first().click(); const heard = await until('souffle', true), now = await hear(), quiet = await until('souffle', false);
  check('bougie : le bouton Souffler s’entend', heard && quiet, now);
});
await Promise.all([logs(), (async () => { await candle(); await scene('basique', '?engine=approx', gestures('basique')); })()]);
check('aucune erreur de page', errors.length === 0, errors);
await writeFile(join(out, 'gestes.json'), JSON.stringify({ date: new Date().toISOString(), rows }, null, 2));
const bad = rows.filter((row) => !row.ok).length; console.log(`[c216:gestes] ${rows.length - bad}/${rows.length}`); assert.equal(bad, 0);
