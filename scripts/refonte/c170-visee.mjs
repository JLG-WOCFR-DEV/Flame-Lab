// C170.4: the watering can lands where the footprint shows, in the studio.
// For a grid of pointer positions over Bois: the footprint (DOM overlay) and the
// core's water aim; the impact reprojected on the pointer (≤ 2 px when nothing
// stands above it); the point sent to the core on press equal to that impact.
// Same series after zoom, pan and orbit, and with ?visee=plan as the negative
// control (former vertical-plane aim). Headless Chrome, real GPU, Équilibré.
//
// Usage (server started with Portly first):
//   node scripts/refonte/c170-visee.mjs --port 5767 [--out artifacts/refonte/C170/visee]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values: args } = parseArgs({ options: {
  port: { type: 'string', default: '5767' },
  out: { type: 'string', default: 'artifacts/refonte/C170/visee' },
} });
const BASE = `http://127.0.0.1:${args.port}/`;
const OUT = resolve(args.out);
const TOLERANCE_PX = 2;

/** Page side: CSS position of a world point with the live camera, and the wood's screen box. */
function screen(point) {
  const core = window.__FLAME_CORE__, camera = core.camera;
  camera.updateMatrixWorld();
  const rect = core.renderer.domElement.getBoundingClientRect();
  const v = camera.matrixWorldInverse.elements, p = camera.projectionMatrix.elements;
  const mul = (m, [x, y, z, w]) => [m[0] * x + m[4] * y + m[8] * z + m[12] * w, m[1] * x + m[5] * y + m[9] * z + m[13] * w,
    m[2] * x + m[6] * y + m[10] * z + m[14] * w, m[3] * x + m[7] * y + m[11] * z + m[15] * w];
  const c = mul(p, mul(v, [...point, 1]));
  return [rect.left + (c[0] / c[3] + 1) / 2 * rect.width, rect.top + (1 - c[1] / c[3]) / 2 * rect.height];
}
function woodBox() {
  const solids = window.__FLAME_CORE__.preset.solids;
  const pts = solids.flatMap((s) => [s.a, s.b]).map((q) => window.__C170_SCREEN__(q));
  return [Math.min(...pts.map((q) => q[0])), Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[1]))];
}

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const report = { lot: 'C170', base: BASE, browser: browser.version(), date: new Date().toISOString(), tolerancePx: TOLERANCE_PX, series: [] };
await mkdir(OUT, { recursive: true });

async function open(query = '', preset = 'bois') {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    localStorage.setItem('flame-lab:render-profile:v1', 'balanced');
    window.__C170_INPUTS__ = [];
  });
  const page = await context.newPage();
  page.setDefaultTimeout(120000);
  await page.goto(`${BASE}?preset=${preset}&tier=M${query}`);
  await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready');
  await page.evaluate(`window.__C170_SCREEN__ = ${screen.toString()}`);
  await page.evaluate(() => {
    const core = window.__FLAME_CORE__, set = core.setToolInput.bind(core);
    core.setToolInput = (input) => { window.__C170_INPUTS__.push(input ? structuredClone(input) : null); return set(input); };
  });
  await page.locator('.tool-dock button', { hasText: 'Arrosoir' }).click();
  await page.keyboard.press('Escape');
  return { context, page };
}
const frame = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

/** Hover, read the footprint and the core aim, press, read the point sent, release. */
async function probe(page, x, y, press = true) {
  await page.mouse.move(x, y);
  await frame(page);
  const hover = await page.evaluate(([x, y]) => {
    const core = window.__FLAME_CORE__, rect = core.renderer.domElement.getBoundingClientRect();
    const svg = document.querySelector('.water-aim');
    const dot = svg?.querySelector('.water-aim__dot');
    const water = core.pickWater((x - rect.left) / rect.width * 2 - 1, 1 - (y - rect.top) / rect.height * 2);
    return {
      onCanvas: document.elementFromPoint(x, y) === core.renderer.domElement,
      state: svg && svg.style.display !== 'none' ? svg.dataset.state ?? null : null, surface: svg?.dataset.surface ?? null,
      dot: dot && dot.style.display !== 'none' ? [Number(dot.getAttribute('cx')) + rect.left, Number(dot.getAttribute('cy')) + rect.top] : null,
      water: water && { id: water.impact.id, aim: water.aim.id, blocked: water.blocked, flames: water.throughFlames === true, point: water.impact.point, aimPoint: water.aim.point,
        screen: window.__C170_SCREEN__(water.impact.point), aimScreen: window.__C170_SCREEN__(water.aim.point), revision: water.impact.revision },
      revision: core.surfaceRevision,
    };
  }, [x, y]);
  let sent = null;
  if (press) {
    const before = await page.evaluate(() => window.__C170_INPUTS__.length);
    await page.mouse.down(); await frame(page);
    sent = await page.evaluate((from) => window.__C170_INPUTS__.slice(from).filter((i) => i?.active).at(-1)?.point ?? null, before);
    await page.mouse.up(); await frame(page);
  }
  return { x, y, ...hover, sent };
}

