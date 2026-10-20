#!/usr/bin/env node
/** Diagnose the out-of-scope C9 assertion on both immutable C32 builds. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';
const root = resolve(import.meta.dirname, '../..');
const out = resolve(root, 'artifacts/refonte/C32');
const command = (args) => execFileSync('portly', args, { cwd: root, encoding: 'utf8' });
const release = await acquireCampaignLock('C32 — preuve du blocage app:studio');
const results = [];
try {
  for (const variant of ['before', 'after']) {
    command(['update-server', 'Flame Core C32/production', '--command', `C32_VARIANT=${variant} node scripts/refonte/serve-startup.mjs`, '--json']);
    command(['restart', 'Flame Core C32/production', '--json']);
    for (let i = 0; i < 100; i++) {
      try { if ((await fetch('http://localhost:5232/')).ok) break; } catch { /* Portly starting. */ }
      await new Promise((done) => setTimeout(done, 100));
    }
    const browser = await chromium.launch({ channel: 'chrome', headless: false });
    try {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1,
        reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] });
      const page = await context.newPage();
      page.setDefaultTimeout(120000);
      await page.goto('http://localhost:5232/?preset=bois&tier=S');
      await page.bringToFront();
      await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready');
      await page.getByRole('button', { name: 'Partager', exact: true }).click();
      await page.waitForFunction(() => document.querySelector('.action-notice')?.textContent.includes('Lien de scène copié.'));
      const result = { variant, browser: browser.version(), status: await page.locator('.action-notice').textContent(),
        exactMatches: await page.getByText('Lien de scène copié.', { exact: true }).count(),
        copied: (await page.evaluate(() => navigator.clipboard.readText())).includes('#flame-core-v1=') };
      await page.screenshot({ path: resolve(out, `${variant}-status.png`) });
      results.push(result);
      assert.equal(result.exactMatches, 0);
      assert.equal(result.copied, true);
      console.log(JSON.stringify(result));
    } finally { await browser.close(); }
  }
} finally { release(); await writeFile(resolve(out, 'blocked-status.json'), JSON.stringify(results, null, 2) + '\n'); }
