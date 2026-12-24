// C203: the cabin to save, in the studio. Headless Chrome, real GPU: button and key B, watering can, a rescue
// won, lost, played again and left, the count of the GPU against its CPU mirror, wet walls, grids, phone, rollback.
// State of the game and of the wood only; the image and the difficulty are not judged here.
// Usage (Portly server first): npm run c203:cabane:browser -- --port 5311 [--out dir]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5311' }, out: { type: 'string', default: 'artifacts/refonte/C203/cabane' } } });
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
  page.on('dialog', (dialog) => { void dialog.accept(); });
  const api = {
    page,
    // The keys are listened to a moment after « ready ».
    open: async (search) => { await page.goto(base + search); await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready' && Boolean(window.__FLAME_CORE__)); await page.waitForTimeout(300); },
    phase: () => page.evaluate(() => window.__FLAME_CORE__.rescue?.phase ?? null),
    button: () => page.locator('.rescue .detonate-cta').allTextContents().then((all) => all.map((t) => t.replace(/\s*B$/, ''))),
    message: () => page.locator('.rescue-message').textContent(),
    shot: (file) => page.screenshot({ path: join(values.out, file) }),
    /** Plays simulated seconds step by step while the page is paused; `aim`: the watering can follows the hottest wood. */
    play: (seconds, aim) => page.evaluate(async ({ seconds, aim }) => {
      const c = window.__FLAME_CORE__, end = c.solver.simulationTime + seconds; let point = null, held = 0;
      for (let i = 0; c.solver.simulationTime < end && c.rescue?.phase !== 'won' && c.rescue?.phase !== 'lost'; i += 1) {
        if (aim && i % 48 === 0) { const h = c.rescue?.hottest ?? (c.solver.simulationTime < 8 ? [-0.32, 0.1, 0.55] : null), v = h && c.camera.position.clone().set(...h).project(c.camera); point = v ? c.pickWater(v.x, v.y)?.impact.point ?? null : null; }
        // Three seconds of water, then the can fills again.
        held = point ? (held + 1) % 228 : 0; const f = c.camera.getWorldDirection(c.camera.position.clone());
        c.setToolInput({ tool: 'eau', active: Boolean(point) && held < 180, point: point ?? [0, 1, 0], cameraForward: [f.x, f.y, f.z] });
        // A count asked for by the page itself may be on its way: without a pause here its answer never comes.
        c.stepSimulation(); if (i % 48 === 47) { while (c.solver.tally?.pending) await new Promise((done) => setTimeout(done, 5)); await c.countHouse(); }
      }
      c.setToolInput({ tool: 'eau', active: false, point: [0, 1, 0], cameraForward: [0, 0, -1] });
      return c.rescue && { phase: c.rescue.phase, sound: Math.round(c.rescue.sound * 100), burning: c.rescue.burning, seconds: Math.round(c.rescue.seconds) };
    }, { seconds, aim }),
    pause: (on) => page.evaluate((v) => window.__FLAME_CORE__.setPaused(v), on),
  };
  try { await run(api); } catch (error) { check(`${name} : parcours complet`, String(error.stack).slice(0, 500), 'sans erreur'); } finally { await browser.close(); }
}

