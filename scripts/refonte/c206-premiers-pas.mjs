// C206: the first steps on the welcome fire. Headless Chrome, real GPU: the whole path with the mouse and
// with a finger, keyboard, closing, second visit, help, and the places where the guide must stay away.
// Usage (Portly server first): npm run c206:premiers-pas:browser -- --port 5311 [--out dir]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5311' }, out: { type: 'string', default: 'artifacts/refonte/C206/premiers-pas' } } });
const base = `http://127.0.0.1:${values.port}/`;
await mkdir(values.out, { recursive: true });
const errors = [], rows = [];
const check = (name, actual, expected) => { const ok = JSON.stringify(actual) === JSON.stringify(expected); rows.push({ name, ok, actual, ...(ok ? {} : { expected }) }); console.log(ok ? '  ok ' : 'FAUX ', name, ok ? '' : JSON.stringify({ actual, expected })); };

async function visitor(name, run, viewport = { width: 1280, height: 800 }) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport, ...(viewport.width < 600 ? { hasTouch: true, isMobile: true } : {}) }); page.setDefaultTimeout(60_000);
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  const text = page.locator('.first-steps-text');
  const v = {
    page, text,
    open: async (search = '') => { await page.goto(base + search); await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready'); },
    guide: () => page.locator('.first-steps').waitFor(),
    says: (sentence) => text.filter({ hasText: sentence }).waitFor({ timeout: 8000 }).then(() => sentence, async () => text.textContent().catch(() => null)),
    go: () => page.locator('.first-steps-go').click(),
    hold: async () => { const x = viewport.width / 2, y = viewport.height * 0.52; await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(1200); await page.mouse.up(); },
    count: async (wait = 0) => { await page.waitForTimeout(wait); return page.locator('.first-steps').count(); },
    seen: () => page.evaluate(() => localStorage.getItem('flame-lab:premiers-pas:v1')),
    fits: async () => { const b = await page.locator('.first-steps').boundingBox(); return b.x >= 0 && b.x + b.width <= viewport.width; },
  };
  try { await run(v); } catch (error) { check(`${name} : parcours complet`, String(error.stack).slice(0, 500), 'sans erreur'); } finally { await browser.close(); }
}

const path = (name, verb, viewport) => visitor(name, async (v) => {
  await v.open(); check(`${name} : le feu d’abord, seul`, await v.count(), 0); await v.guide();
  check(`${name} : souffler`, await v.says('Attisez le feu'), 'Attisez le feu'); await v.page.screenshot({ path: join(values.out, `${name}-1.png`) });
  await v.go(); check(`${name} : outil en main`, await v.says(`Maintenez le ${verb} sur les bûches`), `Maintenez le ${verb} sur les bûches`); await v.hold();
  check(`${name} : bûche`, await v.says('Ajoutez une bûche'), 'Ajoutez une bûche'); check(`${name} : le bouton orange appelle`, await v.page.locator('.detonate-cta[data-guided]').count(), 1);
  await v.page.locator('.detonate-cta').click(); check(`${name} : arroser`, await v.says('Et si on l’arrosait ?'), 'Et si on l’arrosait ?'); check(`${name} : tient dans l’écran`, await v.fits(), true);
  await v.go(); await v.hold(); check(`${name} : fini`, await v.says('À vous !'), 'À vous !'); check(`${name} : tient dans l’écran, à la fin`, await v.fits(), true); await v.page.screenshot({ path: join(values.out, `${name}-2.png`) });
  await v.go(); await v.page.waitForFunction(() => window.__FLAME_CORE__?.canRescue === true); check(`${name} : la cabane s’ouvre, guide rangé`, [await v.count(300), await v.seen()], [0, 'vu']);
}, viewport);
const again = () => visitor('retour', async (v) => {
  await v.open(); await v.guide(); await v.page.locator('.first-steps-close').click(); check('fermé d’un clic, retenu', [await v.count(), await v.seen()], [0, 'vu']);
  await v.open(); check('deuxième visite : pas de guide', await v.count(3500), 0);
  await v.page.locator('.help-trigger').click(); await v.page.getByRole('button', { name: 'Revoir les premiers pas' }).click(); check('l’aide le rouvre', await v.count(300), 1);
  // Space acts at the keyboard's own aim, in the middle of the scene: no button of the guide is needed.
  await v.page.keyboard.press('3'); await v.page.locator('#flame-viewport').focus(); await v.page.keyboard.down('Space'); await v.page.waitForTimeout(1200); await v.page.keyboard.up('Space');
  check('au clavier aussi', await v.says('Ajoutez une bûche'), 'Ajoutez une bûche');
});
const away = () => visitor('ailleurs', async (v) => {
  await v.open('?preset=bougie&tier=M'); check('bougie : pas de guide', await v.count(3500), 0);
  await v.page.locator('.help-trigger').click(); check('ni dans l’aide', await v.page.getByRole('button', { name: 'Revoir les premiers pas' }).count(), 0);
  await v.open('?preset=bois&tier=S&engine=approx'); check('approximation : pas de guide', await v.count(3500), 0);
});
await Promise.all([path('bureau', 'clic'), path('téléphone', 'doigt', { width: 390, height: 844 }).then(away), again()]);
check('aucune erreur de page', errors, []);
await writeFile(join(values.out, 'report.json'), JSON.stringify({ date: new Date().toISOString(), rows, errors }, null, 2));
const bad = rows.filter((row) => !row.ok).length;
console.log(`c206 premiers pas ${bad ? 'FAIL' : 'PASS'} : ${rows.length - bad}/${rows.length}`);
assert.equal(bad, 0);
