#!/usr/bin/env node
/**
 * C214 : l'écran dégagé (Chrome sans fenêtre, GPU réel) : rail court, menu « Plus », une ligne en bas, vitesse repliée.
 * Usage : npm run c214:studio:browser -- --port <port Portly du studio> [--out <dossier>]
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string' }, out: { type: 'string', default: 'artifacts/refonte/C214' } } });
assert.ok(values.port, 'Indiquer le port du studio : --port <port>.');
await mkdir(values.out, { recursive: true });
const rows = [], errors = [];
const truth = (name, value, detail) => { rows.push({ name, ok: Boolean(value), detail }); console.log(value ? '  ok ' : 'FAUX ', name, detail === undefined ? '' : JSON.stringify(detail)); };
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });

async function visitor(name, width, height, run) {
  const touch = width < 641, page = await browser.newPage({ viewport: { width, height }, ...(touch ? { hasTouch: true, isMobile: true } : {}) }); page.setDefaultTimeout(60_000);
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text().slice(0, 300)}`); });
  const more = page.getByRole('button', { name: 'Autres outils', exact: true });
  const v = {
    page, more, press: (locator) => (touch ? locator.tap() : locator.click()),
    ready: () => page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready' && Boolean(window.__FLAME_CORE__)),
    open: async (search = '') => { await page.addInitScript(() => localStorage.setItem('flame-lab:premiers-pas:v1', 'vu')); await page.goto(`http://127.0.0.1:${values.port}/${search}`); await v.ready(); await page.waitForTimeout(400); },
    rail: () => page.locator('.tool-dock button').evaluateAll((all) => all.map((b) => (b.getAttribute('aria-pressed') === 'true' ? '*' : '') + b.querySelector('span').textContent)),
    menu: () => page.locator('.extra-tools button').evaluateAll((all) => all.map((b) => b.querySelector('span').textContent)),
    box: (selector) => page.locator(selector).first().evaluate((node) => { const r = node.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); }),
    pick: async (label) => { await v.press(more); await v.press(page.locator('.extra-tools button').filter({ hasText: label })); await page.waitForTimeout(150); },
    camera: () => page.evaluate(() => { const { position, target } = window.__FLAME_CORE__.getCameraPose(); return Math.hypot(...position.map((p, i) => p - target[i])); }),
    /** Buttons whose middle is covered by something else. */
    covered: (selector) => page.locator(selector).evaluateAll((all) => all.filter((b) => !b.closest('details:not([open]) .export-items')).filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && !b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }).map((b) => b.getAttribute('aria-label') ?? b.textContent)),
  };
  try { await run(v); } catch (error) { truth(`${name} : parcours complet`, false, String(error.stack).slice(0, 400)); } finally { await page.close(); }
}

