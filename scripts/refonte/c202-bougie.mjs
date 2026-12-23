// C202: the candle in the studio. Headless Chrome, real GPU: button and key B, breath held or brief with the
// mouse, spark in the smoke, water, pause, reset, table scene, phone, approximation, qualities and décors.
// State of the wick and brightness of the flame only; the image is not judged here.
// Usage (Portly server first): npm run c202:bougie:browser -- --port 5311 [--out dir]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5311' }, out: { type: 'string', default: 'artifacts/refonte/C202/bougie' } } });
const base = `http://127.0.0.1:${values.port}/`;
await mkdir(values.out, { recursive: true });
const errors = [], rows = [];
const check = (name, actual, expected) => { const ok = JSON.stringify(actual) === JSON.stringify(expected); rows.push({ name, ok, actual, ...(ok ? {} : { expected }) }); console.log(ok ? '  ok ' : 'FAUX ', name, ok ? '' : JSON.stringify({ actual, expected })); };
const truth = (name, value, detail) => { rows.push({ name, ok: Boolean(value), actual: detail }); console.log(value ? '  ok ' : 'FAUX ', name, detail ?? ''); };

/** One browser per visitor: several WebGPU studios in one headless Chrome sometimes hang at loading. */
async function visitor(name, run, viewport = { width: 1280, height: 800 }) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport, ...(viewport.width < 600 ? { hasTouch: true, isMobile: true } : {}) }); page.setDefaultTimeout(30_000);
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  page.on('dialog', (dialog) => { void dialog.accept(); });
  const api = {
    page,
    open: async (search) => { await page.goto(base + search); await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready' && Boolean(window.__FLAME_CORE__)); },
    lit: () => page.evaluate(() => window.__FLAME_CORE__.candle?.lit ?? null),
    /** Waits for simulated seconds, not for the wall clock: the machine may be busy. */
    wait: (seconds) => page.evaluate((s) => new Promise((resolve) => { const c = window.__FLAME_CORE__, end = c.solver.simulationTime + s; const look = () => (c.solver.simulationTime >= end ? resolve() : requestAnimationFrame(look)); look(); }), seconds),
    until: (lit) => page.waitForFunction((want) => window.__FLAME_CORE__.candle.lit === want, lit, { timeout: 8000 }).then(() => true, () => false),
    button: () => page.locator('.detonate-cta').allTextContents().then((all) => all.map((t) => t.replace(/\s*B$/, ''))),
    /** Screen position of a point above the wick, in shares of the domain's height. */
    at: (share) => page.evaluate((up) => {
      const c = window.__FLAME_CORE__, [x, y, z] = c.wick.point, p = c.camera.position.clone().set(x, y + up * c.preset.worldHeight, z).project(c.camera);
      const r = document.querySelector('#flame-viewport').getBoundingClientRect(); return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height];
    }, share),
    /** Mean brightness of the flame, 0…255, from the page itself. */
    glow: async () => {
      const [x, y] = await api.at(0.1), size = 24, image = await page.screenshot({ clip: { x: x - size / 2, y: y - size / 2, width: size, height: size } });
      return page.evaluate(async (data) => {
        const img = await createImageBitmap(await (await fetch(data)).blob()), g = new OffscreenCanvas(img.width, img.height).getContext('2d'); g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, img.width, img.height).data; let sum = 0; for (let i = 0; i < d.length; i += 4) sum += (d[i] + d[i + 1] + d[i + 2]) / 3; return Math.round(sum / (d.length / 4));
      }, `data:image/png;base64,${image.toString('base64')}`);
    },
    tool: (label) => page.locator('.tool-dock button, .dock button, button').filter({ hasText: new RegExp(`^${label}`) }).first().click(),
    hold: async (share, seconds) => { const [x, y] = await api.at(share); await page.mouse.move(x, y); await page.mouse.down(); await api.wait(seconds); await page.mouse.up(); },
  };
  try { await run(api); } catch (error) { check(`${name} : parcours complet`, String(error.stack).slice(0, 500), 'sans erreur'); } finally { await browser.close(); }
}

