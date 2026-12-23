// C207: the candle that melts, in the studio. Headless Chrome, real GPU: the wax sinks with its flame, camera
// and solid; pause, reset and quality; the flame of a tool; the end and the new candle; table scene, phone.
// State and brightness only; the image is not judged here.
// Usage (Portly server first): npm run c207:fonte:browser -- --port 5311 [--out dir]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5311' }, out: { type: 'string', default: 'artifacts/refonte/C207/fonte' } } });
const base = `http://127.0.0.1:${values.port}/`;
await mkdir(values.out, { recursive: true });
const errors = [], rows = [];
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
    wait: (seconds) => page.evaluate((s) => new Promise((resolve) => { const c = window.__FLAME_CORE__, end = c.solver.simulationTime + s; const look = () => (c.solver.simulationTime >= end ? resolve() : requestAnimationFrame(look)); look(); }), seconds),
    age: (seconds) => page.evaluate((s) => window.__FLAME_CORE__.ageCandle(s), seconds),
    state: () => page.evaluate(() => { const c = window.__FLAME_CORE__, m = c.melt; return { ...c.candle, level: m.level, burnt: m.burnt, camera: c.camera.position.y, target: c.controls.target.y, pose: c.getCameraPose().position[1], solid: c.meltedSolid, wick: c.wick.point[1], drawn: c.candleLook.wickMesh.position.y, soaked: c.metrics.activity.soaked }; }),
    button: () => page.locator('.detonate-cta').textContent().then((t) => t.replace(/\s*B$/, '')),
    /** Mean brightness around the flame, 0…255. */
    glow: async () => {
      const [x, y] = await page.evaluate(() => { const c = window.__FLAME_CORE__, [px, py, pz] = c.wick.point, p = c.camera.position.clone().set(px, py + 0.008, pz).project(c.camera), r = document.querySelector('#flame-viewport').getBoundingClientRect(); return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height]; });
      const image = await page.screenshot({ clip: { x: x - 8, y: y - 8, width: 16, height: 16 } });
      return page.evaluate(async (data) => { const img = await createImageBitmap(await (await fetch(data)).blob()), g = new OffscreenCanvas(16, 16).getContext('2d'); g.drawImage(img, 0, 0, 16, 16); const d = g.getImageData(0, 0, 16, 16).data; let sum = 0; for (let i = 0; i < d.length; i += 4) sum += (d[i] + d[i + 1] + d[i + 2]) / 3; return Math.round(sum / 256); }, `data:image/png;base64,${image.toString('base64')}`);
    },
    shot: (file) => page.screenshot({ path: join(values.out, `${file}.png`) }),
  };
  try { await run(api); } catch (error) { truth(`${name} : parcours complet`, false, String(error.stack).slice(0, 500)); } finally { await browser.close(); }
}
const mm = (v) => `${(v * 1000).toFixed(2)} mm`;