const won = () => visitor('gagner', async (v) => {
  await v.open('?preset=cabane&tier=M'); check('un bouton, pas de partie', [await v.button(), await v.phase(), await v.page.locator('.rescue-state').count()], [['Sauver la cabane'], null, 0]);
  await v.page.locator('.rescue .detonate-cta').click(); await v.page.waitForTimeout(400);
  check('la partie part, arrosoir en main', [await v.phase(), await v.button(), await v.message(), await v.page.locator('.tool-dock [aria-pressed="true"]').first().getAttribute('aria-keyshortcuts')], ['running', [], 'Éteignez tout, des brandons arrivent', '4']);
  await v.pause(true); const end = await v.play(90, true);
  truth('un joueur attentif la sauve', end.phase === 'won' && end.sound > 85, JSON.stringify(end)); await v.page.waitForTimeout(600);
  check('le studio le dit', [await v.message(), await v.button()], ['Cabane sauvée !', ['Rejouer']]); await v.shot('gagnee.png');
  await v.pause(false); await v.page.keyboard.press('b'); await v.page.waitForTimeout(700);
  const again = await v.page.evaluate(() => { const r = window.__FLAME_CORE__.rescue; return [r.phase, r.brands, r.seconds < 3, r.sound > 0.97]; }); check('B rejoue depuis le début', again, ['running', 5, true, true]);
  await v.page.evaluate(() => window.__FLAME_CORE__.resetSimulation()); await v.page.waitForTimeout(700); check('relancer la simulation quitte la partie', [await v.phase(), await v.button(), await v.page.locator('.rescue-state').count()], [null, ['Sauver la cabane'], 0]);
  await v.page.keyboard.press('b'); await v.page.waitForTimeout(300); await v.page.evaluate(() => { window.__FLAME_CORE__.setPreset?.('bougie'); }); await v.page.waitForTimeout(1500); check('changer de recette aussi', await v.phase(), null);
});
const lost = () => visitor('perdre', async (v) => {
  await v.open('?preset=cabane&tier=M'); await v.page.keyboard.press('b'); await v.page.waitForTimeout(200); await v.pause(true);
  const end = await v.play(110, false); truth('sans eau, elle est perdue', end.phase === 'lost' && end.seconds > 30, JSON.stringify(end)); await v.page.waitForTimeout(600);
  check('le studio le dit', [await v.message(), await v.button()], ['La cabane est perdue', ['Rejouer']]); await v.shot('perdue.png');
  await v.pause(false); await v.page.waitForTimeout(500); check('elle continue de brûler, sans nouvelle partie', await v.phase(), 'lost');
});
/** Wood of the house read back whole: for this test only, the app never does it. */
const readWood = `async (c) => { const { texture, dims: [bx, by, bz] } = c.solver.woodField, out = new Float32Array(bx * by * bz * 4);
  for (let z = 0; z < bz; z += 1) out.set((await c.renderer.backend.copyTextureToBuffer(texture, 0, 0, bx, by, z)).subarray(0, bx * by * 4), z * bx * by * 4); return out; }`;