function verdict(all, label) {
  // Only positions where the canvas receives the pointer; the interface covers the others.
  const rows = all.filter((r) => r.onCanvas);
  const contact = rows.filter((r) => r.water);
  // C214: on the flames the wood right under them is aimed at, away from the pointer on purpose.
  const direct = contact.filter((r) => !r.water.blocked && !r.water.flames);
  const pointerGap = direct.map((r) => Math.hypot(r.water.aimScreen[0] - r.x, r.water.aimScreen[1] - r.y));
  const dotGap = contact.filter((r) => r.dot).map((r) => Math.hypot(r.dot[0] - r.water.screen[0], r.dot[1] - r.water.screen[1]));
  const sentGap = contact.filter((r) => r.sent).map((r) => Math.hypot(...r.sent.map((v, i) => v - r.water.point[i])));
  const summary = {
    label, probes: rows.length, coveredByInterface: all.length - rows.length, contact: contact.length, blocked: contact.filter((r) => r.water.blocked).length, flames: contact.filter((r) => r.water.flames).length, none: rows.length - contact.length,
    surfaces: Object.fromEntries([...new Set(contact.map((r) => r.water.id))].map((id) => [id, contact.filter((r) => r.water.id === id).length])),
    maxPointerGapPx: +Math.max(0, ...pointerGap).toFixed(3), maxDotGapPx: +Math.max(0, ...dotGap).toFixed(3), maxSentGapM: +Math.max(0, ...sentGap).toExponential(2),
    noneShowsCross: rows.filter((r) => !r.water).every((r) => r.state === 'aucun'),
    noneSendsNothing: rows.filter((r) => !r.water).every((r) => r.sent === null),
  };
  report.series.push({ ...summary, rows: all });
  console.log(label, JSON.stringify(summary));
  return summary;
}

