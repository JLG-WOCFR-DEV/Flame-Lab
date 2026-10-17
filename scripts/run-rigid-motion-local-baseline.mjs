#!/usr/bin/env node
/**
 * Freeze a local macOS baseline: Safe + Balanced smoke matrices (lite profile).
 *
 * Usage:
 *   node scripts/run-rigid-motion-local-baseline.mjs --url http://127.0.0.1:4180
 *
 * Writes under validation-artifacts/macos-m4-local-baseline-<stamp>/
 * Does NOT claim Windows/NVIDIA gate completion.
 */
import { mkdir, writeFile, cp, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  return process.argv[index + 1] ?? fallback;
}

const legacyUrl = new URL(arg('url', 'http://127.0.0.1:4180/legacy.html'));
if (['/', '/index.html'].includes(legacyUrl.pathname)) legacyUrl.pathname = '/legacy.html';
const baseUrl = legacyUrl.href;
const samples = arg('samples', '5');
const warmup = arg('warmup', '1');
const stamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
const root = resolve(
  arg('out', `validation-artifacts/macos-m4-local-baseline-${stamp.slice(0, 10)}`),
);

await mkdir(root, { recursive: true });

function run(cmd, args) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(cmd, args, { stdio: 'inherit', shell: false });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0 || code === 2) resolvePromise(code); // 2 = no-go worst, still artifacts
      else reject(new Error(`${cmd} ${args.join(' ')} exited ${code}`));
    });
  });
}

const qualities = ['safe', 'balanced'];
const results = [];

for (const quality of qualities) {
  const out = join(root, quality);
  await mkdir(out, { recursive: true });
  console.log(`\n=== baseline matrix quality=${quality} ===`);
  const code = await run(process.execPath, [
    'scripts/run-rigid-motion-campaign-browser.mjs',
    '--url', baseUrl,
    '--matrix', 'smoke',
    '--quality', quality,
    '--profile', 'lite',
    '--samples', samples,
    '--warmup', warmup,
    '--out', out,
  ]);
  results.push({ quality, exitCode: code, out });
  await run(process.execPath, [
    'scripts/analyze-rigid-motion-artifacts.mjs',
    out,
  ]);
  await run(process.execPath, [
    '--disable-warning=ExperimentalWarning',
    '--experimental-strip-types',
    'scripts/analyze-rigid-motion-tracking.mjs',
    out,
  ]);
}

const summary = {
  schemaVersion: 1,
  method: 'macos-m4-local-rigid-motion-baseline-v1',
  generatedAt: new Date().toISOString(),
  applicationNote:
    'Local Apple Silicon / Chrome smoke freeze. Does not replace Windows 11 NVIDIA gate.',
  productRoles: {
    interactive: 'safe',
    validation: 'balanced',
    campaignRuntimeProfile: 'lite',
    liteMethod: 'campaign-lite-safe-render-pressure-v2',
    safeThresholdPolicy: 'quality-aware-safe-perf-headroom-macos-metal-v1',
    balancedThresholdPolicy: 'calibrated-relative-wall-thresholds-macos-metal-v1',
  },
  url: baseUrl,
  results,
};

await writeFile(join(root, 'BASELINE.json'), `${JSON.stringify(summary, null, 2)}\n`);

const lines = [
  '# macOS local rigid-motion baseline',
  '',
  `Generated: ${summary.generatedAt}`,
  '',
  '## Product roles',
  '',
  '- **Safe** = interactive / agent smoke (~60 Hz target)',
  '- **Balanced** = wall-physics validation (Metal calibrated thresholds)',
  '- **lite** runtime = Jacobi 6 + emission off + Safe render caps',
  '',
  '## Results',
  '',
];
for (const item of results) {
  lines.push(`- \`${item.quality}/\` exit=${item.exitCode}`);
}
lines.push('');
lines.push('## Gate status');
lines.push('');
lines.push('- macOS Metal Chrome smoke: frozen in this directory');
lines.push('- Windows 11 / NVIDIA gate: **not executed**');
lines.push('');
await writeFile(join(root, 'BASELINE.md'), `${lines.join('\n')}\n`);

// Pointer for docs
const pointer = {
  latestLocalBaseline: root,
  generatedAt: summary.generatedAt,
};
await writeFile(
  resolve('validation-artifacts/LATEST_MACOS_BASELINE.json'),
  `${JSON.stringify(pointer, null, 2)}\n`,
);

console.log(`\n[baseline] wrote ${join(root, 'BASELINE.json')}`);
console.log(`[baseline] pointer validation-artifacts/LATEST_MACOS_BASELINE.json`);
const worst = results.some((item) => item.exitCode === 1) ? 1 : results.some((item) => item.exitCode === 2) ? 2 : 0;
process.exit(worst);