const life = () => visitor('vie', async (v) => {
  await v.open('?preset=bougie&tier=M'); const start = await v.state(); await v.wait(4); const later = await v.state(), glow = await v.glow(); await v.shot('neuve');
  truth('elle fond toute seule', later.level < start.level - 0.0003, `${mm(start.level)} → ${mm(later.level)}`);
  await v.page.evaluate(() => window.__FLAME_CORE__.setPaused(true)); const held = await v.state(); await v.page.waitForTimeout(500); truth('la pause tient la cire', (await v.state()).level === held.level);
  await v.page.evaluate(() => window.__FLAME_CORE__.setPaused(false));
  await v.age(130); await v.wait(2); const half = await v.state(), shine = await v.glow(); await v.shot('moitie');
  truth('à mi-vie, flamme, mèche et solide ont suivi', Math.abs(half.wick - start.wick - (half.level - start.level)) < 0.0012 && Math.abs(half.solid - (0.0535 - half.level)) < 0.0008 && Math.abs(half.drawn - half.level) < 0.0002, `bassin ${mm(half.level)}, solide −${mm(half.solid)}`);
  truth('la flamme éclaire toujours', shine > glow * 0.6 && shine > 90, `${glow} → ${shine}`);
  truth('la caméra accompagne, la vue gardée ne bouge pas', half.camera < start.camera - 0.01 && Math.abs(half.target - start.target - (half.camera - start.camera)) < 1e-6 && Math.abs(half.pose - start.pose) < 1e-6, `${mm(start.camera)} → ${mm(half.camera)}`);
  await v.page.evaluate(() => window.__FLAME_CORE__.setTier('S')); await v.wait(0.5); const other = await v.state(); truth('une autre qualité garde la bougie entamée', other.level < half.level && other.level > half.level - 0.001 && other.solid > 0.01, mm(other.level));
  await v.page.evaluate(() => window.__FLAME_CORE__.resetSimulation()); await v.page.waitForTimeout(200); const again = await v.state(); truth('relancer rend une bougie neuve et sa vue', again.level > 0.053 && again.solid === 0 && Math.abs(again.camera - start.camera) < 0.0005, mm(again.level));
});
const end = () => visitor('fin', async (v) => {
  await v.open('?preset=bougie&tier=M'); await v.wait(1); await v.page.evaluate(() => { const c = window.__FLAME_CORE__; while (c.melt.level > 0.0112) c.ageCandle(1); });
  await v.wait(4); const weak = await v.state(); truth('au bout, elle faiblit sans se dire mouillée', weak.lit && weak.soaked < 0.05, `reste ${Math.round(weak.left * 100)} %, mouillée ${weak.soaked.toFixed(2)}`);
  truth('puis elle meurt', await v.page.waitForFunction(() => !window.__FLAME_CORE__.candle.lit, null, { timeout: 20_000 }).then(() => true, () => false)); await v.wait(1.2); await v.shot('fin');
  const dead = await v.state(); truth('finie, bouton « Nouvelle bougie »', dead.spent && dead.left === 0 && await v.button() === 'Nouvelle bougie', await v.button());
  await v.page.locator('.detonate-cta').click(); await v.wait(2.5); const fresh = await v.state(); truth('une bougie neuve brûle', fresh.lit && !fresh.spent && fresh.level > 0.052 && await v.glow() > 90, mm(fresh.level));
  await v.age(80); await v.page.locator('.detonate-cta').click(); await v.page.waitForFunction(() => !window.__FLAME_CORE__.candle.lit); const blown = await v.state(); await v.wait(5); const cold = await v.state();
  truth('soufflée, elle ne fond plus', cold.level === blown.level && await v.button() === 'Rallumer la bougie', mm(cold.level)); await v.shot('soufflee');
  await v.page.keyboard.press('b'); await v.wait(2); const lit = await v.state(); truth('rallumée, elle reprend où elle en était', lit.lit && lit.level < cold.level && lit.level > cold.level - 0.001, mm(lit.level));
});
const tools = () => visitor('outil', async (v) => {
  await v.open('?preset=bougie&tier=M'); await v.wait(0.5);
  const melted = await v.page.evaluate(async () => { const c = window.__FLAME_CORE__, m = c.melt, side = () => { let s = 0; for (let i = 24; i < 40; i += 1) s += (m.rim[i] - m.level) / 16; return s; }; const before = side(), a = 32 / 192 * Math.PI * 2; c.setToolInput({ tool: 'lance', active: true, point: [Math.cos(a) * 0.022, 0.0565, Math.sin(a) * 0.022], cameraForward: [-Math.cos(a), 0, -Math.sin(a)] }); const e = c.solver.simulationTime + 1.5; await new Promise((r) => { const l = () => (c.solver.simulationTime >= e ? r() : requestAnimationFrame(l)); l(); }); c.setToolInput(null); return [before, side()]; });
  truth('la lance fond le bord qu’elle touche', melted[1] < melted[0] - 0.0002, `${mm(melted[0])} → ${mm(melted[1])} au-dessus du bassin`); await v.shot('lance');
  await v.open('?scene=bougie&preset=bougie&tier=M'); await v.age(150); await v.wait(2); const table = await v.state(); truth('sur la table aussi', table.lit && table.solid > 0.02 && await v.glow() > 90, mm(table.level)); await v.shot('table');
});
const phone = () => visitor('téléphone', async (v) => { await v.open('?preset=bougie'); await v.age(60); await v.wait(1.5); await v.shot('telephone'); truth('téléphone : elle brûle', (await v.state()).lit && await v.glow() > 90); }, { width: 390, height: 844 });
await Promise.all([life(), end(), tools().then(phone)]);
truth('aucune erreur de page', errors.length === 0, errors.slice(0, 5).join(' | '));
await writeFile(join(values.out, 'report.json'), JSON.stringify({ date: new Date().toISOString(), rows, errors }, null, 2));
const bad = rows.filter((row) => !row.ok).length;
console.log(`c207 fonte ${bad ? 'FAIL' : 'PASS'} : ${rows.length - bad}/${rows.length}`);
assert.equal(bad, 0);
