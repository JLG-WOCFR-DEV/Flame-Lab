#!/usr/bin/env node
// C218: Basique, the engine of small machines, in the real studio. Headless Chrome, no WebGPU needed. It judges shapes and gestures, not beauty.
//   feu        tall tongues with gaps, logs and their sawn end in sight, the same picture after a reset, drawing never moves a puff
//   gestes     breath, wind and water change the picture; the candle keeps one pointed flame
//   recettes   every recipe shows something, seen from two sides, without an error
//   mobile     sharp logs on a dense phone screen
//   machine    a processor held back: the grid gets coarser, the studio keeps answering, and it recovers
// Usage (Portly server first): npm run c218:basique:browser -- --port 5311 [--out dir] [--only feu]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5311' }, out: { type: 'string', default: 'artifacts/refonte/C218' }, only: { type: 'string' } } });
const out = resolve(values.out); await mkdir(out, { recursive: true });
const errors = [], rows = [];
const check = (name, ok, detail) => { rows.push({ name, ok: Boolean(ok), detail }); console.log(ok ? '  ok ' : 'FAUX ', name, JSON.stringify(detail)); };
const WIDE = { width: 900, height: 700 }, PHONE = { width: 390, height: 844 };

async function scene(name, viewport, run) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport, ...(viewport.width < 600 ? { hasTouch: true, isMobile: true, deviceScaleFactor: 3 } : {}) }); page.setDefaultTimeout(30_000);
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text().slice(0, 300)}`); });
    const open = async (preset) => {
      await page.goto(`http://127.0.0.1:${values.port}/?preset=${preset}&engine=approx`);
      await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready' && window.__FLAME_CORE__?.engineId === 'approx');
      await page.evaluate(() => {
        const core = window.__FLAME_CORE__, sheet = new OffscreenCanvas(450, 350), g = sheet.getContext('2d', { willReadFrequently: true });
        window.hold = () => { core.stop(); core.resetSimulation(); };
        window.steps = (n) => { for (let i = 0; i < n; i += 1) core.stepSimulation(); };
        window.pixels = () => { core.renderFrame(); g.drawImage(core.canvas, 0, 0, 450, 350); return g.getImageData(0, 0, 450, 350).data; };
        /** Bright pixels: how many, their box, their middle, and how often a row goes from fire to dark and back. */
        window.fire = (level = 330) => {
          const d = window.pixels(); let n = 0, x0 = 450, x1 = 0, y0 = 350, y1 = 0, mx = 0, ux = 0, un = 0, cuts = 0, lines = 0, white = 0;
          for (let y = 0; y < 350; y += 1) {
            let on = false, runs = 0;
            for (let x = 0; x < 450; x += 1) {
              const i = (y * 450 + x) * 4, lit = d[i] > 130 && d[i] > d[i + 2] * 1.35 && d[i] + d[i + 1] + d[i + 2] > level;
              if (lit) { n += 1; mx += x; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); if (y < 170) { un += 1; ux += x; } }
              if (d[i] > 250 && d[i + 1] > 250 && d[i + 2] > 250) white += 1;
              if (lit && !on) runs += 1; on = lit;
            }
            if (runs > 0) { lines += 1; cuts += runs; }
          }
          return { n, w: x1 - x0 + 1, h: y1 - y0 + 1, top: y0, middle: n ? Math.round(mx / n) : -1, crown: un ? Math.round(ux / un) : -1, tongues: lines ? +(cuts / lines).toFixed(2) : 0, white };
        };
      });
    };
    await run(page, open, (id) => page.screenshot({ path: join(out, `${name}-${id}.png`) }));
  } catch (error) { check(`${name} : parcours complet`, false, String(error.stack).slice(0, 400)); } finally { await browser.close(); }
}

