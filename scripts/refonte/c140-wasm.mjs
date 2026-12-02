// Serve both bindings from memory through Playwright routing. No listener or Vite instance.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';

const reference = process.argv[2];
assert.ok(reference, 'Fournir le répertoire wasm-bindgen du témoin f2ec0ef.');
const release = await acquireCampaignLock('C140 comparaison wasm');
let browser;
try {
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
  });
  const runs = [];
  for (const path of [reference, 'target/flame/wasm-pkg']) {
    const page = await browser.newPage();
    await page.route('https://c140.test/**', async (route) => {
      const name = new URL(route.request().url()).pathname.slice(1);
      if (name === '')
        return route.fulfill({ contentType: 'text/html', body: '<canvas width="32" height="32"></canvas>' });
      if (!['flame_wasm.js', 'flame_wasm_bg.wasm'].includes(name)) return route.abort();
      await route.fulfill({
        contentType: name.endsWith('wasm') ? 'application/wasm' : 'text/javascript',
        path: resolve(path, name),
      });
    });
    try {
      await page.goto('https://c140.test/');
      runs.push(
        await page.evaluate(async () => {
          const { default: init, create_engine } = await import('/flame_wasm.js');
          await init({ module_or_path: '/flame_wasm_bg.wasm' });
          const core = await create_engine(document.querySelector('canvas'), 'brasier', 'S');
          try {
            core.reset();
            const settings = JSON.parse(core.settings());
            let refused = false;
            try {
              core.set_simulation_params(JSON.stringify({ combustion: { oxygenDemand: 1 } }));
            } catch {
              refused = true;
            }
            const steps = [];
            for (let n = 1; n <= 12; n++) {
              core.step();
              if ([1, 4, 12].includes(n)) {
                const data = await core.read_scalars();
                if (!data.some((v) => v !== 0)) throw Error('Champ témoin vide');
                const hash = await crypto.subtle.digest('SHA-256', data);
                steps.push({
                  n,
                  bytes: data.byteLength,
                  sha256: Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join(''),
                });
              }
            }
            return { steps, refused, dispatches: core.dispatches(), settings };
          } finally {
            core.dispose();
            core.free();
          }
        }),
      );
    } finally {
      await page.close();
    }
  }
  writeFileSync('artifacts/refonte/C140/wasm-fields.json', JSON.stringify(runs, null, 2) + '\n');
  assert.ok(runs[0].refused && !('oxygenDemand' in runs[0].settings.combustion));
  assert.deepEqual(runs[1], runs[0]);
  console.log('Brasier S : réglages, refus O₂, dispatches et 3 champs RGBA16F identiques au témoin.');
} finally {
  await browser?.close();
  release();
}
