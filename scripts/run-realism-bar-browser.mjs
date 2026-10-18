#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const out = resolve('artifacts/plan-codex-2026-10-16/1.4');
await mkdir(out, { recursive: true });
const report = { method: 'available-realism-bar-saved-request-v1', cases: [], errors: [], performanceBaseline: false };
let browser, page;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false });
  page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(120_000);
  page.on('pageerror', error => report.errors.push(error.message));
  const ready = () => page.waitForFunction(() => {
    const state = window.__FLAME_LAB_TEST_API__?.getState();
    return state?.status.phase === 'ready' && !state.sceneBusy;
  });
  const command = async label => {
    await page.getByRole('button', { name: /Ouvrir la palette de commandes/ }).click();
    await page.getByRole('searchbox', { name: 'Rechercher une commande' }).fill(label);
    await page.getByRole('option').filter({ hasText: label }).click();
  };
  const savedRequest = () => page.evaluate(async () => {
    const { sceneAssetStore } = await import('/src/scene/SceneAssetStore.ts');
    const { DEFAULT_VOLUME_CONTROLS } = await import('/src/components/volumeControlConfig.ts');
    return sceneAssetStore.loadAutosave(DEFAULT_VOLUME_CONTROLS)?.realism;
  });
  await page.goto('http://127.0.0.1:5199/legacy.html?quality=safe', { waitUntil: 'domcontentloaded' }); await ready();
  const badge = page.locator('.workbench-app-bar__realism-badge');
  assert.equal((await badge.textContent()).trim(), 'Visuel');
  assert.equal(await page.locator('.workbench-app-bar__realism-select select').count(), 0);
  assert.doesNotMatch(await page.locator('.workbench-app-bar').textContent(), /Indisponible/);
  await badge.focus(); await page.screenshot({ path: join(out, 'available-visual.png') });
  for (const [label, id] of [['Matériau', 'surface-causal-v1'], ['Réactif', 'reactive-volume-v1']]) {
    await command(`Réalisme · ${label}`);
    await page.waitForFunction(value => document.querySelector('.panel-realism-notice')?.textContent.includes(`Demandé : ${value}`), label);
    assert.match(await page.locator('.panel-realism-notice').textContent(), /Actif : Visuel/);
    await command('Sauvegarder dans Flame Lab');
    await page.waitForFunction(async expected => {
      const { sceneAssetStore } = await import('/src/scene/SceneAssetStore.ts');
      const { DEFAULT_VOLUME_CONTROLS } = await import('/src/components/volumeControlConfig.ts');
      return sceneAssetStore.loadAutosave(DEFAULT_VOLUME_CONTROLS)?.realism.requested === expected
        && !window.__FLAME_LAB_TEST_API__.getState().sceneBusy;
    }, id);
    assert.deepEqual(await savedRequest(), { requested: id, modelVersion: id });
    await page.reload(); await ready();
    await command('Restaurer la sauvegarde locale');
    await page.waitForFunction(value => document.querySelector('.panel-realism-notice')?.textContent.includes(`Demandé : ${value}`), label);
    await ready();
    const notice = (await page.locator('.panel-realism-notice').textContent()).trim();
    assert.match(notice, /Actif : Visuel/);
    assert.equal((await badge.textContent()).trim(), 'Visuel');
    assert.doesNotMatch(await page.locator('.workbench-app-bar').textContent(), /Indisponible/);
    await page.screenshot({ path: join(out, `restored-${id}.png`) });
    report.cases.push({ label, saved: await savedRequest(), notice });
  }
  assert.deepEqual(report.errors, []); report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL'; report.failure = error.stack ?? String(error); process.exitCode = 1;
  await page?.screenshot({ path: join(out, 'failure.png') }).catch(() => {});
} finally {
  await browser?.close();
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({ result: report.result, cases: report.cases, failure: report.failure, out }));