const scenes = {
  feu: () => scene('feu', WIDE, async (page, open, shot) => {
    await open('bois');
    const seen = await page.evaluate(() => {
      const core = window.__FLAME_CORE__; window.hold(); const list = []; for (let i = 0; i < 6; i += 1) { window.steps(20); list.push(window.fire()); }
      const before = [...core.puffX, ...core.puffHeat, core.rngState]; for (let i = 0; i < 20; i += 1) core.renderFrame(); const same = [...core.puffX, ...core.puffHeat, core.rngState].every((v, i) => v === before[i]);
      const a = window.pixels(); core.resetSimulation(); window.steps(120); const b = window.pixels(); let gap = 0; for (let i = 0; i < a.length; i += 1) gap = Math.max(gap, Math.abs(a[i] - b[i]));
      return { list, same, gap };
    });
    const mean = (key) => seen.list.reduce((s, f) => s + f[key], 0) / seen.list.length;
    check('feu : plus haut que large d’un tas de boules, coupé de creux', mean('h') > 110 && mean('tongues') > 1.6, { haut: Math.round(mean('h')), large: Math.round(mean('w')), langues: +mean('tongues').toFixed(2) });
    check('feu : pas de bloc blanc', seen.list.every((f) => f.white < f.n * 0.03), seen.list.map((f) => f.white));
    check('feu : dessiner ne déplace rien', seen.same, seen.same);
    check('feu : même image après remise à zéro', seen.gap === 0, seen.gap);
    // Logs without their fire: bark darker than the sawn end, both on the ground.
    const wood = await page.evaluate(() => {
      const core = window.__FLAME_CORE__; core.clearParticles(); const d = window.pixels(), logs = []; 
      for (const { solid } of core.preset.props) for (const end of [solid.a, solid.b]) { const p = core.projVec.set(...end).project(core.camera); logs.push([Math.round((p.x + 1) * 225), Math.round((1 - p.y) * 175)]); }
      const light = ([x, y]) => { let s = 0; for (let j = -3; j <= 3; j += 1) for (let i = -3; i <= 3; i += 1) { const k = ((y + j) * 450 + x + i) * 4; s += d[k] + d[k + 1] + d[k + 2]; } return Math.round(s / 147); };
      return { bouts: logs.map(light), nuit: light([20, 20]) };
    });
    check('feu : six bouts de bûche se détachent de la nuit', wood.bouts.every((v) => v > wood.nuit + 6), wood);
    await page.evaluate(() => window.__FLAME_CORE__.start()); await page.waitForTimeout(1500); await shot('bois');
  }),
  gestes: () => scene('gestes', WIDE, async (page, open, shot) => {
    await open('bois');
    const r = await page.evaluate(() => {
      const core = window.__FLAME_CORE__; const run = (setup) => { window.hold(); core.setFlow({ wind: [0, 0, 0] }); core.setToolInput(null); window.steps(60); setup(); window.steps(70); const f = window.fire(); core.setToolInput(null); return f; };
      const rest = run(() => {}), wind = run(() => core.setFlow({ wind: [2.5, 0, 0] })), blown = run(() => core.setToolInput({ tool: 'souffle', active: true, point: [0, 0.2, 0], cameraForward: [1, 0, 0] })), wet = run(() => core.setToolInput({ tool: 'eau', active: true, point: [0, 0.15, 0], cameraForward: [0, 0, -1] }));
      return { rest, wind, blown, wet };
    });
    const x = (f) => f.middle;
    check('gestes : le vent couche les langues', r.wind.crown > r.rest.crown + 15, { repos: r.rest.crown, vent: r.wind.crown });
    check('gestes : le souffle change le feu', Math.abs(x(r.blown) - x(r.rest)) > 6 || r.blown.n > r.rest.n * 1.15, { repos: [x(r.rest), r.rest.n], souffle: [x(r.blown), r.blown.n] });
    check('gestes : l’eau l’éteint', r.wet.n < r.rest.n * 0.35, { repos: r.rest.n, eau: r.wet.n });
    await open('bougie');
    const candle = await page.evaluate(() => { window.hold(); const list = []; for (let i = 0; i < 8; i += 1) { window.steps(24); const core = window.__FLAME_CORE__; const d = window.pixels(), tip = core.projVec.set(...core.preset.brushes[1].b).project(core.camera), y = Math.round((1 - tip.y) * 175) - 4; let top = -1, foot = 0, high = 0, runs = 0;
      for (let j = y; j > 0; j -= 1) { let n = 0, on = false; for (let i2 = 0; i2 < 450; i2 += 1) { const lit = d[(j * 450 + i2) * 4] > 110; if (lit) n += 1; if (lit && !on && j < y - 10) runs += 1; on = lit; } if (n === 0) break; top = j; foot = Math.max(foot, n); }
      for (let i2 = 0; i2 < 450; i2 += 1) if (d[((top + 3) * 450 + i2) * 4] > 110) high += 1; const h = y - top; list.push({ h, foot, high, runs: +(runs / Math.max(1, h - 10)).toFixed(2) }); } return list; });
    check('gestes : la bougie a une seule flamme, haute et pointue', candle.every((c) => c.h > c.foot * 1.5 && c.high < c.foot * 0.75 && c.runs < 1.2), candle);
    await page.evaluate(() => window.__FLAME_CORE__.start()); await page.waitForTimeout(1200); await shot('bougie');
  }),
  recettes: () => scene('recettes', WIDE, async (page, open, shot) => {
    const seen = {};
    for (const id of ['bois', 'bougie', 'torche', 'brasier', 'cabane', 'fumee', 'lance', 'chalumeau', 'tornade', 'explosion', 'festival', 'arene', 'couloir']) {
      await open(id);
      if (id === 'cabane') await shot(id);
      seen[id] = await page.evaluate(() => { const core = window.__FLAME_CORE__; window.hold(); window.steps(110); const one = window.fire(250); if (!core.firstPerson) { const p = core.getCameraPose(); core.setCameraPose({ ...p, position: [-p.position[0], p.position[1] * 1.6, -p.position[2]] }); } return [one.n, window.fire(250).n]; });
    }
    check('recettes : treize recettes, deux côtés, du feu partout', Object.values(seen).every(([a, b]) => a > 60 && b > 60), seen);
  }),
  mobile: () => scene('mobile', PHONE, async (page, open, shot) => {
    await open('bois'); await page.waitForTimeout(1500); await shot('bois');
    const size = await page.evaluate(() => { const c = window.__FLAME_CORE__.canvas; return [c.width, c.clientWidth]; });
    check('mobile : bois net sur un écran dense', size[0] === Math.round(size[1] * 1.5), size);
  }),
  machine: () => scene('machine', { width: 1280, height: 800 }, async (page, open) => {
    await open('bois'); const cdp = await page.context().newCDPSession(page);
    const state = () => page.evaluate(() => { const c = window.__FLAME_CORE__; return { niveau: c.fieldLevel, ms: +c.metrics.cpuFrameMs.toFixed(1), ips: Math.round(c.metrics.fps) }; });
    await page.waitForTimeout(1500); const free = await state();
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 12 }); const t = Date.now();
    await page.waitForFunction(() => window.__FLAME_CORE__.fieldLevel > 0, undefined, { timeout: 25_000 }).catch(() => {}); await page.waitForTimeout(4000);
    const held = await state();
    check('machine : freinée douze fois, la grille grossit', free.niveau === 0 && held.niveau > 0, { libre: free, freinée: held, secondes: Math.round((Date.now() - t) / 1000) });
    const count = await page.evaluate(() => { window.hold(); window.steps(60); return window.fire().n; }); check('machine : le feu est toujours là', count > 1500, count);
    await page.evaluate(() => window.__FLAME_CORE__.start()); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await page.waitForFunction(() => window.__FLAME_CORE__.fieldLevel === 0, undefined, { timeout: 40_000 }).catch(() => {}); const back = await state();
    check('machine : libérée, elle retrouve sa finesse', back.niveau === 0, back);
  }),
};
const names = Object.keys(scenes).filter((name) => !values.only || values.only.split(',').includes(name));
await Promise.all(names.map((name) => scenes[name]()));
check('aucune erreur dans la page', errors.length === 0, errors.slice(0, 5));
await writeFile(join(out, 'report.json'), `${JSON.stringify({ lot: 'C218', date: new Date().toISOString(), rows }, null, 2)}\n`);
const failed = rows.filter((row) => !row.ok); console.log(`c218-basique: ${rows.length - failed.length}/${rows.length}`); assert.equal(failed.length, 0);
