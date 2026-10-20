/** Image math regression checks; optional offline browser QA of a real sheet. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { PNG } from './first-pixel-analysis.mjs';
import { indicators } from './judgment-sheet.mjs';

const z = { base: [4, 40, 20, 55], flame: [4, 10, 40, 40], smoke: [10, 0, 40, 10], background: [[0, 0, 5, 10], [50, 0, 55, 10]] };
function image() { const im = new PNG({ width: 64, height: 64 }); im.data.fill(10); return im; }
function put(im, x, y, color) { im.data.set([...color, 255], (x + y * im.width) * 4); }

await test('a uniformly grey non-black background never becomes a smoke signal', () => {
  const im = image(), before = Buffer.from(im.data), m = indicators(im, z);
  assert.equal(m.smoke.rawGray, 300); assert.equal(m.smoke.count, 0);
  assert.equal(m.blue.count, 0); assert.equal(m.tip.meanGradient, null);
  assert.deepEqual(im.data, before);
});
await test('the blue fraction uses the full fixed base area and excludes warm/neutral pixels', () => {
  const im = image(); put(im, 5, 45, [0, 0, 60]); put(im, 6, 45, [120, 70, 20]); put(im, 7, 45, [60, 60, 60]);
  const m = indicators(im, z); assert.equal(m.blue.count, 1); assert.equal(m.blue.pixels, 240); assert.equal(m.blue.fraction, 1 / 240);
});
await test('a known upper colour edge has the analytic linear-sRGB luminance gradient', () => {
  const im = image();
  for (let y = 20; y < 40; y++) for (let x = 20; x < 30; x++) put(im, x, y, [120, 60, 0]);
  const linear = (c) => c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4;
  const expected = (0.2126 * linear(120) + 0.7152 * linear(60) - linear(10)) / 2;
  const m = indicators(im, z); assert.equal(m.tip.samples, 10); assert.equal(m.tip.top, 20);
  assert.ok(Math.abs(m.tip.meanGradient - expected) < 1e-12);
});
await test('dim warm pixels touching the viewport reject a complete-tip measurement', () => {
  const im = image(); put(im, 10, 0, [30, 15, 10]);
  const m = indicators(im, { ...z, flame: [4, 0, 40, 40] });
  assert.equal(m.tip.clipped, true); assert.equal(m.tip.meanGradient, null); assert.equal(m.smoke.aboveFlameMeasurable, false);
});
await test('neutral contrast counts have documented threshold sensitivity', () => {
  const im = image();
  for (let y = 1; y < 6; y++) for (let x = 15; x < 20; x++) put(im, x, y, [14, 14, 14]);
  const m = indicators(im, z); assert.equal(m.smoke.count, 25);
  assert.deepEqual(m.smoke.sensitivity.map((s) => s.count), [25, 25, 0]);
});

if (process.argv[2] === '--sheet') {
  const { chromium } = await import('playwright');
  const root = resolve(import.meta.dirname, '../..');
  const out = resolve(root, process.argv[3] ?? 'artifacts/refonte/C23');
  const qa = join(out, 'qa'); await mkdir(qa, { recursive: true });
  const report = JSON.parse(await readFile(join(out, 'capture-manifest.json'), 'utf8'));
  assert.equal(report.complete, true); assert.equal(report.sourceUnchanged, true);
  assert.equal(report.runs.length, 4);
  for (const run of report.runs) {
    assert.deepEqual(run.stills.map((s) => s.target), [4, 8, 12]);
    assert.equal(run.sequence.length, 21);
    assert.ok(run.visibility.every((s) => s.state === 'visible'));
    for (const [i, frame] of run.sequence.entries()) {
      assert.ok(Math.abs(frame.target - (8 + i / 10)) < 1e-8);
      assert.ok(Math.abs(frame.simulationTime - frame.target) < 1 / 30 + 1e-7);
    }
    for (const s of [...run.stills, ...run.sequence]) {
      const bytes = await readFile(join(out, s.file));
      assert.equal(createHash('sha256').update(bytes).digest('hex'), s.sha256);
      const im = PNG.sync.read(bytes); assert.equal(im.width, 1280); assert.equal(im.height, 900);
    }
  }
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  const result = { checkedAt: new Date().toISOString(), errors: [], externalRequests: [], files: [], screenshots: [] };
  page.on('pageerror', (e) => result.errors.push(e.message));
  page.on('request', (r) => { if (/^https?:/.test(r.url())) result.externalRequests.push(r.url()); });
  try {
    await page.goto(pathToFileURL(join(out, 'planche.html')).href);
    await page.locator('img').evaluateAll((images) => { for (const im of images) im.loading = 'eager'; });
    await page.locator('img').evaluateAll((images) => Promise.all(images.map((im) => im.decode())));
    const images = await page.locator('img').evaluateAll((images) => images.map((im) => ({ src: im.getAttribute('src'), width: im.naturalWidth, height: im.naturalHeight })));
    assert.equal(images.length, 34);
    assert.ok(images.every((im) => im.width > 0 && im.height > 0 && !/^(?:[a-z]+:|\/)/i.test(im.src)));
    for (const href of await page.locator('a[href]').evaluateAll((links) => links.map((a) => a.href))) {
      const url = new URL(href);
      if (url.hash) assert.equal(await page.locator(url.hash).count(), 1);
      else { await stat(fileURLToPath(url)); result.files.push(fileURLToPath(url)); }
    }
    for (const section of ['top', 'bougie', 'bois', 'torche']) {
      if (section !== 'top') await page.locator(`#${section}`).scrollIntoViewIfNeeded();
      const file = `${section}-desktop.png`; await page.screenshot({ path: join(qa, file) }); result.screenshots.push(file);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: join(qa, 'mobile.png') });
    result.images = images; result.screenshots.push('mobile.png');
    assert.equal(result.errors.length, 0); assert.equal(result.externalRequests.length, 0);
    result.pass = true;
    console.log('[C23] PASS : 96 captures vérifiées, 34 images HTML décodées, liens locaux, aucun appel réseau, desktop/mobile sans débordement.');
  } finally { await browser.close(); await writeFile(join(qa, 'report.json'), JSON.stringify(result, null, 2) + '\n'); }
}