const count = (tier) => visitor(`comptage ${tier}`, async (v) => {
  await v.open(`?preset=cabane&tier=${tier}`); await v.pause(true);
  const out = await v.page.evaluate(async (read) => {
    const c = window.__FLAME_CORE__; c.startRescue(); for (let i = 0; i < 600; i += 1) { c.stepSimulation(); if (i % 60 === 59) await new Promise((r) => setTimeout(r)); }
    const { tallyWood, readTallyRow } = await import('/src/core/sim/woodTally.ts'), { effectiveSolid, emptyGroupStates } = await import('/src/core/sim/collapse.ts');
    const { layout, whole } = c.house, { grid, solidFuel, bounds: { min } } = c.solver, row = await (async () => { for (;;) { const r = await c.solver.readTally(); if (r) return r; await new Promise((f) => setTimeout(f, 20)); } })(), wood = await (0, eval)(`(${read})`)(c), states = emptyGroupStates();
    const mask = effectiveSolid(grid.dims, layout, wood, states, solidFuel.erosionThreshold), [nx, ny] = grid.dims, [ox, oy, oz] = layout.box.offset, [bx, by] = layout.box.dims;
    const mirror = tallyWood(wood, layout, states, (i) => mask[i % bx + ox + nx * (Math.floor(i / bx) % by + oy + ny * (Math.floor(i / (bx * by)) + oz))] > 0.5);
    const see = (r) => readTallyRow(r, layout, whole, [min.x, min.y, min.z], grid.cellSize); return { gpu: see(row), cpu: see(mirror) };
  }, readWood);
  const { gpu, cpu } = out, near = Math.abs(gpu.sound - cpu.sound) < 1e-3 && Math.abs(gpu.burning - cpu.burning) <= Math.max(2, cpu.burning * 0.01) && gpu.hottest.every((x, i) => Math.abs(x - cpu.hottest[i]) < 0.03);
  truth(`grille ${tier} : le compte de la carte est celui du miroir, le feu a pris`, near && gpu.burning > 0, JSON.stringify([gpu.sound.toFixed(4), cpu.sound.toFixed(4), gpu.burning, cpu.burning]));
});
const wall = () => visitor('mur mouillé', async (v) => {
  await v.open('?preset=cabane&tier=M'); await v.pause(true);
  // The same start of fire on the front wall, dry then soaked for three seconds beforehand.
  const run = (soak) => v.page.evaluate(async ({ soak, read }) => {
    const c = window.__FLAME_CORE__; c.startRescue(); const f = c.camera.getWorldDirection(c.camera.position.clone());
    for (let i = 0; i < 720; i += 1) { c.setToolInput({ tool: 'eau', active: soak && i < 180, point: [-0.32, 0.25, 0.42], cameraForward: [f.x, f.y, f.z] }); c.stepSimulation(); if (i % 60 === 59) await new Promise((r) => setTimeout(r)); }
    const wood = await (0, eval)(`(${read})`)(c), { dims: [bx, by, bz], offset } = c.solver.woodField, h = c.solver.grid.cellSize, { min } = c.solver.bounds; let char = 0;
    for (let z = 0; z < bz; z += 1) for (let y = 0; y < by; y += 1) for (let x = 0; x < bx; x += 1) if (min.x + (offset[0] + x) * h < 0 && min.z + (offset[2] + z) * h > 0.2) char += wood[(x + bx * (y + by * z)) * 4 + 3];
    return Math.round(char);
  }, { soak, read: readWood });
  const dry = await run(false), wet = await run(true); truth('un mur trempé noircit bien moins', dry > 50 && wet < dry * 0.5, `sec ${dry}, trempé ${wet}`);
});
const phone = () => visitor('téléphone', async (v) => {
  await v.open('?preset=cabane'); await v.page.waitForTimeout(500); await v.shot('telephone.png');
  const box = await v.page.locator('.rescue .detonate-cta').boundingBox(); truth('bouton au doigt, dans l’écran', box.height >= 44 && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844, `${Math.round(box.width)} × ${Math.round(box.height)}`);
  await v.page.locator('.rescue .detonate-cta').tap(); await v.page.waitForTimeout(600); check('un toucher lance la partie', await v.phase(), 'running');
  const state = await v.page.locator('.rescue-state').boundingBox(); truth('jauge dans l’écran', state.x >= 0 && state.x + state.width <= 390, `${Math.round(state.width)} px`); await v.shot('telephone-partie.png');
}, { width: 390, height: 844 });
const rest = () => visitor('autres', async (v) => {
  await v.open('?preset=cabane&tier=S&engine=approx'); check('approximation : pas de partie', [await v.phase(), await v.button()], [null, []]);
  await v.open('?preset=cabane&tier=S&bois=c171'); await v.page.keyboard.press('b'); await v.page.waitForTimeout(500); check('ancien dessin du bois : la partie marche', await v.phase(), 'running'); await v.shot('c171.png');
  await v.open('?preset=bois&tier=M'); check('Feu de bois : ni partie ni bouton', [await v.phase(), await v.button()], [null, []]);
});
await Promise.all([won(), lost().then(rest), count('S').then(() => count('M')).then(wall), count('L').then(phone)]);
check('aucune erreur de page', errors, []);
await writeFile(join(values.out, 'report.json'), JSON.stringify({ date: new Date().toISOString(), rows, errors }, null, 2));
const bad = rows.filter((row) => !row.ok).length;
console.log(`c203 cabane ${bad ? 'FAIL' : 'PASS'} : ${rows.length - bad}/${rows.length}`);
assert.equal(bad, 0);
