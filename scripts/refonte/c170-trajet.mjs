// C170.3: the path of the water in the studio, A/B. For each drawing
// (?jet=bec, ?jet=seul, ?jet=arrosoir as rollback) on Bois, a pour held on a
// log: the arc drawn is the one planned for the point sent to the core, the
// spout is on screen and away from the aim, the can of C170 only in the
// rollback. Then the pour stops cleanly on release, on window blur and on a
// recipe change. Headless Chrome, real GPU, Équilibré; one capture per drawing.
//
// Usage (server started with Portly first):
//   node scripts/refonte/c170-trajet.mjs --port 5767 [--out artifacts/refonte/C170/trajet]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values: args } = parseArgs({ options: {
  port: { type: 'string', default: '5767' },
  out: { type: 'string', default: 'artifacts/refonte/C170/trajet' },
} });
const BASE = `http://127.0.0.1:${args.port}/`;
const OUT = resolve(args.out);
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const report = { lot: 'C170.3', base: BASE, browser: browser.version(), date: new Date().toISOString(), styles: {} };
const frames = (page, n) => page.evaluate((n) => new Promise((done) => {
  let left = n; const tick = () => (--left <= 0 ? done() : requestAnimationFrame(tick)); requestAnimationFrame(tick);
}), n);

async function open(style) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    localStorage.setItem('flame-lab:render-profile:v1', 'balanced');
    window.__C1703_INPUTS__ = [];
  });
  const page = await context.newPage();
  page.setDefaultTimeout(120000);
  await page.goto(`${BASE}?preset=bois&tier=M&jet=${style}`);
  await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready');
  await page.evaluate(() => {
    const core = window.__FLAME_CORE__, set = core.setToolInput.bind(core);
    core.setToolInput = (input) => { window.__C1703_INPUTS__.push(input ? structuredClone(input) : null); return set(input); };
  });
  await page.locator('.tool-dock button', { hasText: 'Arrosoir' }).click();
  await page.keyboard.press('Escape');
  return { context, page };
}

/** A pointer position over the wood whose arc lands where aimed (same camera in every style). */
async function landingPoint(page) {
  return page.evaluate(() => {
    const core = window.__FLAME_CORE__, rect = core.renderer.domElement.getBoundingClientRect();
    const project = (p) => { const v = core.camera.position.clone().set(...p).project(core.camera); return [rect.left + (v.x + 1) / 2 * rect.width, rect.top + (1 - v.y) / 2 * rect.height]; };
    for (const t of [0.35, 0.65, 0.25, 0.75]) for (const solid of core.preset.solids) {
      const [x, y] = project(solid.a.map((a, i) => a + (solid.b[i] - a) * t + (i === 1 ? solid.radius * 0.9 : 0)));
      if (document.elementFromPoint(x, y) !== core.renderer.domElement) continue;
      const aim = core.pickWater((x - rect.left) / rect.width * 2 - 1, 1 - (y - rect.top) / rect.height * 2);
      if (aim && !aim.blocked) return [x, y];
    }
    return null;
  });
}

/** What is drawn now: the planned arc used, the spout, the can, the drops. */
const drawn = (page) => page.evaluate(() => {
  const core = window.__FLAME_CORE__, spray = core.waterSpray?.mesh;
  const sent = window.__C1703_INPUTS__.filter((i) => i?.active).at(-1)?.point ?? null;
  const pour = core.drawnPour;
  const ndc = (p) => { const v = core.camera.position.clone().set(...p).project(core.camera); return [v.x, v.y, v.z]; };
  return {
    sprayVisible: Boolean(spray?.visible),
    canVisible: Boolean(spray?.children[0]?.visible),
    spoutVisible: Boolean(spray?.children[1]?.visible),
    sent,
    plan: pour && { impact: pour.plan.impact.point, blocked: pour.plan.blocked, side: pour.plan.side, spout: pour.plan.spout,
      spoutNdc: ndc(pour.plan.spout), impactNdc: ndc(pour.plan.impact.point),
      tubeEndNdc: ndc(pour.plan.spout.map((v, i) => v + pour.plan.edge[i] * 4)), lanes: pour.lanes.ends.length,
      lanesEnded: [...pour.lanes.ends].filter((e) => e < pour.plan.flight * 1.8 - 1e-6).length },
    plans: core.pourPlans.length,
    active: window.__C1703_INPUTS__.at(-1)?.active ?? null,
  };
});

async function until(page, test, limit = 240) {
  for (let i = 0; i < limit; i += 1) { if (await test()) return i; await frames(page, 1); }
  return -1;
}

