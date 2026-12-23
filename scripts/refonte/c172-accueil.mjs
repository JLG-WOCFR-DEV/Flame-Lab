// C172: the studio opens on the logs that burn out, in the clearing. Headless Chrome, real GPU, fresh storage
// per visitor: bare address, choice remembered, recipes and décors, links that keep their fire, saved view,
// reset, visual approximation, phone. Fire, décor, loading picture and address only; the image is not judged.
// Usage (Portly server first): npm run c172:accueil:browser -- --port 5311 [--out dir]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5311' }, out: { type: 'string', default: 'artifacts/refonte/C172/accueil' } } });
const base = `http://127.0.0.1:${values.port}/`;
await mkdir(values.out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const LOGS = 'buches/clairiere', OLD = 'null/studio';
const errors = [], rows = [];
const check = (name, actual, expected) => { const ok = JSON.stringify(actual) === JSON.stringify(expected); rows.push({ name, ok, actual, ...(ok ? {} : { expected }) }); console.log(ok ? '  ok ' : 'FAUX ', name, ok ? '' : JSON.stringify({ actual, expected })); };

async function visitor(name, run, viewport = { width: 1280, height: 800 }) {
  const context = await browser.newContext({ viewport, ...(viewport.width < 600 ? { hasTouch: true, isMobile: true } : {}) });
  const page = await context.newPage(); page.setDefaultTimeout(30_000);
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  page.on('dialog', (dialog) => { void dialog.accept(); });
  await page.addInitScript(() => {
    window.previews = [];
    new MutationObserver(() => {
      const image = document.querySelector('[data-flame-preview][data-state="visible"] img');
      const id = image && new URL(image.src).pathname.match(/([\w-]+)-atlas/)?.[1];
      if (id && window.previews.at(-1) !== id) window.previews.push(id);
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state', 'src'] });
  });
  const ready = async () => { await page.waitForTimeout(150); await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready' && Boolean(window.__FLAME_CORE__)); await page.waitForTimeout(100); };
  const api = {
    page, ready,
    open: async (search = '') => { await page.goto(search.startsWith('http') ? search : base + search); await ready(); },
    fire: () => page.evaluate(() => { const c = window.__FLAME_CORE__; return `${c.foyerMode ?? null}/${c.ambienceId ?? 'studio'}`; }),
    preset: () => page.evaluate(() => window.__FLAME_CORE__.presetId),
    previews: () => page.evaluate(() => window.previews),
    query: () => page.evaluate(() => new URL(location.href).searchParams.get('foyer')),
    toggle: async () => {
      const button = page.getByRole('button', { name: /Bûches qui se consument/ });
      if (!await button.isVisible()) await page.getByRole('button', { name: /^Ambiance/ }).click();
      await button.click(); await ready(); await page.keyboard.press('Escape');
    },
    pick: async (list, label) => {
      await page.locator('.recipes-trigger').click();
      await page.getByRole('button', { name: list, exact: true }).click();
      await page.locator('.preset').filter({ hasText: label }).first().click(); await ready();
    },
  };
  try { await run(api); } catch (error) {
    const at = await page.evaluate(() => [location.href, document.querySelector('.studio')?.dataset.phase, document.querySelector('[role="alert"]')?.textContent, document.visibilityState].join(' ')).catch((e) => e.message);
    check(`${name} : parcours complet`, String(error.stack).slice(0, 500) + at, 'sans erreur');
  } finally { await context.close(); }
}

const wanted = [
  visitor.bind(null, 'première visite', async (v) => {
    await v.open(); check('adresse nue : bûches dans la clairière', [await v.preset(), await v.fire()], ['bois', LOGS]);
    check('image d’attente des bûches, et elle seule', await v.previews(), ['scene-buches']);
    await v.page.waitForFunction(() => window.__FLAME_CORE__.solver.simulationTime >= 5); await v.page.screenshot({ path: join(values.out, 'accueil-1280.png') });
    await v.page.reload(); await v.ready(); check('rechargement : identique', await v.fire(), LOGS);
    await v.pick('Recettes', 'Torche'); check('Torche : sans bûches ni foyer dans l’adresse', [await v.preset(), await v.fire(), await v.query()], ['torche', OLD, null]);
    await v.pick('Recettes', 'Feu de bois'); check('retour au Feu de bois : bûches', [await v.preset(), await v.fire()], ['bois', LOGS]);
    await v.pick('Scènes', 'Pièce'); check('Pièce : feu et décor d’avant', [await v.preset(), await v.fire()], ['bois', OLD]);
    await v.toggle(); check('bûches demandées dans la Pièce : sans clairière', await v.fire(), 'buches/studio');
    await v.toggle(); check('puis coupées', await v.fire(), OLD);
    await v.pick('Recettes', 'Feu de bois'); check('sortie de la Pièce : bûches', await v.fire(), LOGS);
  }),
  visitor.bind(null, 'bûches coupées', async (v) => {
    await v.open(); await v.toggle(); check('coupées : feu historique', [await v.fire(), await v.query()], [OLD, null]);
    await v.open(); check('adresse nue : choix gardé, image d’attente historique', [await v.fire(), await v.previews()], [OLD, ['bois']]);
    await v.toggle(); check('rallumées : adresse nommée', [await v.fire(), await v.query()], [LOGS, 'buches']);
    await v.open(); check('adresse nue : bûches de nouveau', await v.fire(), LOGS);
    await v.toggle(); await v.page.getByRole('button', { name: 'Réinitialiser', exact: true }).click(); await v.ready();
    check('réinitialiser : bûches et choix effacé', [await v.fire(), await v.page.evaluate(() => localStorage.getItem('flame-lab:buches:v1'))], [LOGS, null]);
  }),
  visitor.bind(null, 'liens', async (v) => {
    await v.open('?preset=bois'); check('?preset=bois : historique', [await v.fire(), await v.previews()], [OLD, ['bois']]);
    await v.open('?scene=piece'); check('?scene=piece : inchangée', [await v.fire(), await v.previews()], [OLD, ['scene-piece']]);
    await v.open('?preset=bois&foyer=buches'); check('?foyer=buches : bûches', await v.fire(), LOGS);
    const link = async () => {
      await v.page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { window.copied = text; } } }); });
      const share = v.page.getByRole('button', { name: 'Partager' });
      if (!await share.isVisible()) await v.page.locator('.export-menu summary').click();
      await share.click();
      return v.page.evaluate(() => window.copied);
    };
    await v.open(); const logs = await link(); await v.toggle(); const old = await link();
    // C206: a second studio beside a running one may never get its GPU device in headless Chrome.
    await v.page.close();
    await visitor('destinataire', async (r) => {
      await r.open(logs); check('lien partagé avec les bûches', [await r.fire(), await r.previews()], [LOGS, ['scene-buches']]);
      await r.open(old); check('lien partagé sans les bûches', [await r.fire(), await r.previews()], [OLD, ['bois']]);
    });
  }),
  visitor.bind(null, 'vue gardée', async (v) => {
    await v.open();
    const box = await v.page.locator('#flame-viewport').boundingBox();
    await v.page.mouse.move(box.x + 900, box.y + 200); await v.page.mouse.down(); await v.page.mouse.move(box.x + 700, box.y + 230, { steps: 8 }); await v.page.mouse.up();
    await v.page.waitForTimeout(1500);
    const pose = () => v.page.evaluate(() => window.__FLAME_CORE__.getCameraPose().position.map((x) => Math.round(x * 20) / 20));
    const before = await pose(); await v.open(); check('réouverture : bûches et même vue', [await v.fire(), await pose()], [LOGS, before]);
  }),
  visitor.bind(null, 'approximation', async (v) => {
    await v.open('?engine=approx'); check('approximation : feu historique', [await v.page.evaluate(() => window.__FLAME_CORE__.foyerMode ?? null), await v.previews()], [null, ['bois']]);
  }),
  visitor.bind(null, 'téléphone', async (v) => {
    await v.open(); check('téléphone : bûches dans la clairière', await v.fire(), LOGS);
    await v.page.waitForFunction(() => window.__FLAME_CORE__.solver.simulationTime >= 5); await v.page.screenshot({ path: join(values.out, 'accueil-390.png') });
  }, { width: 390, height: 844 }),
];
// One page at a time: several WebGPU studios in one headless browser stall each other's pipelines.
try { for (const visit of wanted) await visit(); } finally { await browser.close(); }
await writeFile(join(values.out, 'report.json'), JSON.stringify({ lot: 'C172', rows, errors }, null, 2) + '\n');
if (errors.length) console.log(errors.slice(0, 5));
assert.deepEqual(errors, []);
assert.ok(rows.every(({ ok }) => ok), 'écarts ci-dessus');
console.log(`[C172] accueil PASS · ${rows.length} contrôles`);