const button = () => visitor('bouton', async (v) => {
  await v.open('?preset=bougie&tier=M'); await v.wait(2);
  check('allumée, un bouton', [await v.lit(), await v.button()], [true, ['Souffler la bougie']]);
  const before = await v.glow(); await v.page.screenshot({ path: join(values.out, 'allumee.png') });
  await v.page.locator('.detonate-cta').click(); truth('le bouton l’éteint', await v.until(false)); await v.wait(1);
  const out = await v.glow(); await v.page.screenshot({ path: join(values.out, 'fumee.png') });
  truth('plus de flamme à l’image', before > 120 && out < 60, `${before} → ${out}`); check('le bouton propose de rallumer', await v.button(), ['Rallumer la bougie']);
  await v.page.keyboard.press('b'); truth('B la rallume', await v.until(true)); await v.wait(2.5);
  const again = await v.glow(); truth('la flamme est revenue', again > before * 0.7, `${before} → ${again}`);
  await v.page.keyboard.press('p'); await v.page.keyboard.press('b'); await v.page.waitForTimeout(500); check('en pause, rien ne bouge', await v.lit(), true);
  await v.page.keyboard.press('p'); truth('le souffle part à la reprise', await v.until(false));
  await v.wait(7); check('éteinte pour de bon', [await v.lit(), await v.page.evaluate(() => window.__FLAME_CORE__.metrics.activity.fire)], [false, 0]);
  const sound = await v.page.evaluate(() => { const c = window.__FLAME_CORE__; return [c.combustion.ignitionHeat, c.solver.combustion.ignitionHeat]; }); check('réglages de la recette rendus après la fumée', sound[0], sound[1]);
  await v.page.evaluate(() => window.__FLAME_CORE__.resetSimulation()); truth('relancer la simulation rallume', await v.until(true));
});
const hand = () => visitor('à la main', async (v) => {
  await v.open('?preset=bougie&tier=M'); await v.wait(1.5);
  await v.page.keyboard.press('3'); await v.hold(0, 0.12); await v.wait(0.5); check('souffle bref : elle tient', await v.lit(), true);
  await v.hold(0, 0.9); check('souffle tenu : elle s’éteint', await v.lit(), false);
  await v.wait(0.8); await v.page.keyboard.press('5'); await v.hold(0.08, 0.1); truth('étincelle dans la fumée : rallumée', await v.until(true));
  await v.wait(1.5); await v.page.keyboard.press('4'); await v.hold(0, 2.5); truth('l’eau la noie', await v.until(false)); check('sans fumée', await v.page.evaluate(() => { const c = window.__FLAME_CORE__; return c.wick.smoking(c.solver.simulationTime); }), false);
  await v.page.screenshot({ path: join(values.out, 'noyee.png') });
  check('un seul message : le bouton', [await v.button(), await v.page.locator('.wet-fire-notice').count()], [['Rallumer la bougie'], 0]);
  await v.page.locator('.detonate-cta').click(); await v.wait(2.5); await v.page.screenshot({ path: join(values.out, 'sechee.png') }); const glow = await v.glow(); truth('rallumée et sèche', await v.lit() && glow > 100, glow);
});
const places = () => visitor('lieux', async (v) => {
  await v.open('?scene=bougie&preset=bougie&tier=M'); await v.wait(1);
  check('table : la bougie de la recette, elle seule', await v.page.evaluate(() => { const s = window.__FLAME_CORE__.scene, seen = (n) => { let o = s.getObjectByName(n); if (!o) return null; for (; o; o = o.parent) if (!o.visible) return false; return true; }; return ['core/candle', 'Table/plateau', 'Cire', 'Meche'].map(seen); }), [true, true, false, false]);
  await v.page.screenshot({ path: join(values.out, 'table.png') });
  await v.page.keyboard.press('b'); truth('table : elle s’éteint', await v.until(false)); await v.wait(0.5); await v.page.keyboard.press('b'); truth('table : elle se rallume', await v.until(true));
  await v.page.evaluate(async () => { const c = window.__FLAME_CORE__; for (const id of ['clairiere', 'studio']) { c.setAmbience?.(id); await new Promise((r) => setTimeout(r, 700)); } });
  await v.open('?preset=bois&tier=M'); check('Feu de bois : ni mèche ni bouton', [await v.lit(), (await v.button()).filter((t) => /bougie/.test(t))], [null, []]);
});
const phone = () => visitor('téléphone', async (v) => {
  await v.open('?preset=bougie'); await v.wait(1.5); await v.page.screenshot({ path: join(values.out, 'telephone.png') });
  const box = await v.page.locator('.detonate-cta').boundingBox(); truth('bouton au doigt, dans l’écran', box.height >= 44 && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844, `${Math.round(box.width)} × ${Math.round(box.height)}`);
  await v.page.locator('.detonate-cta').tap(); truth('un toucher l’éteint', await v.until(false));
}, { width: 390, height: 844 });
const qualities = () => visitor('qualités', async (v) => {
  await v.open('?preset=bougie&tier=S&engine=approx'); check('approximation : pas de mèche, pas de bouton', [await v.lit(), await v.button()], [null, []]);
  await v.open('?preset=bougie&tier=S');
  for (const tier of ['S', 'L']) {
    await v.page.evaluate((t) => { const c = window.__FLAME_CORE__; if (c.gridTier !== t) c.setTier(t); }, tier); await v.wait(1.2);
    for (const model of ['point', 'field']) { await v.page.evaluate((m) => window.__FLAME_CORE__.setFireLightModel?.(m), model); await v.wait(0.4); const glow = await v.glow(); truth(`grille ${tier}, lumière ${model} : flamme`, glow > 90, glow); }
    await v.page.evaluate(() => window.__FLAME_CORE__.blowCandle()); truth(`grille ${tier} : éteinte`, await v.until(false)); await v.wait(1.2);
    await v.page.screenshot({ path: join(values.out, `fumee-${tier}.png`) }); await v.page.evaluate(() => window.__FLAME_CORE__.lightCandle()); await v.wait(1);
  }
});
await Promise.all([button().then(qualities), hand(), places().then(phone)]);
check('aucune erreur de page', errors, []);
await writeFile(join(values.out, 'report.json'), JSON.stringify({ date: new Date().toISOString(), rows, errors }, null, 2));
const bad = rows.filter((row) => !row.ok).length;
console.log(`c202 bougie ${bad ? 'FAIL' : 'PASS'} : ${rows.length - bad}/${rows.length}`);
assert.equal(bad, 0);
