#!/usr/bin/env node
/**
 * C213 : allumer le foyer à la main, dans le studio (Chrome sans fenêtre, GPU réel).
 * Usage : npm run c213:allumer:browser -- --port <port Portly du studio> [--out <dossier>]
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string' }, out: { type: 'string', default: 'artifacts/refonte/C213' } } });
assert.ok(values.port, 'Indiquer le port du studio : --port <port>.');
await mkdir(values.out, { recursive: true });
const rows = [], errors = [], base = `http://127.0.0.1:${values.port}/`;
const truth = (name, value, detail) => { rows.push({ name, ok: Boolean(value), detail }); console.log(value ? '  ok ' : 'FAUX ', name, detail === undefined ? '' : JSON.stringify(detail)); };

async function visitor(name, viewport, run) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport, ...(viewport.width < 600 ? { hasTouch: true, isMobile: true } : {}) }); page.setDefaultTimeout(60_000);
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text().slice(0, 300)}`); });
  const v = {
    page,
    open: async (search) => { await page.goto(base + search); await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready' && Boolean(window.__FLAME_CORE__)); await page.waitForTimeout(300); },
    state: () => page.evaluate(() => { const c = window.__FLAME_CORE__; return { ...c.hearthLighting, lit: c.logFeed.lit, matches: c.metrics.fx.matches, logs: c.logFeed.count, time: c.solver.simulationTime }; }),
    /** Waits on the wall clock; durations are judged in simulated seconds, a loaded machine runs slower than real time. */
    phase: (phase, timeout = 60_000) => page.waitForFunction((want) => window.__FLAME_CORE__.hearthLighting.phase === want, phase, { timeout }).then(() => true, () => false),
    button: () => page.locator('.hearth-actions .detonate-cta').innerText().then((t) => t.split('\n')[0].trim()),
    says: (text) => page.waitForFunction((want) => document.querySelector('.hearth-actions .detonate-cta')?.textContent.startsWith(want), text, { timeout: 15_000 }).then(() => true, () => false),
    /** Simulated seconds, fixed steps, on a paused page; `tool` held on the kindling. */
    play: (seconds, tool = null) => page.evaluate(async ({ seconds, tool }) => {
      const c = window.__FLAME_CORE__; c.setPaused(true);
      for (let i = 0; i < Math.round(seconds * 60); i += 1) { c.setToolInput({ tool: tool ?? 'none', active: Boolean(tool), point: [0.12, 0.08, 0.16], cameraForward: [0, -0.4, -0.9] }); c.stepSimulation(); if (i % 30 === 29) await c.renderer.backend.device.queue.onSubmittedWorkDone(); }
      c.setToolInput({ tool: 'none', active: false, point: [0, 0, 0], cameraForward: [0, 0, -1] });
      for (let i = 0; i < 4; i += 1) { c.exposeCinema(0.5); c.renderFrame(); } return { ...c.hearthLighting, matches: c.metrics.fx.matches };
    }, { seconds, tool }),
    /** Light of the picture: mean, bright flame points, blue share; `wood`: red of the logs only. */
    look: async (file) => {
      const png = await page.screenshot({ path: join(values.out, file) });
      return page.evaluate(async (data) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()), x = new OffscreenCanvas(240, 150).getContext('2d'); x.drawImage(image, 0, 0, 240, 150);
        const d = x.getImageData(60, 15, 120, 92).data; let sum = 0, flame = 0, blue = 0; for (let i = 0; i < d.length; i += 4) { sum += (d[i] + d[i + 1] + d[i + 2]) / 3; if (d[i] > 200 && d[i + 1] > 90) flame += 1; if (d[i + 2] > d[i]) blue += 1; }
        const w = x.getImageData(75, 88, 90, 26).data; let wood = 0; for (let i = 0; i < w.length; i += 4) wood += w[i];
        return { wood: +(wood / (w.length / 4)).toFixed(1), mean: +(sum / (d.length / 4)).toFixed(1), flame, blue: +(blue / (d.length / 4)).toFixed(2) };
      }, png.toString('base64'));
    },
  };
  try { await run(v); } catch (error) { truth(`${name} : parcours complet`, false, String(error.stack).slice(0, 400)); } finally { await browser.close(); }
}

