// C208: the light of the candle on its table, in the studio. Headless Chrome, real GPU: shadows of the things
// on the wall, the draught that makes them dance, the candle that melts, blown out and lit again; back to the
// bare recipe; light profile; phone. Brightness of the image only; its look is not judged here.
// Usage (Portly server first): npm run c208:table:browser -- --port 5311 [--out dir]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5311' }, out: { type: 'string', default: 'artifacts/refonte/C208/table' } } });
const base = `http://127.0.0.1:${values.port}/`, TABLE = '?scene=bougie&preset=bougie&tier=M';
await mkdir(values.out, { recursive: true });
const errors = [], rows = [];
const truth = (name, value, detail) => { rows.push({ name, ok: Boolean(value), actual: detail }); console.log(value ? '  ok ' : 'FAUX ', name, detail ?? ''); };

/** One browser per visitor: several WebGPU studios in one headless Chrome sometimes hang at loading. */
async function visitor(name, run, viewport = { width: 1280, height: 800 }) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport, ...(viewport.width < 600 ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {}) }); page.setDefaultTimeout(30_000);
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  page.on('dialog', (dialog) => { void dialog.accept(); });
  const api = {
    page,
    open: async (search) => { await page.goto(base + search); await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready' && Boolean(window.__FLAME_CORE__)); },
    wait: (seconds) => page.evaluate((s) => new Promise((resolve) => { const c = window.__FLAME_CORE__, end = c.solver.simulationTime + s; const look = () => (c.solver.simulationTime >= end ? resolve() : requestAnimationFrame(look)); look(); }), seconds),
    seen: (names) => page.evaluate((all) => all.map((n) => { let o = window.__FLAME_CORE__.scene.getObjectByName(n); if (!o) return null; for (; o; o = o.parent) if (!o.visible) return false; return true; }), names),
    /** Mean brightness (0…255) of small squares around points of the world. */
    light: async (points) => {
      const at = await page.evaluate((all) => { const c = window.__FLAME_CORE__, r = document.querySelector('#flame-viewport').getBoundingClientRect(); return all.map((q) => { const p = c.camera.position.clone().set(...q).project(c.camera); return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height]; }); }, points);
      const image = await page.screenshot();
      return page.evaluate(async ({ data, spots }) => { const img = await createImageBitmap(await (await fetch(data)).blob()), g = new OffscreenCanvas(img.width, img.height).getContext('2d'), k = img.width / innerWidth; g.drawImage(img, 0, 0); return spots.map(([x, y]) => { const d = g.getImageData(Math.round((x - 4) * k), Math.round((y - 4) * k), 8, 8).data; let sum = 0; for (let i = 0; i < d.length; i += 4) sum += (d[i] + d[i + 1] + d[i + 2]) / 3; return Math.round(sum / 6.4) / 10; }); }, { data: `data:image/png;base64,${image.toString('base64')}`, spots: at });
    },
    clear: () => page.addStyleTag({ content: '.studio header,.studio nav,.studio aside,.studio footer,.studio button,.tool-dock,.transport{opacity:0!important}' }),
    shot: (file) => page.screenshot({ path: join(values.out, `${file}.png`) }),
  };
  try { await run(api); } catch (error) { truth(`${name} : parcours complet`, false, String(error.stack).slice(0, 500)); } finally { await browser.close(); }
}
/** Where the light from the flame through a point lands on the wall. */
const WALL = -0.279, through = ([x, y, z], flame = [0.0015, 0.07, 0]) => { const k = (WALL - flame[2]) / (z - flame[2]); return [flame[0] + (x - flame[0]) * k, flame[1] + (y - flame[1]) * k, WALL]; };

