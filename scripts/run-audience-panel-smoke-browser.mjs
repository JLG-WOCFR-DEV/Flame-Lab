#!/usr/bin/env node
/**
 * Smoke UI Création / Labo : vérifie que les labels advanced sont absents
 * en Création et présents en Labo (Look + Fluide). Pas un claim perf.
 *
 *   node scripts/run-audience-panel-smoke-browser.mjs \
 *     --url http://localhost:4180 --headless \
 *     --out validation-artifacts/audience-panel-YYYY-MM-DD
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  return process.argv[index + 1] ?? fallback;
}

const legacyUrl = new URL(arg('url', 'http://127.0.0.1:4180/legacy.html'));
if (['/', '/index.html'].includes(legacyUrl.pathname)) legacyUrl.pathname = '/legacy.html';
const baseUrl = legacyUrl.href;
const headless = process.argv.includes('--headless');
const outDir = resolve(
  arg('out', `validation-artifacts/audience-panel-${new Date().toISOString().slice(0, 10)}`),
);

const ADVANCED_LABELS = [
  'Pas de rendu (raymarch)',
  'Itérations pression',
  'Confinement de vorticité',
  'Décroissance turbulence',
];
const SIMPLE_LABELS = [
  'Intensité feu',
  'Exposition',
  'Flottabilité',
  'Densité fumée',
];

await mkdir(outDir, { recursive: true });

const browser = await chromium.launch({
  channel: 'chrome',
  headless,
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-features=TranslateUI'],
});

function visibleText(page) {
  return page.locator('.panel-shell').innerText();
}

async function openCategory(page, id) {
  await page.locator(`#panel-category-panel-tab-${id}`).click();
  await page.waitForTimeout(300);
}

async function snapshotAudience(page, audience) {
  await openCategory(page, 'look');
  const look = await visibleText(page);
  await page.screenshot({ path: join(outDir, `look-${audience}.png`) });
  await openCategory(page, 'simulation');
  const fluid = await visibleText(page);
  await page.screenshot({ path: join(outDir, `fluid-${audience}.png`) });
  const text = `${look}\n${fluid}`;
  return {
    audience,
    simpleVisible: SIMPLE_LABELS.filter((label) => text.includes(label)),
    advancedVisible: ADVANCED_LABELS.filter((label) => text.includes(label)),
  };
}

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  const ready = await page.evaluate(async () => {
    const started = performance.now();
    while (performance.now() - started < 120_000) {
      const api = window.__FLAME_LAB_TEST_API__;
      if (api) {
        try {
          const state = await api.waitUntilReady(4_000);
          if (state?.status?.phase === 'ready') return true;
        } catch {
          // keep polling
        }
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, 250));
    }
    return false;
  });
  if (!ready) throw new Error('Flame Lab n’est pas devenu ready.');

  const modeButton = page.locator('.workbench-app-bar__mode');
  const initialMode = await modeButton.getAttribute('data-mode');
  if (initialMode !== 'creation') {
    await modeButton.click();
    await page.waitForTimeout(200);
  }

  const creation = await snapshotAudience(page, 'creation');
  await modeButton.click();
  await page.waitForTimeout(250);
  const lab = await snapshotAudience(page, 'lab');

  const creationOk = creation.simpleVisible.length === SIMPLE_LABELS.length
    && creation.advancedVisible.length === 0;
  const labOk = lab.simpleVisible.length === SIMPLE_LABELS.length
    && lab.advancedVisible.length === ADVANCED_LABELS.length;
  const report = {
    ok: creationOk && labOk,
    creation,
    lab,
    creationOk,
    labOk,
  };
  await writeFile(join(outDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log('[audience-panel-smoke]', JSON.stringify(report));
  if (!report.ok) process.exitCode = 1;
} finally {
  await browser.close();
}
