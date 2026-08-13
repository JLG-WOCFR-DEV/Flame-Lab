#!/usr/bin/env node
/**
 * Summarize downloaded rigid-motion campaign JSON files in a directory.
 * Usage: node scripts/summarize-rigid-motion-artifacts.mjs validation-artifacts/macos-m4-…
 */
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const targetDir = resolve(process.argv[2] ?? 'validation-artifacts');

const files = (await readdir(targetDir)).filter((name) => name.endsWith('.json')).sort();
if (files.length === 0) {
  console.error(`Aucun JSON dans ${targetDir}`);
  process.exit(1);
}

const rows = [];
for (const name of files) {
  const raw = await readFile(join(targetDir, name), 'utf8');
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    console.warn(`skip invalid JSON: ${name}`);
    continue;
  }
  if (data.method === 'scripted-relative-wall-trajectory-campaign-v1') {
    rows.push({
      file: name,
      kind: 'campaign',
      quality: data.quality,
      preset: data.options?.preset,
      outcome: data.outcome,
      penMax: data.summary?.relativePenetrationRatio?.maximum,
      smokeMax: data.summary?.smokeInsideSolidRatio?.maximum,
      divLInf: data.summary?.interfaceDivergenceLInf?.maximum,
      trackP95: data.summary?.linearSpeedTrackingError?.p95,
      samples: data.samples?.length,
    });
  } else if (data.method === 'scripted-relative-wall-trajectory-campaign-matrix-v1') {
    rows.push({
      file: name,
      kind: 'matrix',
      quality: data.quality,
      preset: data.presets?.join('+'),
      outcome: data.summary?.worstOutcome,
      go: data.summary?.goCount,
      conditional: data.summary?.conditionalGoCount,
      nogo: data.summary?.noGoCount,
    });
  } else if (data.capabilities || data.userAgent) {
    rows.push({
      file: name,
      kind: 'environment',
      quality: data.quality,
      ua: typeof data.userAgent === 'string' ? data.userAgent.slice(0, 48) : undefined,
    });
  }
}

if (rows.length === 0) {
  console.error('Aucun rapport de campagne/matrice/environnement reconnu.');
  process.exit(1);
}

console.log(`# Rigid-motion artifacts — ${targetDir}\n`);
console.table(rows);
const campaigns = rows.filter((row) => row.kind === 'campaign');
const worst = campaigns.find((row) => row.outcome === 'no-go')
  ?? campaigns.find((row) => row.outcome === 'conditional-go')
  ?? campaigns[0];
if (worst) {
  console.log(`Worst campaign sample: ${worst.file} → ${worst.outcome}`);
}