const table = () => visitor('table', async (v) => {
  await v.open(TABLE); await v.clear(); await v.wait(1);
  const seen = await v.seen(['core/candle', 'Table/plateau', 'Mur', 'Gobelet', 'Pomme', 'Livre/haut/pages', 'Allumettes', 'core/floor', 'core/fan-prop', 'Cire']);
  truth('la bougie de la recette parmi les objets, sans ventilateur ni sol du studio', JSON.stringify(seen) === JSON.stringify([true, true, true, true, true, true, true, false, false, false]), seen.join(' '));
  const gust = await v.page.evaluate(() => window.__FLAME_CORE__.solver.gust?.peak ?? null); truth('un souffle léger dans la pièce', gust && Math.hypot(...gust) < 1, String(gust));
  const spots = [through([0.03, 0.085, -0.15]), through([0.078, 0.085, -0.15]), [0.1, 0, 0.09], [0.178, 0, 0.03]];
  const [cup, wall, near, apple] = await v.light(spots); await v.shot('neuve');
  truth('l’ombre du gobelet sur le mur', cup < wall * 0.55, `${cup} contre ${wall}`); truth('l’ombre de la pomme sur la table', apple > 0 && apple < near * 0.6, `${apple} contre ${near}`);

  // The edge of the goblet's shadow, image after image: it moves with the draught, hardly without it.
  const dance = async () => { const seen = []; for (let i = 0; i < 14; i += 1) { await v.wait(0.22); seen.push((await v.light([through([0.0565, 0.085, -0.15])]))[0]); } return Math.max(...seen) - Math.min(...seen); };
  const alive = await dance(); await v.page.evaluate(() => window.__FLAME_CORE__.setGust(undefined)); await v.wait(2.5); const still = await dance();
  truth('les ombres dansent avec l’air', alive > 12 && alive > still * 2, `écart ${alive.toFixed(1)} avec le souffle, ${still.toFixed(1)} sans`);

  // The candle melts: the flame comes down, the light reaches the table beside it.
  const beside = [[-0.045, 0, 0.055]]; const [before] = await v.light(beside); await v.page.evaluate(() => window.__FLAME_CORE__.ageCandle(150)); await v.wait(1.5); const [after] = await v.light(beside); await v.shot('fondue');
  truth('elle fond : la lumière se rapproche', after > before * 1.4, `${before} → ${after}`);
  const lit = (await v.light([[0.1, 0, 0.09]]))[0]; await v.page.evaluate(() => document.querySelector('.detonate-cta').click()); await v.wait(3); const out = (await v.light([[0.1, 0, 0.09]]))[0]; await v.shot('soufflee');
  truth('soufflée, la table s’éteint', out < lit * 0.45, `${lit} → ${out}`);
  await v.page.evaluate(() => document.querySelector('.detonate-cta').click()); await v.wait(2.5); const again = (await v.light([[0.1, 0, 0.09]]))[0]; truth('rallumée, elle revient', again > lit * 0.75, `${out} → ${again}`);
});
const others = () => visitor('réglages', async (v) => {
  await v.open(TABLE); await v.clear(); await v.wait(0.5);
  await v.page.evaluate(() => window.__FLAME_CORE__.setRenderProfile('fluid')); await v.wait(1.5); const [near] = await v.light([[0.1, 0, 0.09]]); await v.shot('fluide');
  truth('profil Fluide : la table reste éclairée, sans ombres', await v.page.evaluate(() => window.__FLAME_CORE__.fireLightModel) === 'point' && near > 8, near);
  await v.page.evaluate(() => window.__FLAME_CORE__.setRenderProfile('balanced')); await v.wait(1.5); const spots = [through([0.03, 0.085, -0.15]), through([0.078, 0.085, -0.15])], [cup, wall] = await v.light(spots);
  truth('de retour en Équilibré : les ombres reviennent', cup < wall * 0.55, `${cup} contre ${wall}`);
  await v.page.evaluate(() => window.__FLAME_CORE__.setTier('S')); await v.wait(0.5); truth('une autre qualité garde la recette', await v.page.evaluate(() => window.__FLAME_CORE__.presetId) === 'bougie');
  await v.open('?preset=bougie&tier=M'); await v.wait(0.5);
  const bare = await v.page.evaluate(() => { const c = window.__FLAME_CORE__; return { shapes: c.flameShadows.dressed, gust: c.solver.gust ?? null }; });
  truth('la recette seule : ni objets, ni souffle', !bare.shapes && bare.gust === null && (await v.seen(['Table/plateau']))[0] === null, JSON.stringify(bare));
});
const phone = () => visitor('téléphone', async (v) => { await v.open('?scene=bougie&preset=bougie'); await v.wait(1.5); await v.shot('telephone'); truth('téléphone : la table est là', (await v.seen(['Table/plateau', 'core/candle'])).every(Boolean)); }, { width: 390, height: 844 });

for (const run of [table, others, phone]) await run();
truth('aucune erreur dans la page', errors.length === 0, errors.slice(0, 3).join(' | '));
const bad = rows.filter((row) => !row.ok).length;
await writeFile(join(values.out, 'report.json'), `${JSON.stringify({ rows, errors }, null, 2)}\n`);
console.log(`c208 table ${bad ? 'FAIL' : 'PASS'} : ${rows.length - bad}/${rows.length}`);
assert.equal(bad, 0);