// Recipe framing, then zoom, pan and orbit: a 9 × 7 grid over the wood plus sky and far floor.
{
  const { context, page } = await open();
  const grid = async () => {
    const [x0, y0, x1, y1] = await page.evaluate(woodBox);
    const points = [];
    for (let i = 0; i < 9; i++) for (let j = 0; j < 7; j++) points.push([x0 + (x1 - x0) * (i + 0.5) / 9, y0 - 40 + (y1 - y0 + 60) * (j + 0.5) / 7]);
    points.push([720, 60], [1400, 300], [1400, 700]);
    return points;
  };
  const series = async (label) => { const rows = []; for (const [x, y] of await grid()) rows.push(await probe(page, x, y)); return verdict(rows, label); };
  // Footprint on a log before any water falls (the fire is still lit).
  {
    const [x0, y0, x1, y1] = await page.evaluate(woodBox);
    await page.mouse.move(x0 + (x1 - x0) * 0.3, y0 + (y1 - y0) * 0.35); await frame(page);
    await page.screenshot({ path: join(OUT, 'empreinte.png') });
  }
  const base = await series('cadrage d’entrée');
  const pose = await page.evaluate(() => window.__FLAME_CORE__.getCameraPose());
  const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const variants = {
    zoom: { ...pose, position: lerp(pose.target, pose.position, 0.7) },
    panoramique: { ...pose, position: pose.position.map((v, i) => v + [0.12, 0.05, 0][i]), target: pose.target.map((v, i) => v + [0.12, 0.05, 0][i]) },
    rotation: (() => {
      const d = pose.position.map((v, i) => v - pose.target[i]), a = 0.7, c = Math.cos(a), s = Math.sin(a);
      return { ...pose, position: [pose.target[0] + d[0] * c - d[2] * s, pose.position[1], pose.target[2] + d[0] * s + d[2] * c] };
    })(),
  };
  const results = { base };
  for (const [name, next] of Object.entries(variants)) {
    // The footprint follows a camera change without any pointer move: hover the
    // middle of the wood, move the camera, then compare the footprint with the new aim.
    const [x0, y0, x1, y1] = await page.evaluate(woodBox);
    // Upper part of the wood: the bottom bar can cover the lower part once the camera moves.
    const centre = [(x0 + x1) / 2, y0 + (y1 - y0) * 0.25];
    await page.mouse.move(centre[0] + 1, centre[1]); await page.mouse.move(...centre); await frame(page);
    const before = await page.evaluate(() => document.querySelector('.water-aim__ring')?.getAttribute('points'));
    await page.evaluate((p) => window.__FLAME_CORE__.setCameraPose(p), next); await frame(page);
    const after = await probe(page, ...centre, false);
    const ring = await page.evaluate(() => document.querySelector('.water-aim__ring')?.getAttribute('points'));
    const followGap = after.water && after.dot ? Math.hypot(after.dot[0] - after.water.screen[0], after.dot[1] - after.water.screen[1]) : null;
    results[name] = { ...await series(name), followsCamera: ring !== before && (after.water ? followGap !== null && followGap <= 1 : after.state === 'aucun'), followGapPx: followGap, followOnCanvas: after.onCanvas, followState: after.state };
  }
  // A rebuilt scene changes the revision carried by every aim.
  const revision = await page.evaluate(() => window.__FLAME_CORE__.surfaceRevision);
  await page.locator('button[aria-controls="recipes-catalogue"]').click();
  await page.getByRole('navigation', { name: 'Choisir une recette' }).getByRole('button', { name: 'Brasier', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready');
  report.revision = { before: revision, after: await page.evaluate(() => window.__FLAME_CORE__.surfaceRevision) };
  report.summary = results;
  await context.close();
}

// Negative control: the former plane aim sends a point off the wood.
{
  const { context, page } = await open('&visee=plan');
  const [x0, y0, x1, y1] = await page.evaluate(woodBox);
  const rows = [];
  for (let i = 0; i < 5; i++) {
    const x = x0 + (x1 - x0) * (i + 0.5) / 5, y = (y0 + y1) / 2;
    const row = await probe(page, x, y);
    const surface = await page.evaluate(([x, y]) => {
      const core = window.__FLAME_CORE__, rect = core.renderer.domElement.getBoundingClientRect();
      return core.pickSurface((x - rect.left) / rect.width * 2 - 1, 1 - (y - rect.top) / rect.height * 2);
    }, [x, y]);
    rows.push({ ...row, surface: surface && { id: surface.id, point: surface.point },
      offSurfaceM: surface && row.sent ? Math.hypot(...row.sent.map((v, k) => v - surface.point[k])) : null });
  }
  const gaps = rows.map((r) => r.offSurfaceM).filter((v) => v !== null);
  report.negative = { rows, footprintShown: rows.some((r) => r.state), minOffSurfaceM: +Math.min(...gaps).toFixed(3), maxOffSurfaceM: +Math.max(...gaps).toFixed(3) };
  console.log('visee=plan', JSON.stringify({ footprintShown: report.negative.footprintShown, offSurfaceM: [report.negative.minOffSurfaceM, report.negative.maxOffSurfaceM] }));
  await context.close();
}
// Recipes without wood to wet keep the former aim: no footprint, the torch flame is still doused.
{
  const { context, page } = await open('', 'torche');
  const flame = await page.evaluate(() => {
    const core = window.__FLAME_CORE__, solid = core.preset.solids[0];
    return window.__C170_SCREEN__([solid.b[0], solid.b[1] + solid.radius * 2, solid.b[2]]);
  });
  const row = await probe(page, ...flame);
  report.legacy = { preset: 'torche', surfaceAim: await page.evaluate(() => window.__FLAME_CORE__.waterAimsAtSurfaces), footprintShown: Boolean(row.state), sent: row.sent };
  console.log('torche', JSON.stringify(report.legacy));
  await context.close();
}
await browser.close();
await writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');

for (const [name, s] of Object.entries(report.summary)) {
  assert.ok(s.contact > 20, `${name} : trop peu de contacts`);
  assert.ok(s.maxPointerGapPx <= TOLERANCE_PX, `${name} : point visé à ${s.maxPointerGapPx} px du pointeur`);
  assert.ok(s.maxDotGapPx <= 1, `${name} : empreinte à ${s.maxDotGapPx} px de l’impact`);
  assert.ok(Number(s.maxSentGapM) < 1e-6, `${name} : point envoyé ≠ impact`);
  assert.ok(s.noneShowsCross && s.noneSendsNothing, `${name} : sans contact, croix et aucun versement`);
  if (name !== 'base') assert.ok(s.followsCamera, `${name} : l’empreinte ne suit pas la caméra`);
}
assert.ok(report.legacy.surfaceAim === false && !report.legacy.footprintShown && report.legacy.sent?.every(Number.isFinite), 'Torche : l’ancienne visée doit verser sans empreinte');
assert.ok(report.revision.after > report.revision.before, 'révision inchangée après reconstruction');
assert.ok(!report.negative.footprintShown && report.negative.minOffSurfaceM > 0.02, 'contre-épreuve : le plan central devrait tomber hors du bois');
console.log(`[C170] PASS, rapport ${join(OUT, 'report.json')}`);
