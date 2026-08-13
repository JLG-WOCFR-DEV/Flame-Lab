#!/usr/bin/env node
/**
 * Offline speed-tracking breakdown for campaign JSON files.
 *
 * Usage:
 *   node --experimental-strip-types scripts/analyze-rigid-motion-tracking.mjs <dir-or-file>
 */
import { readdir, readFile, writeFile, stat } from 'node:fs/promises';
import { join, resolve, basename } from 'node:path';
import { analyzeRigidMotionCampaignTracking } from '../src/volume/rigidMotionTrackingDiagnostics.ts';

const target = resolve(process.argv[2] ?? 'validation-artifacts');

async function collectCampaignFiles(path) {
  const info = await stat(path);
  if (info.isFile()) return path.endsWith('.json') ? [path] : [];
  const names = await readdir(path);
  return names
    .filter((name) => name.startsWith('campaign-') && name.endsWith('.json'))
    .map((name) => join(path, name))
    .sort();
}

const files = await collectCampaignFiles(target);
if (files.length === 0) {
  console.error(`Aucun campaign-*.json dans ${target}`);
  process.exit(1);
}

const reports = [];
for (const file of files) {
  const data = JSON.parse(await readFile(file, 'utf8'));
  if (data.method !== 'scripted-relative-wall-trajectory-campaign-v1') continue;
  const diagnostic = analyzeRigidMotionCampaignTracking(data);
  reports.push({ file: basename(file), diagnostic });
  console.log(`\n# ${basename(file)}`);
  console.log(
    `quality=${diagnostic.quality} preset=${diagnostic.preset} profile=${diagnostic.runtimeProfile}`,
  );
  console.log(
    `threshold=${diagnostic.threshold} activeP95=${diagnostic.activeErrorP95.toFixed(3)} `
    + `activeMax=${diagnostic.activeErrorMax.toFixed(3)} compoundHigh=${diagnostic.summary.compoundHighError}`,
  );
  console.table(diagnostic.samples.map((row) => ({
    i: row.index,
    phase: Number(row.phase.toFixed(3)),
    linExp: Number(row.expectedLinearSpeed.toFixed(3)),
    linErr: Number(row.linearRelativeError.toFixed(3)),
    lin: row.linearClass,
    angExp: Number(row.expectedAngularSpeed.toFixed(3)),
    angErr: Number(row.angularRelativeError.toFixed(3)),
    ang: row.angularClass,
    compound: row.compoundMotion,
  })));
  if (diagnostic.summary.compoundHighError) {
    console.log(`note: ${diagnostic.interpretation.hypothesisCompoundSafeNoise}`);
  }
}

const outDir = (await stat(target)).isDirectory() ? target : resolve(target, '..');
const outPath = join(outDir, 'tracking-analysis.json');
await writeFile(outPath, `${JSON.stringify({
  schemaVersion: 1,
  method: 'rigid-motion-tracking-analysis-bundle-v1',
  generatedAt: new Date().toISOString(),
  source: target,
  reports,
}, null, 2)}\n`);
console.log(`\nWrote ${outPath}`);
