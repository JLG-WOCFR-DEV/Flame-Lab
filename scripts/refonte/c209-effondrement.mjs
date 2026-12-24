// C209: the house comes down, in the studio. Headless Chrome, real GPU: a released group falls alone, its embers
// leave once and at the planned places, land and stay finite, the knock is counted when the pieces land, the reset
// puts the house back; a lost game brings the whole frame down; old drawing, fire of wood, phone.
// State only; the image and the sound are not judged here.
// Usage (Portly server first): npm run c209:effondrement:browser -- --port 5311 [--out dir]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5311' }, out: { type: 'string', default: 'artifacts/refonte/C209/navigateur' } } });
const base = `http://127.0.0.1:${values.port}/`;
await mkdir(values.out, { recursive: true });
const errors = [], rows = [];
const check = (name, actual, expected) => { const ok = JSON.stringify(actual) === JSON.stringify(expected); rows.push({ name, ok, actual, ...(ok ? {} : { expected }) }); console.log(ok ? '  ok ' : 'FAUX ', name, ok ? '' : JSON.stringify({ actual, expected })); };
const truth = (name, value, detail) => { rows.push({ name, ok: Boolean(value), actual: detail }); console.log(value ? '  ok ' : 'FAUX ', name, detail ?? ''); };

/** One browser per visitor: several WebGPU studios in one headless Chrome sometimes hang at loading. */
async function visitor(name, run, viewport = { width: 1280, height: 800 }) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport, ...(viewport.width < 600 ? { hasTouch: true, isMobile: true } : {}) }); page.setDefaultTimeout(60_000);
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  const api = {
    page,
    // The keys are listened to a moment after « ready ».
    open: async (search) => { await page.goto(base + search); await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready' && Boolean(window.__FLAME_CORE__)); await page.waitForTimeout(300); await page.evaluate(() => { window.__FLAME_CORE__.setPaused(true); window.__FLAME_CORE__.resetSimulation(); }); },
    shot: (file) => page.screenshot({ path: join(values.out, file) }),
    /** Simulated seconds, step by step, the page counting the house as it does while it plays. */
    play: (seconds) => page.evaluate(async (seconds) => {
      const c = window.__FLAME_CORE__, falls = [];
      // A count asked for by the page itself may be on its way: without a pause here its answer never comes.
      for (let i = 0; i < seconds * 60; i += 1) { c.stepSimulation(); if (i % 12 === 11) { const n = c.metrics.fx.falls; while (c.solver.tally?.pending) await new Promise((done) => setTimeout(done, 5)); await c.countHouse(); if (n !== falls.length) falls.push(c.solver.simulationTime); } }
      return { time: c.solver.simulationTime, falls: c.metrics.fx.falls, seen: [...c.fallsSeen].sort(), phase: c.rescue?.phase ?? null };
    }, seconds),
    /** Living embers of the burst per group: for this test only, the app never reads them back. */
    embers: () => page.evaluate(async () => {
      const c = window.__FLAME_CORE__, { stateTexture: t, ring, capacity } = c.embers, { width: w, height: h } = t.image, per = w * h;
      const half = async (z) => (await c.renderer.backend.copyTextureToBuffer(t, 0, 0, w, h, z)).subarray(0, per * 4), a = await half(0), b = await half(1), plan = c.embers.burst.data.image.data, count = capacity - ring;
      const out = { alive: [0, 0, 0, 0], low: 0, finite: true, floor: true, new: 0, placed: 0 };
      const f16 = (v) => { if (a instanceof Float32Array) return v; const s = v & 0x8000 ? -1 : 1, e = (v >> 10) & 31, m = v & 1023; return s * (e === 0 ? m * 2 ** -24 : e === 31 ? NaN : (1 + m / 1024) * 2 ** (e - 15)); };
      for (let s = 0; s < count; s += 1) {
        const k = (ring + s) * 4, p = [0, 1, 2, 3].map((i) => f16(a[k + i])), v = [0, 1, 2, 3].map((i) => f16(b[k + i])); if (p[3] < 0) continue;
        out.alive[Math.floor(plan[(count + s) * 4 + 3])] += 1; out.finite &&= [...p, ...v].every(Number.isFinite); out.floor &&= p[1] >= 0; if (p[1] < 0.02) out.low += 1;
        if (p[3] === 0) { out.new += 1; if ([0, 1, 2].every((i) => Math.abs(p[i] - plan[s * 4 + i]) < 2e-3)) out.placed += 1; }
      }
      return out;
    }),
    release: (g) => page.evaluate((g) => window.__FLAME_CORE__.solver.releaseGroup(g), g),
  };
  try { await run(api); } catch (error) { check(`${name} : parcours complet`, String(error.stack).slice(0, 500), 'sans erreur'); } finally { await browser.close(); }
}