const byHand = () => visitor('à la main', { width: 1280, height: 800 }, async (v) => {
  await v.open(''); const open = await v.state(); truth('l’accueil s’ouvre toujours sur un feu allumé', open.phase === 'feu' && open.matches === 0 && await v.button() === 'Ajouter une bûche', open);
  await v.page.getByRole('button', { name: 'Préparer un feu à allumer' }).click(); truth('le bouton à l’allumette prépare un foyer froid', await v.phase('froid') && await v.says('Allumer le feu'));
  truth('la question suivante n’est pas « ajouter une bûche »', await v.page.evaluate(() => window.__FLAME_CORE__.addLog()) === false && await v.page.getByRole('button', { name: 'Préparer un feu à allumer' }).count() === 0);
  await v.page.waitForTimeout(1200); const cold = await v.look('froid.png'); truth('froid : on voit le bois sous la lune, sans flamme', cold.flame === 0 && cold.mean > 12 && cold.blue > 0.5, cold);
  await v.page.keyboard.press('b'); truth('B craque l’allumette', await v.phase('allumette', 10_000) && await v.says('Le feu prend'));
  await v.page.waitForTimeout(450); const match = await v.look('allumette.png'); truth('elle éclaire le bois', match.wood > cold.wood * 1.3 && match.blue < cold.blue, match);
  truth('le petit bois prend, puis les bûches', await v.phase('prend') && await v.phase('feu') && await v.says('Ajouter une bûche'), await v.state());
  await v.page.waitForTimeout(4000); const lit = await v.look('allume.png'); truth('le feu est là', lit.flame > 250, lit);
  await v.page.locator('.hearth-actions .detonate-cta').click(); await v.page.waitForFunction(() => window.__FLAME_CORE__.logFeed.count === 1, undefined, { timeout: 15_000 }).catch(() => undefined); truth('on peut alors ajouter une bûche', (await v.state()).logs === 1);
  await v.page.evaluate(() => window.__FLAME_CORE__.resetSimulation()); await v.page.waitForTimeout(400); const again = await v.state(); truth('relancer rend le feu d’accueil', again.phase === 'feu' && again.logs === 0 && again.time < 2, again);
});
const gestures = () => visitor('gestes', { width: 1280, height: 800 }, async (v) => {
  await v.open('?foyer=buches-froid&tier=M'); truth('un lien ouvre le foyer froid', (await v.state()).phase === 'froid');
  await v.play(1, 'eau'); await v.page.evaluate(() => window.__FLAME_CORE__.lightHearth()); const wet = await v.play(3); truth('bois mouillé : l’allumette s’éteint', wet.phase === 'froid' && wet.matches === 1 && wet.damp, wet);
  truth('le bouton le dit', await v.says('Bois mouillé')); await v.play(24); await v.page.evaluate(() => window.__FLAME_CORE__.lightHearth()); const dry = await v.play(3); truth('une fois sec, il prend', dry.phase === 'prend' && dry.matches === 2, dry);
  const drowned = await v.play(1.2, 'eau'); truth('l’eau l’arrête', drowned.phase === 'froid', drowned);
  await v.page.evaluate(() => window.__FLAME_CORE__.layHearth()); const torch = await v.play(0.3, 'lance'); truth('la lance allume sans allumette', torch.phase === 'prend' && torch.matches === 2, torch);
  const blown = await v.play(3.2, 'souffle'); truth('le souffle fait prendre plus vite', blown.phase === 'feu' || blown.growth > 0.85, blown);
  await v.play(50); const steady = await v.look('minute.png'), strength = await v.page.evaluate(() => { const c = window.__FLAME_CORE__; return c.foyerSession.hearthLevel(c.preset, c.solver.simulationTime); }); truth('une minute après, les bûches brûlent seules', steady.flame > 250 && strength > 0.6, { ...steady, strength });
});
const phone = () => visitor('téléphone', { width: 390, height: 844 }, async (v) => {
  await v.open(''); const boxes = await v.page.locator('.hearth-actions button').evaluateAll((all) => all.map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.width), Math.round(r.height)]; }));
  truth('les boutons tiennent, au moins 44 px', boxes.length === 4 && boxes.every(([l, r, w, h]) => l >= 0 && r <= 390 && w >= 44 && h >= 44) && boxes.every(([, r], i) => i === 3 || r < boxes[i + 1][0]), boxes);
  await v.page.getByRole('button', { name: 'Préparer un feu à allumer' }).tap(); await v.says('Allumer le feu'); const from = (await v.state()).time; await v.page.locator('.hearth-actions .detonate-cta').tap(); const caught = await v.phase('feu'), took = (await v.state()).time - from; truth('au doigt : allumé en moins de 12 s simulées', caught && took < 12, took); await v.look('telephone.png');
});
const dead = () => visitor('foyer mort', { width: 1280, height: 800 }, async (v) => {
  await v.open('?tier=S'); await v.play(1); // The strength of the hearth is read on the clock: moved on, instead of five minutes of steps.
  await v.page.evaluate(() => { const c = window.__FLAME_CORE__; c.solver.simulationTime = 300; c.setPaused(false); });
  truth('au bout de 5 min, on propose de rallumer', await v.says('Rallumer le feu')); const before = await v.state(); await v.page.keyboard.press('b');
  truth('un seul appui : bois neuf, allumette, feu', await v.phase('allumette', 10_000) && await v.phase('feu'), before); truth('une allumette', (await v.state()).matches === 1);
});
await Promise.all([byHand().then(phone), gestures().then(dead)]);
truth('aucune erreur de page', errors.length === 0, errors);
await writeFile(join(values.out, 'allumer.json'), JSON.stringify({ date: new Date().toISOString(), rows }, null, 2));
const bad = rows.filter((row) => !row.ok).length; console.log(`[c213:allumer] ${rows.length - bad}/${rows.length}`); if (bad) process.exit(1);
