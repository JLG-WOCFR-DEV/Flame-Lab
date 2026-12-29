// C204: a shared link opens the scene as it was seen: camera, fire, décor, weather, looks. Headless Chrome, real
// GPU, the link copied by the « Partager » button and opened by a visitor with empty storage. State only.
// Usage (Portly server first): npm run c204:lien:browser -- --port 5311 [--out dir]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5311' }, out: { type: 'string', default: 'artifacts/refonte/C204/lien' } } });
const base = `http://127.0.0.1:${values.port}/`;
await mkdir(values.out, { recursive: true });
const errors = [], rows = [];
const check = (name, ok, detail) => { rows.push({ name, ok: Boolean(ok), detail }); console.log(ok ? '  ok ' : 'FAUX ', name, ok ? '' : JSON.stringify(detail)); };

async function visitor(name, run, viewport = { width: 1280, height: 800 }) {
  // One browser per visitor: several WebGPU studios in one headless Chrome sometimes hang at loading.
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport, permissions: ['clipboard-read', 'clipboard-write'], ...(viewport.width < 600 ? { hasTouch: true, isMobile: true } : {}) });
  const page = await context.newPage(); page.setDefaultTimeout(30_000);
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  const ready = async () => { await page.waitForTimeout(150); await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready' && Boolean(window.__FLAME_CORE__)); await page.waitForTimeout(400); };
  const panel = async () => { if (!await page.locator('#ambience-panel').isVisible()) await page.getByRole('button', { name: /^Ambiance/ }).click(); };
  try {
    return await run({
      page, ready, open: async (href) => { await page.goto(href); await ready(); },
      press: async (label) => { await panel(); await page.locator('#ambience-panel button').filter({ hasText: label }).first().click(); await ready(); },
      close: () => page.keyboard.press('Escape'),
      /** What the panel says, the fire and décor of the engine, the camera on screen. */
      seen: async () => { await panel(); const state = await page.evaluate(() => {
        const c = window.__FLAME_CORE__, on = (text) => [...document.querySelectorAll('#ambience-panel .look-grid button')].find((b) => b.textContent.includes(text))?.getAttribute('aria-pressed') ?? null, pose = c.getCameraPose();
        return { fire: c.foyerMode ?? null, decor: c.ambienceId, preset: c.presetId, radios: [...document.querySelectorAll('#ambience-panel [aria-checked="true"]')].map((b) => b.querySelector('.field-label')?.textContent ?? b.textContent),
          lens: on('Objectif'), smoke: on('sculptée'), sheets: on('nappes'), sheetsDrawn: c.flameSheets ?? null, camera: [...pose.position, ...pose.target, pose.fov].map((v) => +v.toFixed(3)) }; });
      await page.keyboard.press('Escape'); return state; },
      share: async () => { await page.getByRole('button', { name: 'Exporter la scène' }).or(page.locator('.export-menu summary')).first().click(); await page.getByRole('button', { name: 'Partager' }).click();
        await page.waitForFunction(() => /Lien/.test(document.querySelector('.action-notice')?.textContent ?? '')); return page.evaluate(() => navigator.clipboard.readText()); },
    });
  } catch (error) { check(`${name} : parcours complet`, false, String(error.stack).slice(0, 600)); return null; } finally { await browser.close(); }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Everything alike, the camera within 5 mm (it may still be gliding by a hair when read). */
const alike = ({ camera: a, ...restA }, { camera: b, ...restB }) => same(restA, restB) && a.every((x, i) => Math.abs(x - b[i]) < 0.005);

// 1. Everything chosen by hand on the welcome fire.
async function byHand() {
const chosen = await visitor('auteur', async (v) => {
  await v.open(base); for (const label of ['Pleine lune', 'Neige', 'Objectif de caméra', 'Fumée sculptée', 'Flammes en nappes']) await v.press(label); await v.close();
  await v.page.mouse.move(820, 300); await v.page.mouse.down({ button: 'right' }); await v.page.mouse.move(980, 260, { steps: 8 }); await v.page.mouse.up({ button: 'right' }); 
  // The orbit glides to a stop: the link carries the view of the moment it is copied.
  await v.page.evaluate(async () => { const at = () => window.__FLAME_CORE__.getCameraPose().position.map((x) => x.toFixed(5)).join(); for (let last = '', i = 0; i < 50 && last !== at(); i += 1) { last = at(); await new Promise((r) => setTimeout(r, 200)); } });
  const seen = await v.seen(), url = await v.share(); await v.page.screenshot({ path: join(values.out, 'auteur.png') }); return { seen, url };
});
if (chosen) {
  check('auteur : tout est réglé à la main', same([chosen.seen.radios, chosen.seen.lens, chosen.seen.smoke, chosen.seen.sheets], [['Pleine lune', 'Neige'], 'false', 'true', 'false']), chosen.seen);
  await visitor('invité', async (v) => {
    await v.open(chosen.url); const seen = await v.seen(); await v.page.screenshot({ path: join(values.out, 'invite.png') });
    check('invité : même feu, même décor, même météo, même rendu, même caméra', alike(seen, chosen.seen), { auteur: chosen.seen, invite: seen });
    await v.press('Clairière'); await v.press('Aucune'); await v.close(); await v.page.waitForTimeout(700); await v.page.reload(); await v.ready();
    const after = await v.seen(); check('invité : ses propres choix survivent au rechargement', same(after.radios, ['Clairière', 'Aucune']) && after.lens === 'false' && after.fire === 'buches', after);
  });
}
}
// 2. The welcome scene, untouched: nothing added to the address, and each screen keeps its own framing.
async function untouched() {
const plain = await visitor('accueil', async (v) => { await v.open(base); return { seen: await v.seen(), url: await v.share(), address: v.page.url() }; });
if (plain) {
  check('accueil : l’adresse ne nomme pas l’ambiance', !/[?&](decor|meteo|objectif|fumee|nappes)=/.test(plain.url + plain.address), plain.url.slice(0, 120));
  await visitor('accueil partagé', async (v) => { await v.open(plain.url); const seen = await v.seen(); check('accueil partagé : même scène, même caméra', alike(seen, plain.seen), { auteur: plain.seen, invite: seen }); });
  const home = await visitor('téléphone', async (v) => { await v.open(base); return v.seen(); }, { width: 390, height: 844 });
  await visitor('accueil partagé, téléphone', async (v) => { await v.open(plain.url); const seen = await v.seen(); check('accueil partagé sur téléphone : cadré pour le téléphone', alike(seen, home ?? plain.seen), { attendu: home?.camera, invite: seen.camera }); }, { width: 390, height: 844 });
}
}
// 3. Another recipe, with a décor of its own.
async function other() {
const candle = await visitor('torche', async (v) => { await v.open(`${base}?preset=torche&tier=S`); await v.press('Forge'); await v.press('Pluie'); await v.close(); return { seen: await v.seen(), url: await v.share() }; });
if (candle) await visitor('torche partagée', async (v) => { await v.open(candle.url); const seen = await v.seen(); check('Torche dans la forge, sous la pluie', alike(seen, candle.seen) && seen.decor === 'forge', { auteur: candle.seen, invite: seen }); });
}
await Promise.all([byHand().then(other), untouched()]);
check('aucune erreur de page', errors.length === 0, errors);
await writeFile(join(values.out, 'report.json'), JSON.stringify({ date: new Date().toISOString(), rows, errors }, null, 2));
const bad = rows.filter((row) => !row.ok).length; console.log(`[C204] lien ${bad ? 'FAIL' : 'PASS'} · ${rows.length - bad}/${rows.length}`);
assert.equal(bad, 0);