const one = (tier) => visitor(`un pan ${tier}`, async (v) => {
  await v.open(`?preset=cabane&tier=${tier}`); const n = `grille ${tier} : `;
  const plan = await v.page.evaluate(() => { const c = window.__FLAME_CORE__, { ring, capacity } = c.embers, d = c.embers.burst.data.image.data, count = capacity - ring, share = [0, 0, 0, 0]; for (let s = 0; s < count; s += 1) share[Math.floor(d[(count + s) * 4 + 3])] += 1; return { share, landing: c.rubble.landing, pieces: c.rubble.pieces.length }; });
  let state = await v.play(2); check(`${n}debout, rien ne tombe`, [state.falls, state.seen, (await v.embers()).alive], [0, [], [0, 0, 0, 0]]);
  await v.release(0); state = await v.play(0.4); check(`${n}le toit lâche, seul, encore en l’air`, [state.falls, state.seen], [0, [0]]);
  let births = null; for (let i = 0; i < 30 && !births?.new; i += 1) { await v.play(0.05); births = await v.embers(); }
  truth(`${n}les braises partent des chocs`, births.new > 0 && births.placed === births.new, `${births.placed}/${births.new}`);
  state = await v.play(Math.max(0.1, 2.4 + plan.landing[0] + 0.3 - state.time)); check(`${n}le choc est compté une fois`, [state.falls, state.seen], [1, [0]]);
  await v.play(0.4); const thrown = await v.embers(); truth(`${n}la gerbe de ce pan seulement`, thrown.alive[0] > plan.share[0] * 0.5 && thrown.alive.slice(1).every((x) => x === 0), `${thrown.alive} sur ${plan.share}`);
  truth(`${n}finies, au-dessus du sol, certaines posées`, thrown.finite && thrown.floor && thrown.low > 20, `${thrown.low} posées`);
  await v.play(9); check(`${n}toutes éteintes`, (await v.embers()).alive, [0, 0, 0, 0]); await v.shot(`pan-${tier}.png`);
  await v.page.evaluate(() => window.__FLAME_CORE__.resetSimulation()); state = await v.play(1.5); check(`${n}relancer remet la maison debout`, [state.seen, (await v.embers()).alive], [[], [0, 0, 0, 0]]);
});
const lost = () => visitor('partie perdue', async (v) => {
  await v.open('?preset=cabane&tier=S'); await v.page.keyboard.press('b'); await v.page.waitForTimeout(200); await v.page.evaluate(() => window.__FLAME_CORE__.setPaused(true));
  let state; do state = await v.play(3); while (state.phase === 'running' && state.time < 120);
  truth('sans eau, elle est perdue', state.phase === 'lost', `${state.time.toFixed(0)} s`); state = await v.play(6); check('puis toute la charpente tombe', [state.falls, state.seen, state.phase], [4, [0, 1, 2, 3], 'lost']); await v.shot('perdue.png');
  await v.page.evaluate(() => window.__FLAME_CORE__.setPaused(false)); await v.page.keyboard.press('b'); await v.page.waitForTimeout(900);
  check('rejouer : maison entière, partie en cours', await v.page.evaluate(() => { const c = window.__FLAME_CORE__; return [c.rescue.phase, c.fallsSeen.size, c.rescue.sound > 0.95]; }), ['running', 0, true]);
});
const others = () => visitor('autres', async (v) => {
  await v.open('?preset=cabane&tier=S&bois=c171'); await v.release(0); let state = await v.play(2); check('ancien dessin : le pan tombe et se compte', [state.falls, state.seen], [1, [0]]); await v.shot('c171.png');
  await v.open('?preset=bois&tier=M'); check('Feu de bois : ni gerbe ni débris', await v.page.evaluate(() => { const c = window.__FLAME_CORE__; return [c.rubble, c.embers.burst, c.embers.capacity === c.embers.ring, c.solver.puffs.length]; }), [null, null, true, 0]);
  await v.open('?preset=cabane&tier=S'); await v.release(0); await v.play(0.3); await v.page.evaluate(() => window.__FLAME_CORE__.setPreset?.('bougie')); await v.page.waitForTimeout(1500); check('changer de recette pendant la chute', await v.page.evaluate(() => [window.__FLAME_CORE__.rubble, window.__FLAME_CORE__.landings.length]), [null, 0]);
});
const phone = () => visitor('téléphone', async (v) => {
  await v.open('?preset=cabane'); await v.release(0); await v.release(1); const state = await v.play(4);
  // On the S grid the two halves of the roof hold 28 % of the wood under the ridge (limit 25 %): it follows them.
  check('téléphone : les deux pans, puis le faîtage qui n’est plus tenu', [state.falls, state.seen], [3, [0, 1, 2]]); await v.page.evaluate(() => window.__FLAME_CORE__.setPaused(false)); await v.page.waitForTimeout(400); await v.shot('telephone.png');
}, { width: 390, height: 844 });
await Promise.all([one('S').then(phone), one('M').then(others), lost()]);
check('aucune erreur de page', errors, []);
await writeFile(join(values.out, 'report.json'), JSON.stringify({ date: new Date().toISOString(), rows, errors }, null, 2));
const bad = rows.filter((row) => !row.ok).length;
console.log(`c209 effondrement ${bad ? 'FAIL' : 'PASS'} : ${rows.length - bad}/${rows.length}`);
assert.equal(bad, 0);
