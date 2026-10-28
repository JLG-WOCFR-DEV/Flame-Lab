// Banc réel, Chrome visible : un clic sur « Réinitialiser » pendant une capture.
// Témoin : un clic scripté (non fiable) atteint le banc et reproduit la garde
// « Horloge non déterministe … → 0,0167 » de C50, C56 et C57. Clic réel
// (entrée CDP, comme une souris ou un clavier humain) : absorbé, capture intacte.
// APP_URL vise un serveur Portly du build de production. Aucune mesure GPU.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installClock } from '../../../scripts/recipes/capture.mjs';

const base = process.env.APP_URL ?? 'http://127.0.0.1:5379/';
const engines = (process.env.ENGINES ?? 'tsl,wasm').split(',');
const browser = await chromium.launch({ channel: 'chrome', headless: false,
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-size=1280,900'] });
const results = [];
try {
  for (const engine of engines) {
    for (const input of ['scripted', 'trusted']) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const url = new URL(`core.html?preset=bois&tier=S${engine === 'wasm' ? '&engine=wasm' : ''}`, base);
      await page.goto(url.href);
      await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning, null, { timeout: 120000 });
      const instantiated = await page.evaluate(() => window.__FLAME_CORE__.engineId);
      assert.equal(instantiated, engine);
      const camera = await page.evaluate(() => window.__FLAME_CORE__.getCameraPose());
      await page.evaluate(installClock, { camera });
      const advance = page.evaluate(() => window.__RECIPES__.advance(4).then((end) => ({ end }), (error) => ({ error: error.message })));
      await page.waitForFunction(() => window.__RECIPES__.simulationTime >= 1, null, { timeout: 60000 });
      const button = page.getByRole('button', { name: 'Réinitialiser' });
      if (input === 'trusted') await button.click();
      else await button.evaluate((element) => element.click());
      const outcome = await advance;
      const row = { engine, input, ...outcome, inputs: await page.evaluate(() => window.__RECIPES__.inputs) };
      results.push(row);
      console.log(JSON.stringify(row));
      await page.close();
    }
  }
} finally { await browser.close(); }

for (const engine of engines) {
  const scripted = results.find((r) => r.engine === engine && r.input === 'scripted');
  const trusted = results.find((r) => r.engine === engine && r.input === 'trusted');
  assert.match(scripted.error ?? '', /Horloge non déterministe : [\d.]+ → 0\.0166\d* \(appels de reconstruction : resetSimulation ×1 ; entrées bloquées : 0\)/,
    `${engine} : le témoin doit reproduire la signature des incidents.`);
  assert.equal(trusted.error, undefined, `${engine} : le clic réel doit être absorbé.`);
  assert.equal(trusted.end.steps, 240);
  assert.ok(trusted.end.blockedInputs >= 1);
  assert.ok(trusted.inputs.some((e) => e.type === 'click' && e.target === 'Réinitialiser' && e.active));
}
console.log(`[repro] ${engines.join(', ')} : témoin reproduit, clic réel absorbé.`);
