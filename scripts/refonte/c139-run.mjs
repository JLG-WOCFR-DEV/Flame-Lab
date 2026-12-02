import { c126Cases } from './c139-c126.mjs';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { waitForCampaignLock } from './render-budget-analysis.mjs';

const root = resolve(import.meta.dirname, '../../artifacts/refonte/C139');
switch (process.argv[2]) {
  case '--oracle':
    await import('./c139-oracle.mjs');
    break;
  case '--capture':
    await import('./c139-capture.mjs');
    break;
  case '--c126':
  case '--metal': {
    const archived = process.argv[2] === '--c126';
    const source = process.argv[3] ?? 'artifacts/refonte/C126/parite';
    if (archived) c126Cases(source, false);
    const release = await waitForCampaignLock(() => acquireCampaignLock('C139 WGSL sur Metal'), {
      timeoutMs: 1800000,
      pollMs: 2000,
    });
    try {
      const child = spawn(
        process.execPath,
        [
          'scripts/rust/cargo.mjs',
          'test',
          '-p',
          'flame-core',
          '--test',
          'heat_haze_gpu',
          '--',
          '--include-ignored',
          '--test-threads=1',
          ...(archived ? ['c126_parity_cases'] : ['--skip', 'c126_parity_cases']),
        ],
        { stdio: 'inherit', env: { ...process.env, FLAME_GPU_LOCK_HELD: '1' } },
      );
      const status = await new Promise((ok, fail) => {
        child.on('error', fail);
        child.on('exit', ok);
      });
      assert.equal(status, 0);
    } finally {
      release();
    }
    if (archived) c126Cases(source, true);
    break;
  }
  case '--wasm': {
    process.env.FLAME_LOT = 'C139';
    process.env.FLAME_HEADED = '0';
    const { captureCampaign, hash } = await import('../recipes/capture.mjs');
    const run = await captureCampaign({
      out: resolve(root, 'wasm'),
      ids: ['bois'],
      rounds: 1,
      port: 5339,
      engine: 'wasm',
      times: [0.5],
    });
    const result = {
      complete: run.complete,
      image: run.runs[0].frames[0].sha256,
      background: run.runs[0].background.sha256,
      binding: hash(readFileSync('target/flame/wasm-pkg/flame_wasm.js')),
      binary: hash(readFileSync('target/flame/wasm-pkg/flame_wasm_bg.wasm')),
    };
    writeFileSync(resolve(root, 'wasm-comparison.json'), JSON.stringify(result, null, 2) + '\n');
    assert.ok(result.complete);
    assert.equal(result.binding, 'a46bff2f404edaca7d532df4274ce24d171655d00485fd24344b69755306f216');
    assert.equal(result.background, '62951a64d5680bbca29a21cde9e00866941971200feeda56a8ff8c50d5460f12');
    assert.equal(result.image, '9c1b5b2aeeac4e0cfe1464c5ee8cc0aa7c320e9c89fc08d412cacc4a148a6430');
    console.log(result);
    break;
  }
  case undefined:
    await import('./c139-compare.mjs');
    break;
  default:
    throw Error('Options : --oracle, --capture, --metal, --c126, --wasm ou aucune (comparaison).');
}
