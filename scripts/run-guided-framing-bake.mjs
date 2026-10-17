import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { chromium } from 'playwright';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';
const out = resolve(process.env.FLAME_QA_OUTPUT ?? 'artifacts/plan-codex-2026-10-16/3.1/guided-height/bake');
await mkdir(out, { recursive: true });
const report = { source: await fingerprintRuntimeSource(process.cwd()), cases: [], errors: [] }; let browser;
async function receive(value, prefix) {
  if (!value || typeof value !== 'object') return;
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === 'string' && ['beforeImage', 'afterImage', 'archive', 'gzip'].includes(k)) {
      const file = prefix + '-' + k + ({ archive: '.zip', gzip: '.raw.gz' }[k] ?? '.png'), bytes = Buffer.from(v, 'base64');
      await writeFile(join(out, file), bytes); value[k] = { file, bytes: bytes.length, sha256: sha256(bytes) };
    } else if (v && typeof v === 'object') await receive(v, prefix + '-' + k);
  }
}
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false });
  for (const kind of ['bois', 'nappe']) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 }); page.setDefaultTimeout(300000);
    page.on('pageerror', e => report.errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()); });
    await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=safe');
    await page.waitForFunction(() => window.flameCampaign);
    const result = await page.evaluate(async kind => {
      const c = window.flameCampaign;
      try { await c.engine.prepareInteractiveMaterials(); return await (await import('/scripts/fixtures/guided-framing-bake-probes.mjs')).probeGuidedFramingBake(c, kind); }
      finally { c.engine.dispose(); await c.engine.waitForPendingGpuTiming(5000); c.runtime.device.destroy(); }
    }, kind);
    await receive(result, kind); report.cases.push(result); await page.close(); console.log('[guided-framing-bake]', kind, 'PASS');
  }
  report.sourceAfter = await fingerprintRuntimeSource(process.cwd()); assert.equal(report.sourceAfter.value, report.source.value);
  assert.deepEqual(report.errors, []); report.result = 'PASS';
} catch (error) { report.result = 'FAIL'; report.failure = error.stack ?? String(error); process.exitCode = 1; }
finally { await browser?.close(); await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n'); }
console.log(JSON.stringify({ result: report.result, cases: report.cases.length, failure: report.failure, out }));