let point = null;
for (const style of ['bec', 'seul', 'arrosoir']) {
  const { context, page } = await open(style);
  point ??= await landingPoint(page);
  assert.ok(point, 'aucun point du bois où l’arc se pose');
  const result = { point };
  // Held pour: the drawn arc is the one planned for the point the core received.
  await page.mouse.move(...point); await frames(page, 2);
  await page.mouse.down(); await frames(page, 40);
  result.held = await drawn(page);
  await page.screenshot({ path: join(OUT, `${style}.png`) });
  // Release: the water fades out and stops being drawn.
  await page.mouse.up();
  result.releaseFrames = await until(page, async () => !(await drawn(page)).sprayVisible);
  // Second angle, the camera turned 70° around the fire (aim found again for this view).
  await page.evaluate(() => {
    const core = window.__FLAME_CORE__, pose = core.getCameraPose();
    const [x, y, z] = pose.position.map((v, i) => v - pose.target[i]), a = 1.22;
    core.setCameraPose({ ...pose, position: [pose.target[0] + x * Math.cos(a) + z * Math.sin(a), pose.target[1] + y, pose.target[2] - x * Math.sin(a) + z * Math.cos(a)] });
  });
  await frames(page, 30);
  const turned = await landingPoint(page);
  if (turned) {
    await page.mouse.move(...turned); await frames(page, 2);
    await page.mouse.down(); await frames(page, 40);
    const other = await drawn(page);
    result.turned = { point: turned, side: other.plan?.side ?? null, blocked: other.plan?.blocked ?? null, spoutNdc: other.plan?.spoutNdc ?? null,
      sentIsImpact: Boolean(other.plan && other.sent && other.plan.impact.every((v, i) => v === other.sent[i])) };
    await page.screenshot({ path: join(OUT, `${style}-autre-angle.png`) });
    await page.mouse.up();
    await until(page, async () => !(await drawn(page)).sprayVisible);
  }
  // Window blur while holding.
  await page.mouse.down(); await frames(page, 10);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  result.blur = { active: (await drawn(page)).active, frames: await until(page, async () => !(await drawn(page)).sprayVisible) };
  await page.mouse.up();
  // Recipe change while holding: the plans of the old scene are dropped, nothing is drawn.
  await page.mouse.down(); await frames(page, 10);
  await page.evaluate(() => {
    document.querySelector('button[aria-controls="recipes-catalogue"]').click();
  });
  await page.getByRole('navigation', { name: 'Choisir une recette' }).getByRole('button', { name: 'Brasier', exact: true }).evaluate((b) => b.click());
  await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready');
  await frames(page, 5);
  const after = await drawn(page);
  result.recipeChange = { sprayVisible: after.sprayVisible, plans: after.plans, drawnPlan: Boolean(after.plan) };
  await page.mouse.up();
  report.styles[style] = result;
  console.log(style, JSON.stringify({ held: { ...result.held, plan: result.held.plan && { side: result.held.plan.side, blocked: result.held.plan.blocked, spoutNdc: result.held.plan.spoutNdc.map((v) => +v.toFixed(3)), lanesEnded: result.held.plan.lanesEnded } },
    releaseFrames: result.releaseFrames, blur: result.blur, recipeChange: result.recipeChange }));
  await context.close();
}
await browser.close();
await writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');

for (const style of ['bec', 'seul']) {
  const { held, releaseFrames, blur, recipeChange } = report.styles[style];
  assert.ok(held.sprayVisible && held.plan && held.sent, `${style} : versement dessiné`);
  assert.deepEqual(held.plan.impact, held.sent, `${style} : l’arc dessiné finit au point reçu par le cœur`);
  assert.equal(held.plan.blocked, false);
  assert.equal(held.canVisible, false, `${style} : pas d’arrosoir au-dessus du point`);
  assert.equal(held.spoutVisible, style === 'bec', `${style} : bec`);
  const [x, y, z] = held.plan.spoutNdc, [tx, ty] = held.plan.impactNdc;
  assert.ok(Math.abs(x) <= 0.9 && Math.abs(y) <= 0.9 && z > -1 && z < 1, `${style} : départ à l’écran`);
  assert.ok(Math.hypot(x - tx, y - ty) >= 0.08, `${style} : départ hors du point visé`);
  const [ex, ey] = held.plan.tubeEndNdc;
  if (style === 'bec') assert.ok(Math.abs(ex) > 1 || Math.abs(ey) > 1, 'bec : le tube entre par un bord du cadre');
  assert.ok(held.plan.lanesEnded > held.plan.lanes * 0.8, `${style} : couloirs arrêtés au contact`);
  assert.ok(releaseFrames >= 0 && blur.active === false && blur.frames >= 0, `${style} : arrêt au relâchement et à la perte de focus`);
  assert.ok(!recipeChange.sprayVisible && !recipeChange.drawnPlan && recipeChange.plans === 0, `${style} : rien d’ancien après changement de recette`);
  const { turned } = report.styles[style];
  assert.ok(turned && turned.sentIsImpact && turned.blocked === false, `${style} : autre angle, arc posé au point reçu`);
}
{
  const { held } = report.styles.arrosoir;
  assert.ok(held.sprayVisible && held.canVisible && !held.spoutVisible && !held.plan, 'arrosoir : repli sur la pluie verticale de C170');
}
console.log(`[C170.3] PASS, rapport ${join(OUT, 'report.json')}`);
