import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './refonte/flame-server-guard.mjs';

// Dedicated Portly server only; this test never starts a server or reads GPU fields.
const base = process.env.APP_URL ?? 'http://localhost:5230/';
const auditOnly = process.argv.includes('--audit-only');
const out = resolve(process.env.APP_ARTIFACT_DIR ?? 'artifacts/refonte/C30');
await mkdir(out, { recursive: true });
const release = await acquireCampaignLock(`C30 accessibilité${auditOnly ? ' audit initial' : ''}`);
const report = { at: new Date().toISOString(), browser: '', headed: true, checks: [], audits: [], focus: [], errors: [], performanceMeasured: false };
let browser;
let page;
const check = (label) => { report.checks.push(label); console.log(`[app:a11y] ${label}`); };
const ready = () => page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready', null, { timeout: 120000 });
const button = (name) => page.getByRole('button', { name, exact: true });
// Share lives in the export menu of the action bar (a <details> summary).
const exportMenu = () => page.locator('details.export-menu summary');
async function openExport() { if (!await page.locator('details.export-menu').evaluate((el) => el.open)) await activate(exportMenu()); }
async function tabTo(locator, reverse = false) {
  for (let i = 0; i < 100; i++) {
    if (await locator.evaluateAll((nodes) => nodes.includes(document.activeElement))) return;
    await page.keyboard.press(reverse ? 'Shift+Tab' : 'Tab');
    const focus = await page.evaluate(() => {
      const el = document.activeElement, s = getComputedStyle(el), r = el.getBoundingClientRect();
      return { tag: el.tagName, name: el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 70),
        visible: el.checkVisibility() && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight,
        outline: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 };
    });
    report.focus.push(focus);
    if (focus.tag !== 'BODY') { assert.ok(focus.visible, `Focus masqué : ${JSON.stringify(focus)}`); assert.ok(focus.outline, `Focus sans contour : ${JSON.stringify(focus)}`); }
  }
  assert.fail(`Cible inaccessible par Tab : ${locator}`);
}
async function activate(locator) { await tabTo(locator); await page.keyboard.press('Enter'); }
// Expert is imported on first open: wait for the real drawer, not its loading fallback.
async function openExpert() {
  if (!await button('Expert').isVisible()) await activate(button('Inspecteur'));
  await activate(button('Expert'));
  await page.locator('#expert-drawer input[type="range"]').first().waitFor();
}
async function audit(label, minimum = 24, enforce = !auditOnly) {
  await page.waitForFunction(() => [...document.querySelectorAll('dialog:modal')].every((el) => getComputedStyle(el).opacity === '1'));
  const result = await page.evaluate(({ label, minimum }) => {
    const failures = [], text = [], controls = [];
    const color = (value) => {
      if (value.startsWith('#')) value = `rgb(${[1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)).join(',')})`;
      const parts = value.match(/[\d.]+/g)?.map(Number);
      if (!parts || parts.length < 3) throw new Error(`Couleur non prise en charge : ${value}`);
      return [...parts.slice(0, 3), parts[3] ?? 1];
    };
    const over = (fg, bg) => fg.slice(0, 3).map((v, i) => v * fg[3] + bg[i] * (1 - fg[3]));
    const lum = (rgb) => rgb.slice(0, 3).map((v) => v / 255).map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
    const contrast = (a, b) => (Math.max(lum(a), lum(b)) + .05) / (Math.min(lum(a), lum(b)) + .05);
    // Canvas pixels vary. Compose the actual CSS layers against both extremes,
    // rather than pretending the root's dark CSS is the rendered canvas colour.
    // A glass surface darkens what lies behind it (backdrop-filter: brightness) before
    // its own tint; the canvas extremes are composed through that filter too.
    const dimming = (style) => {
      const filter = style.backdropFilter || style.webkitBackdropFilter || '';
      const match = filter.match(/brightness\(([\d.]+)(%?)\)/);
      return match ? Number(match[1]) / (match[2] ? 100 : 1) : 1;
    };
    const backgrounds = (el) => [0, 255].map((v) => {
      const layers = [];
      for (let node = el; node && !node.matches('.studio'); node = node.parentElement) {
        const style = getComputedStyle(node);
        layers.unshift({ fill: color(style.backgroundColor), dim: dimming(style) });
        if (node.matches('dialog')) break;
      }
      return layers.reduce((bg, { fill, dim }) => over(fill, bg.map((c) => c * dim)), [v, v, v]);
    });
    // Visually hidden text (clipped to a 1 px box) is read aloud but never drawn.
    const clipped = (el) => {
      for (let node = el; node && node !== document.body; node = node.parentElement) {
        const r = node.getBoundingClientRect();
        if (r.width <= 1 && r.height <= 1 && getComputedStyle(node).overflow === 'hidden') return true;
      }
      return false;
    };
    const visible = (el) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !el.closest('[aria-hidden="true"], .sr-only') && !clipped(el);
    const modal = document.querySelector('dialog:modal');
    const root = modal ?? document.querySelector('.studio');
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode, el = node.parentElement, value = node.textContent.trim();
      if (!value || !visible(el) || el.closest(':disabled, [aria-disabled="true"], option, script, style')) continue;
      const s = getComputedStyle(el), fg = color(s.color);
      const ratios = backgrounds(el).map((bg) => contrast(over(fg, bg), bg));
      const threshold = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
      const row = { value, color: s.color, backgrounds: backgrounds(el), ratio: Math.min(...ratios), threshold };
      text.push(row);
      if (!Number.isFinite(row.ratio) || row.ratio < threshold) failures.push(`Contraste texte ${value} : ${row.ratio}`);
    }
    const candidates = root.querySelectorAll('button, a[href], input, select, textarea, canvas[tabindex], [tabindex]');
    for (const el of candidates) {
      if (!visible(el) || el.matches(':disabled, [aria-disabled="true"]') || el.closest('dialog:not([open])')) continue;
      const r = el.getBoundingClientRect(), s = getComputedStyle(el);
      const row = { tag: el.tagName, name: el.getAttribute('aria-label') ?? el.textContent?.trim(), width: r.width, height: r.height };
      controls.push(row);
      if (r.width < minimum || r.height < minimum) failures.push(`Cible < ${minimum}px : ${JSON.stringify(row)}`);
      if (el.tabIndex > 0) failures.push('tabindex positif');
      if (el.getAttribute('aria-pressed') && !['true', 'false', 'mixed'].includes(el.getAttribute('aria-pressed'))) failures.push('aria-pressed invalide');
      for (const attr of ['aria-labelledby', 'aria-describedby', 'aria-controls']) {
        for (const id of (el.getAttribute(attr) ?? '').split(/\s+/).filter(Boolean)) if (!document.getElementById(id)) failures.push(`${attr} cible absente : ${id}`);
      }
      if (el.hasAttribute('aria-expanded')) {
        const target = document.getElementById(el.getAttribute('aria-controls'));
        if (target && (el.getAttribute('aria-expanded') === 'true') !== target.checkVisibility()) failures.push('aria-expanded incohérent');
      }
      if (el.matches('select, input[type="text"]')) {
        const ratios = backgrounds(el).map((bg) => contrast(over(color(s.borderTopColor), bg), bg));
        if (Math.min(...ratios) < 3) failures.push(`Bordure du contrôle < 3:1 : ${row.name}`);
      }
      if (el.matches('input[type="range"]')) {
        // Chromium does not expose these vendor pseudo styles reliably.
        // Resolve the CSS tokens used by both track/thumb rules on the control.
        const track = color(s.getPropertyValue('--range-track').trim());
        const thumb = color(s.getPropertyValue('--range-thumb').trim());
        row.range = { track, thumb, trackContrast: Math.min(...backgrounds(el).map((bg) => contrast(track, bg))), thumbContrast: contrast(thumb, [11, 11, 14]) };
        if (![row.range.trackContrast, row.range.thumbContrast].every((v) => Number.isFinite(v) && v >= 3)) failures.push(`Curseur < 3:1 : ${row.name}`);

      }
    }
    return { label, minimum, failures, text, controls };
  }, { label, minimum });
  // Playwright obtains names from Chromium's accessibility implementation.
  const root = await page.locator('dialog:modal').count() ? page.locator('dialog:modal') : page.locator('.studio');
  for (const el of await root.locator('button, a[href], input, select, canvas[tabindex]').all()) {
    if (!await el.isVisible()) continue;
    const snapshot = await el.ariaSnapshot();
    if (!/^- ['"]?(button|link|slider|textbox|searchbox|combobox|application|img|tab|checkbox|switch|radio|spinbutton) "[^"\n]+"/m.test(snapshot)) result.failures.push(`Nom/rôle accessible absent : ${snapshot}`);
  }
  report.audits.push(result);
  if (enforce) { assert.ok(result.text.length > 0 && result.controls.length > 0, `Audit vide : ${label}`); assert.deepEqual(result.failures, [], label); }
}
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  report.browser = browser.version();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (error) => report.errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') report.errors.push(message.text()); });
  await page.goto(`${base}?preset=bois&tier=M`);
  await page.bringToFront();
  await ready();
  await page.screenshot({ path: resolve(out, auditOnly ? 'avant-defaut.png' : 'defaut.png') });
  await audit('Studio par défaut');
  if (auditOnly) {
    // Record a reproducible red case on the existing global listener.
    report.editableShortcut = await page.evaluate(() => {
      const editor = document.createElement('div'); editor.contentEditable = 'true'; editor.tabIndex = 0;
      const child = document.createElement('span'); child.contentEditable = 'false'; child.textContent = 'Texte';
      editor.append(child); document.body.append(editor); editor.focus();
      const event = new KeyboardEvent('keydown', { key: '4', bubbles: true, cancelable: true }); child.dispatchEvent(event);
      editor.remove(); return { prevented: event.defaultPrevented };
    });
    await openExpert();
    await audit('Expert initial');
    await page.keyboard.press('Escape');
    assert.equal(report.editableShortcut.prevented, false, 'Un descendant non éditable ne doit pas déclencher le raccourci du studio');
    exitAudit();
  } else {
    await page.evaluate(() => {
      window.a11yInputs = [];
      const core = window.__FLAME_CORE__, set = core.setToolInput.bind(core);
      core.setToolInput = (value) => { window.a11yInputs.push(structuredClone(value)); return set(value); };
      window.a11yAnnouncements = [];
      new MutationObserver(() => {
        window.a11yAnnouncements.push([...document.querySelectorAll('[role="status"], [role="alert"]')].map((el) => el.textContent).join(' '));
      }).observe(document.querySelector('.studio'), { subtree: true, childList: true, characterData: true });
    });
    const recipeTrigger = page.locator('button[aria-controls="recipes-catalogue"]');
    await activate(recipeTrigger);
    await activate(button('Torche')); await ready();
    await activate(recipeTrigger);
    const pressedRecipes = page.getByRole('navigation', { name: 'Choisir une recette' }).getByRole('button', { pressed: true });
    assert.equal(await pressedRecipes.count(), 1);
    assert.equal(await pressedRecipes.and(button('Torche')).count(), 1);
    await page.keyboard.press('Escape');
    check('Recette Torche chargée au clavier');
    for (const [i, tool] of ['none', 'lance', 'souffle', 'eau', 'etincelle', 'explosion', 'gaz'].entries()) {
      await page.keyboard.press(String(i + 1));
      await tabTo(page.locator('canvas'));
      assert.match(await page.locator('canvas').getAttribute('aria-label'), new RegExp(['Sans outil', 'Lance-flammes', 'Souffle', 'Arrosoir', 'Étincelle', 'Explosion', 'Gaz'][i]));
      const before = await page.evaluate(() => window.__FLAME_CORE__.getCameraPose());
      await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowUp');
      if (tool === 'none') {
        assert.notDeepEqual(await page.evaluate(() => window.__FLAME_CORE__.getCameraPose()), before);
        const cameraBeforeZoom = await page.evaluate(() => window.__FLAME_CORE__.getCameraPose());
        await page.keyboard.press('+');
        assert.notDeepEqual(await page.evaluate(() => window.__FLAME_CORE__.getCameraPose()), cameraBeforeZoom);
      }
      else {
        await page.keyboard.down('Space');
        assert.equal(await page.evaluate(() => window.a11yInputs.at(-1)?.active), true);
        assert.equal(await page.evaluate(() => window.a11yInputs.at(-1)?.tool), tool);
        assert.ok(await page.evaluate(() => window.a11yInputs.at(-1).point.every(Number.isFinite)));
        await page.keyboard.up('Space');
        await page.waitForFunction(() => window.a11yInputs.at(-1)?.active === false);
      }
    }
    await page.screenshot({ path: resolve(out, 'visee-clavier.png') });
    check('1–7, orbite, flèches et Espace : sept outils, activation et relâchement');
    // C214: the tool in use sits in the rail, and only there.
    assert.equal(await page.locator('.tool-dock').getByRole('button', { name: 'Gaz 7', exact: true }).getAttribute('aria-pressed'), 'true');
    await activate(button('Autres outils'));
    await audit('Outils supplémentaires');
    await tabTo(button('Étincelle 5'), true); await page.keyboard.press('Enter');
    assert.equal(await button('Autres outils').getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('.tool-dock').getByRole('button', { name: 'Étincelle 5', exact: true }).getAttribute('aria-pressed'), 'true');
    await activate(button('Inspecteur'));
    await audit('Réglages simples');
    // C169: a chosen tool prepares the Outil tab; Home on the tab list returns to Flamme.
    await tabTo(page.getByRole('tab', { selected: true })); await page.keyboard.press('Home');
    assert.equal(await page.getByRole('tab', { name: 'Flamme', exact: true }).getAttribute('aria-selected'), 'true');
    const simple = page.getByRole('slider', { name: 'Taille', exact: true });
    await tabTo(simple);
    await page.keyboard.press('ArrowRight');
    assert.equal(await simple.getAttribute('aria-valuetext'), '+1\u00a0%');
    await page.keyboard.press('Escape');
    assert.ok(await button('Inspecteur').evaluate((el) => el === document.activeElement));
    check('Réglages simples : curseur au clavier, valeur annoncée, Échap et retour du focus');
    await openExpert();
    await audit('Expert');
    assert.ok(await page.locator('#expert-drawer').evaluate((el) => el.contains(document.activeElement)));
    // Tab through every control and wrap; the native modal must own all focus.
    for (let i = 0; i < 22; i++) {
      await page.keyboard.press('Tab');
      assert.ok(await page.locator('#expert-drawer').evaluate((el) => el.contains(document.activeElement)));
    }
    for (const group of ['Flux', 'Rendu', 'Combustion']) {
      await activate(button(group)); await audit(`Expert ${group}`);
      const slider = page.locator('#expert-drawer input[type="range"]').first();
      await tabTo(slider); await page.keyboard.press('ArrowRight');
    }
    await page.screenshot({ path: resolve(out, 'expert-clavier.png') });
    await page.keyboard.press('Escape');
    assert.ok(await button('Expert').evaluate((el) => el === document.activeElement));
    await activate(button('Expert')); await activate(button('Fermer les réglages Expert'));
    assert.ok(await button('Expert').evaluate((el) => el === document.activeElement));
    check('Expert : groupes, réglages, confinement, Échap et retour du focus (deux fermetures)');
    await page.keyboard.press('Escape');
    await activate(button('Aide clavier'));
    await audit('Aide');
    await activate(button('Raccourcis à une touche'));
    await page.keyboard.press('Escape');
    const beforeDisabled = await page.locator('canvas').getAttribute('aria-label');
    await page.keyboard.press('4'); await page.keyboard.press('?'); await page.keyboard.press('p');
    assert.equal(await page.locator('canvas').getAttribute('aria-label'), beforeDisabled);
    assert.equal(await page.locator('#keyboard-help').count(), 0);
    assert.equal(await page.evaluate(() => window.__FLAME_CORE__.isPaused), false);
    await activate(button('Aide clavier')); await activate(button('Raccourcis à une touche'));
    await page.keyboard.press('Escape');
    assert.ok(await button('Aide clavier').evaluate((el) => el === document.activeElement));
    await page.keyboard.press('?');
    assert.equal(await page.locator('#keyboard-help').evaluate((el) => el.open), true);
    await page.keyboard.press('Escape');
    check('Aide accessible par bouton et ?, désactivation des raccourcis à une touche');
    await activate(button('Mettre en pause'));
    assert.equal(await page.evaluate(() => window.__FLAME_CORE__.isPaused), true);
    await page.keyboard.press('p');
    assert.equal(await page.evaluate(() => window.__FLAME_CORE__.isPaused), false);
    check('Pause par bouton et P, annonces de pause et reprise');
    const announcements = await page.evaluate(() => window.a11yAnnouncements);
    assert.ok(announcements.some((message) => message.includes('Torche, scène prête.')));
    assert.ok(announcements.some((message) => message.includes('sélectionné.')));
    assert.ok(announcements.some((message) => message.includes('Visée :')));
    assert.ok(announcements.some((message) => message.includes('Simulation en pause.')));
    assert.ok(announcements.some((message) => message.includes('Simulation en cours.')));
    report.announcements = announcements.filter((value, index) => value !== announcements[index - 1]);
    const protectedBefore = await page.locator('canvas').getAttribute('aria-label');
    // Protected contexts exercise the real global listener, including retargeted events.
    const protectedCases = await page.evaluate(() => {
      const rows = [];
      const send = (node, options = {}) => {
        const event = new KeyboardEvent('keydown', { key: '4', bubbles: true, cancelable: true, composed: true, ...options });
        node.dispatchEvent(event); return event.defaultPrevented;
      };
      for (const tag of ['input', 'textarea', 'select']) {
        const el = document.createElement(tag); document.body.append(el); el.focus();
        rows.push({ context: tag, prevented: send(el) }); el.remove();
      }
      const editor = document.createElement('div'); editor.contentEditable = 'true'; editor.tabIndex = 0;
      const child = document.createElement('span'); child.contentEditable = 'false'; editor.append(child); document.body.append(editor); editor.focus();
      rows.push({ context: 'descendant contenteditable=false', prevented: send(child) });
      rows.push({ context: 'activeElement editable, cible window', prevented: send(window) }); editor.remove();
      const host = document.createElement('div'); document.body.append(host);
      const input = document.createElement('input'); host.attachShadow({ mode: 'open' }).append(input); input.focus();
      rows.push({ context: 'shadow input composedPath', prevented: send(input) }); host.remove();
      for (const key of ['4', '?', 'p']) {
        for (const options of [{ isComposing: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }]) rows.push({ context: `${key} ${JSON.stringify(options)}`, prevented: send(window, { key, ...options }) });
      }
      const prevented = new KeyboardEvent('keydown', { key: '4', bubbles: true, cancelable: true }); prevented.preventDefault(); window.dispatchEvent(prevented);
      return rows;
    });
    assert.ok(protectedCases.every((row) => !row.prevented), JSON.stringify(protectedCases));
    report.protectedCases = protectedCases;
    assert.equal(await page.locator('canvas').getAttribute('aria-label'), protectedBefore);
    check('Saisie native, ancêtre éditable, activeElement, Shadow DOM, IME et modificateurs protégés');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openExport(); await activate(button('Partager'));
    await page.waitForFunction(() => document.querySelector('.action-notice')?.textContent.includes('Lien de scène copié'));
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /#flame-core-v1=/);
    await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('refus de test'); }; });
    await openExport(); await activate(button('Partager'));
    await page.waitForFunction(() => document.activeElement?.id === 'scene-share-url');
    await audit('Partage de secours');
    await page.keyboard.press('Escape');
    assert.ok(await button('Partager').evaluate((el) => el === document.activeElement));
    check('Partager : copie, champ de secours sélectionné, Échap et retour du focus');
    await activate(recipeTrigger);
    await activate(button('Scènes')); await audit('Catalogue scènes');
    await tabTo(page.locator('.scene-link').first()); await page.keyboard.press('Enter'); await ready();
    assert.equal(await page.locator('.scene-link[aria-current="page"]').count(), 1);
    await audit('Scène décorée');
    await page.screenshot({ path: resolve(out, 'scene-clavier.png') });
    check('Catalogue scènes et navigation par lien au clavier');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openExpert(); // After the link navigation the drawer chunk is imported again.
    assert.equal(await page.locator('#expert-drawer').evaluate((el) => getComputedStyle(el).animationName), 'none');
    await page.keyboard.press('Escape');
    check('prefers-reduced-motion : animation du tiroir désactivée');
    // A second context emulates a coarse pointer on this Mac (not real mobile hardware).
    const coarse = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    const mobile = await coarse.newPage();
    await mobile.goto(`${base}?preset=bougie&tier=S`); await mobile.bringToFront();
    await mobile.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready');
    const desktop = page; page = mobile;
    await audit('Pointeur grossier 390 px', 44);
    await page.screenshot({ path: resolve(out, 'grossier-defaut.png') });
    await activate(button('Inspecteur')); await audit('Réglages simples pointeur grossier', 44);
    await openExpert(); await audit('Expert pointeur grossier', 44);
    await page.screenshot({ path: resolve(out, 'grossier-expert.png') });
    check('Cibles 44 px sur pointeur grossier émulé, studio et Expert');
    await coarse.close(); page = desktop;
    const unsupported = await browser.newContext();
    await unsupported.addInitScript(() => { delete Navigator.prototype.gpu; });
    const errorPage = await unsupported.newPage(); await errorPage.goto(base);
    await errorPage.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'error');
    assert.match(await errorPage.locator('[role="alert"]').innerText(), /WebGPU indisponible/);
    // A core that never started must not be announced as running.
    assert.doesNotMatch(await errorPage.locator('.action-notice').innerText(), /Simulation en (cours|pause)/);
    await unsupported.close();
    check('Erreur de démarrage exposée comme alerte, sans état de simulation annoncé');
    // Expert chunk refused: the fallback is still a focused modal, closed by Escape.
    const refused = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    // Only the drawer itself (dev module or built chunk), not DeferredExpertDrawer.
    await refused.route(/\/ExpertDrawer(-[\w-]+)?\.(tsx|js)(\?|$)/, (route) => route.abort());
    const fallbackPage = await refused.newPage(); await fallbackPage.goto(`${base}?preset=torche&tier=S`);
    await fallbackPage.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready', null, { timeout: 120000 });
    const studioPage = page; page = fallbackPage;
    await activate(button('Inspecteur'));
    await activate(button('Expert'));
    await page.getByText('Réglages indisponibles.', { exact: true }).waitFor();
    assert.equal(await page.locator('#expert-drawer').evaluate((el) => el.matches('dialog:modal')), true);
    assert.ok(await page.locator('#expert-drawer').evaluate((el) => el.contains(document.activeElement)));
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#expert-drawer').evaluate((el) => el.open), false);
    assert.equal(await button('Expert').evaluate((el) => el === document.activeElement), true);
    await refused.close(); page = studioPage;
    check('Import Expert refusé : modale de repli focalisée, Échap et focus restitué');
  }
} catch (error) {
  report.errors.push(error.stack ?? String(error)); process.exitCode = 1;
} finally {
  if (process.exitCode && page && !page.isClosed()) await page.screenshot({ path: resolve(out, auditOnly ? 'avant-echec.png' : 'echec.png') }).catch(() => {});
  await browser?.close(); release();
  await writeFile(resolve(out, auditOnly ? 'audit-avant.json' : 'a11y-report.json'), JSON.stringify(report, null, 2) + '\n');
}
function exitAudit() { check('Audit initial terminé'); }
console.log(JSON.stringify({ browser: report.browser, checks: report.checks, audits: report.audits.map(({ label, failures }) => ({ label, failures })), errors: report.errors }, null, 2));