const wide = () => visitor('grand écran', 1280, 800, async (v) => {
  await v.open(); const { page } = v;
  const rail = await v.rail(), menu = await v.menu();
  truth('au repos, quatre entrées dans le rail', rail.join() === 'Lance,Souffle,Arrosoir,Plus', rail);
  truth('le menu tient tout le reste, sans doublon', ['Étincelle', 'Explosion', 'Gaz', 'Palette', 'Sorts', 'Pyro', 'Atelier'].every((l) => menu.includes(l)) && !menu.some((l) => rail.includes(l)) && new Set(menu).size === menu.length, menu);
  const line = await v.box('.main-line'), bar = await v.box('.action-bar'), cta = await v.box('.hearth-actions .detonate-cta');
  truth('une seule ligne en bas, dans les 80 derniers pixels', line[1] > 720 && Math.abs(bar[3] - cta[3]) <= 1, { line, bar, cta });
  truth('la scène d’accueil est nommée', /Bûches/.test(await page.locator('.recipes-current').innerText()), await page.locator('.recipes-current').innerText());
  truth('le compteur d’images n’est plus affiché', await page.locator('.graphics-fps').count() === 0);
  const camera = await v.camera(); truth('le bois garde sa taille à l’écran (2,33 m avant)', Math.abs(camera - 2.326) < 0.05, +camera.toFixed(3));
  await page.screenshot({ path: join(values.out, 'repos.png') });
  await v.more.click(); truth('menu ouvert : tout est visible et libre', (await v.covered('.extra-tools button')).length === 0, await v.box('.extra-tools')); await page.screenshot({ path: join(values.out, 'menu.png') });
  await page.keyboard.press('Escape'); truth('Échap le ferme et rend la main au bouton', await page.locator('.extra-tools').isHidden() && await v.more.evaluate((b) => b === document.activeElement));
  await v.pick('Gaz'); truth('un effet choisi rejoint le rail', (await v.rail()).join() === 'Lance,Souffle,Arrosoir,*Gaz,Plus' && !(await v.menu()).includes('Gaz'), await v.rail());
  await page.locator('.tool-dock button', { hasText: 'Gaz' }).click(); truth('un second appui le range', (await v.rail()).join() === rail.join() && await page.evaluate(() => document.querySelector('canvas').getAttribute('aria-label').includes('Sans outil')), await v.rail());
  await page.locator('.tool-dock button', { hasText: 'Souffle' }).click(); const held = await v.rail(); await page.locator('.tool-dock button', { hasText: 'Souffle' }).click(); truth('de même pour le Souffle', held[1] === '*Souffle' && (await v.rail())[1] === 'Souffle');
  for (const [label, panel] of [['Pyro', '#pyro-panel'], ['Atelier', '#workshop-panel'], ['Sorts', '#grimoire-panel']]) {
    await v.pick(label); const shown = await page.locator(panel).isVisible(), pinned = (await v.rail()).includes(`*${label}`);
    await page.locator('.tool-dock button', { hasText: label }).click(); await page.waitForTimeout(150); truth(`${label} : s’ouvre du menu, se ferme du rail`, shown && pinned && !(await page.locator(panel).isVisible().catch(() => false)) && !(await v.rail()).some((l) => l.includes(label)));
  }
  await page.keyboard.press('5'); truth('le clavier choisit toujours l’Étincelle', (await v.rail()).includes('*Étincelle')); await page.keyboard.press('1');
  const speed = page.locator('.speed-key'); truth('vitesse repliée', await page.locator('#speed-strip').isHidden()); await speed.click();
  await page.locator('#speed-strip input').fill('3'); truth('elle s’ouvre et règle la vitesse', await speed.innerText() === '×0,5' && await page.evaluate(() => window.__FLAME_CORE__.timeScale) === 0.5, await speed.innerText());
  await page.getByRole('button', { name: /Figer et tourner/ }).click(); truth('« Figer et tourner » y est', await page.evaluate(() => window.__FLAME_CORE__.timeScale) === 0.02); await page.getByRole('button', { name: /Figer et tourner/ }).click(); await page.locator('#speed-strip input').fill('4'); await page.keyboard.press('Escape');
  const play = page.locator('.play-action'); await play.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(150); const step = await page.getByRole('button', { name: 'Avancer d’un pas' }).count();
  truth('pause : même touche, focus gardé, pas à pas proposé', await play.getAttribute('aria-label') === 'Reprendre l’animation' && step === 1 && await play.evaluate((b) => b === document.activeElement));
  await page.keyboard.press('Enter'); await page.waitForTimeout(150); truth('reprise : le pas à pas s’efface', await page.getByRole('button', { name: 'Avancer d’un pas' }).count() === 0 && await play.getAttribute('aria-label') === 'Mettre en pause');
  truth('rien à annuler : pas de bouton', await page.locator('.history-button').count() === 0);
  await page.getByRole('button', { name: 'Inspecteur', exact: true }).click(); await page.waitForTimeout(200); if (!await page.locator('.simple-setting input:visible').count()) await page.locator('.inspector-tabs button').first().click(); await page.locator('.simple-setting input:visible').first().focus(); for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Tab'); truth('après un réglage, Annuler apparaît', await page.locator('.history-button').first().waitFor({ timeout: 5000 }).then(() => true, () => false));
});
const phone = (width, height) => () => visitor(`téléphone ${width}`, width, height, async (v) => {
  await v.open(); const { page } = v, name = `${width} px`;
  const sizes = await page.locator('.tool-dock button, .action-bar button:visible, .hearth-actions button, .studio-header button:visible').evaluateAll((all) => all.map((b) => { const r = b.getBoundingClientRect(); return [b.getAttribute('aria-label') ?? b.textContent, Math.round(r.width), Math.round(r.height), Math.round(r.left), Math.round(r.right)]; }).filter(([, w]) => w > 0));
  truth(`${name} : cibles d’au moins 44 px, dans l’écran`, sizes.every(([, w, h, l, r]) => w >= 44 && h >= 44 && l >= 0 && r <= width), sizes.filter(([, w, h, l, r]) => !(w >= 44 && h >= 44 && l >= 0 && r <= width)));
  const hidden = await v.covered('.tool-dock button, .action-bar button, .hearth-actions button, .studio-header button, .recipes-trigger, .cinema-toggle'); truth(`${name} : aucun bouton n’en couvre un autre`, hidden.length === 0, hidden);
  await v.press(v.more); const box = await v.box('.extra-tools'), under = await v.covered('.extra-tools button'); truth(`${name} : le menu tient dans l’écran, devant le reste`, box[0] >= 0 && box[2] <= width && box[1] >= 0 && under.length === 0, { box, under });
  await page.screenshot({ path: join(values.out, `menu-${width}.png`) }); await v.press(page.locator('.extra-tools button').filter({ hasText: 'Gaz' })); await page.waitForTimeout(200);
  const dock = await v.box('.tool-dock'); truth(`${name} : l’effet choisi rejoint la barre, qui tient`, (await v.rail()).includes('*Gaz') && dock[0] >= 0 && dock[2] <= width, dock); await v.press(page.locator('.tool-dock button', { hasText: 'Gaz' }));
  await v.press(page.locator('.speed-key')); const strip = await v.box('#speed-strip'); truth(`${name} : la vitesse s’ouvre dans l’écran`, strip[0] >= 0 && strip[2] <= width, strip); await page.keyboard.press('Escape');
  await page.screenshot({ path: join(values.out, `telephone-${width}.png`) });
});
/** Water from the flames, then the paddle: giving up its arrival and its departure while the scene is prepared. */
const gestures = () => visitor('gestes', 1280, 800, async (v) => {
  await v.open(); const { page } = v;
  await page.evaluate(() => { const core = window.__FLAME_CORE__, set = core.setToolInput.bind(core); window.sent = []; core.setToolInput = (input) => { if (input?.active) window.sent.push(input.point); set(input); }; });
  const pour = async (x, y) => { await page.evaluate(() => { window.sent.length = 0; }); await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(300); await page.mouse.up(); await page.waitForTimeout(100); return page.evaluate(() => window.sent.at(-1) ?? null); };
  await page.keyboard.press('4'); const flames = await pour(640, 320), beside = await pour(150, 320);
  truth('arroser depuis les flammes mouille le bois dessous', flames !== null && flames[1] > 0 && flames[1] < 0.5, flames); truth('à côté du feu, rien ne part', beside === null, beside); await page.keyboard.press('1');
  await v.open('?preset=bois&tier=S'); const paddle = () => page.evaluate(() => Boolean(window.__FLAME_CORE__.paddle));
  const giveUp = async (label) => {
    await page.evaluate(() => { const core = window.__FLAME_CORE__, warmup = core.warmup.bind(core); core.warmup = async () => { const gate = new Promise((done) => { window.release = done; }); core.warmup = warmup; await warmup(); await gate; }; });
    if (await page.locator('.tool-dock [data-paddle-toggle]').count()) await page.locator('.tool-dock [data-paddle-toggle]').click(); else await v.pick('Palette');
    await page.getByRole('button', { name: label }).click(); await page.waitForFunction(() => window.release); await page.evaluate(() => { window.release(); delete window.release; }); await page.waitForTimeout(200); await v.ready();
  };
  await giveUp('Annuler l’ajout de la palette'); truth('ajout de la palette annulé en route', !await paddle() && (await v.rail()).join() === 'Lance,Souffle,Arrosoir,Plus', await v.rail());
  await v.pick('Palette'); await page.waitForFunction(() => window.__FLAME_CORE__.paddle); await v.ready(); truth('palette ajoutée : elle est dans le rail', (await v.rail()).includes('*Palette'), await v.rail());
  await giveUp('Annuler le retrait de la palette'); truth('retrait annulé en route : elle reste', await paddle() && (await v.rail()).includes('*Palette'), await v.rail());
});
await Promise.all([wide().then(gestures), phone(390, 844)().then(phone(320, 568))]);
truth('aucune erreur de page', errors.length === 0, errors);
await browser.close(); await writeFile(join(values.out, 'studio.json'), JSON.stringify({ date: new Date().toISOString(), rows }, null, 2));
const bad = rows.filter((row) => !row.ok).length; console.log(`[c214:studio] ${rows.length - bad}/${rows.length}`); if (bad) process.exit(1);
