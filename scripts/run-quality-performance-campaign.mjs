#!/usr/bin/env node
/** Sequential only: Safe 5× first, then the existing 8×2 protocol, five runs/cell. */
import { spawnSync } from 'node:child_process';
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { INTERACTION_BASELINE_SCENARIOS, INTERACTION_BASELINE_QUALITIES } from './interaction-performance-baseline.mjs';
import { verifyCurrentDesktopBuild } from './build-provenance/preflight.mjs';
const root = process.cwd();
const build = await verifyCurrentDesktopBuild(root);
const out = `artifacts/quality-2026-09-19/performance-${build.identity.buildId.slice(0,16)}.json`;
await mkdir('artifacts/quality-2026-09-19', { recursive: true });
const results = [];
const resume = process.argv.includes('--resume');
const buildDirectory = `${build.identity.buildId.slice(0,16)}-${build.outputs.value.slice(0,16)}`;
let consecutiveMissingRuns = 0;
function reportPath(script, args) {
  const value = (key) => args[args.indexOf(key)+1];
  if (!args.includes('--repetition')) return null;
  const base = script.includes('vfx-campaign') ? 'interaction-vfx-campaign' : 'interaction-performance-baseline';
  const scenario = base === 'interaction-vfx-campaign' ? '' : `${value('--scenario')}/`;
  return `validation-artifacts/${base}/v3/${buildDirectory}/${scenario}${value('--quality')}/run-${value('--repetition')}.json`;
}
async function existingReport(path) {
  if (!path) return null;
  try {
    const report = JSON.parse(await readFile(path,'utf8'));
    if (report.source?.build?.identity?.buildId !== build.identity.buildId
      || report.source?.build?.outputsSha256 !== build.outputs.value) throw new Error(`Wrong build in ${path}`);
    return report;
  } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
async function run(script, args) {
  console.log(`[quality-campaign] ${script} ${args.join(' ')}`);
  const path = reportPath(script,args);
  const existing = resume ? await existingReport(path) : null;
  if (existing) {
    // Never rerun an observed NO-GO merely to replace it with a passing sample.
    results.push({script,args,exitCode:existing.outcome?.status === 'pass' ? 0 : 1,reused:true,path});
    await writeFile(out, JSON.stringify({ build: build.identity, results }, null, 2));
    console.log(`[quality-campaign] kept existing measured window: ${path}`);
    return;
  }
  const result = spawnSync(process.execPath, [script, ...args], { cwd: root, stdio: 'inherit', timeout: 15*60*1000 });
  results.push({ script, args, exitCode: result.status, error: result.error?.message ?? null });
  await writeFile(out, JSON.stringify({ build: build.identity, results }, null, 2));
  // A failed budget is retained as NO-GO. A killed/hung process stops the campaign.
  if (result.error || result.signal) throw new Error(`Campaign interrupted: ${result.error?.message ?? result.signal}`);
  if (path) {
    const recorded = await existingReport(path);
    consecutiveMissingRuns = recorded ? 0 : consecutiveMissingRuns + 1;
    if (consecutiveMissingRuns >= 3) throw new Error('Three consecutive runs produced no report; stop and diagnose the launch/runtime environment before resuming.');
  }
}
for (let i=1; i<=5; i++) await run('scripts/run-interaction-vfx-campaign-electron.mjs', ['--quality','safe','--repetition',String(i)]);
await run('scripts/run-interaction-vfx-campaign-electron.mjs', ['--quality','safe','--aggregate']);
if (!process.argv.includes('--safe-only')) {
  for (const scenario of Object.keys(INTERACTION_BASELINE_SCENARIOS)) {
    for (const quality of INTERACTION_BASELINE_QUALITIES) {
      for (let i=1; i<=5; i++) await run('scripts/run-interaction-performance-baseline-electron.mjs', ['--scenario',scenario,'--quality',quality,'--repetition',String(i)]);
      await run('scripts/run-interaction-performance-baseline-electron.mjs', ['--scenario',scenario,'--quality',quality,'--aggregate']);
    }
  }
  await run('scripts/run-interaction-performance-baseline-electron.mjs', ['--matrix']);
}
process.exitCode = results.every((r) => r.exitCode === 0) ? 0 : 1;
