#!/usr/bin/env node
/**
 * Agent-oriented analysis of rigid-motion campaign artifact directories.
 *
 * Usage:
 *   node scripts/analyze-rigid-motion-artifacts.mjs validation-artifacts/macos-m4-smoke-…
 *   npm run rigid-motion-campaign:analyze -- validation-artifacts/macos-m4-smoke-…
 *
 * Writes agent-analysis.json next to the input (unless --stdout-only).
 * Prints a compact markdown brief for coding agents.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve, basename } from 'node:path';

const args = process.argv.slice(2).filter((arg) => arg !== '--');
const stdoutOnly = args.includes('--stdout-only');
const targetDir = resolve(args.find((arg) => !arg.startsWith('--')) ?? 'validation-artifacts');

const GPU_BUDGET_60HZ_MS = 16.7;
const GPU_ATTENTION_MS = 28;
const DROPPED_ATTENTION_S = 0.25;

function finite(value, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function outcomeRank(outcome) {
  if (outcome === 'no-go') return 2;
  if (outcome === 'conditional-go') return 1;
  return 0;
}

function worstOutcome(outcomes) {
  let worst = 'go';
  for (const outcome of outcomes) {
    if (outcomeRank(outcome) > outcomeRank(worst)) worst = outcome;
  }
  return worst;
}

async function loadJsonFiles(dir) {
  let names;
  try {
    names = (await readdir(dir)).filter((name) => name.endsWith('.json')).sort();
  } catch (error) {
    console.error(`Cannot read ${dir}: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
  const files = [];
  for (const name of names) {
    const path = join(dir, name);
    try {
      const data = JSON.parse(await readFile(path, 'utf8'));
      files.push({ name, path, data });
    } catch {
      files.push({ name, path, data: null, parseError: true });
    }
  }
  return files;
}

function analyzeCampaign(file) {
  const data = file.data;
  const samples = Array.isArray(data.samples) ? data.samples : [];
  const dropped = samples.map((sample) => finite(sample.runtime?.droppedSimulationSeconds));
  const fps = samples.map((sample) => finite(sample.runtime?.fps));
  const gpu = samples
    .filter((sample) => sample.runtime?.gpuTimingStatus === 'active')
    .map((sample) => finite(sample.runtime?.gpuComputeP95Ms));
  const checks = Array.isArray(data.checks) ? data.checks : [];
  const failed = checks.filter((check) => check.status === 'fail');
  const warned = checks.filter((check) => check.status === 'warning');

  const penMax = finite(data.summary?.relativePenetrationRatio?.maximum);
  const smokeMax = finite(data.summary?.smokeInsideSolidRatio?.maximum);
  const divMax = finite(data.summary?.interfaceDivergenceLInf?.maximum);
  const trackLin = finite(data.summary?.linearSpeedTrackingError?.p95);
  const trackAng = finite(data.summary?.angularSpeedTrackingError?.p95);
  const gpuP50 = finite(data.summary?.gpuComputeP95Ms?.p50, gpu.length ? median(gpu) : 0);
  const fpsP50 = finite(data.summary?.fps?.p50, fps.length ? median(fps) : 0);
  const droppedMax = dropped.length ? Math.max(...dropped) : 0;
  const droppedDelta = dropped.length >= 2 ? dropped[dropped.length - 1] - dropped[0] : 0;

  const perfFlags = [];
  if (gpuP50 > GPU_BUDGET_60HZ_MS) perfFlags.push('gpu-over-60hz');
  if (gpuP50 > GPU_ATTENTION_MS) perfFlags.push('gpu-heavy');
  if (droppedMax > DROPPED_ATTENTION_S) perfFlags.push('dropped-sim');
  if (fpsP50 > 0 && fpsP50 < 30) perfFlags.push('low-fps');

  return {
    file: file.name,
    kind: 'campaign',
    quality: data.quality ?? null,
    preset: data.options?.preset ?? null,
    runtimeProfile: data.options?.runtimeProfile ?? data.interpretation?.runtimeProfile ?? null,
    outcome: data.outcome ?? 'unknown',
    recommendationMethod: data.recommendationMethod ?? null,
    sampleCount: samples.length,
    physics: {
      relativePenetrationRatioMax: penMax,
      smokeInsideSolidRatioMax: smokeMax,
      interfaceDivergenceLInfMax: divMax,
      linearSpeedTrackingErrorP95: trackLin,
      angularSpeedTrackingErrorP95: trackAng,
    },
    perf: {
      fpsP50,
      gpuComputeP95MsP50: gpuP50,
      droppedSimulationSecondsMax: droppedMax,
      droppedSimulationSecondsDelta: droppedDelta,
      flags: perfFlags,
    },
    checks: checks.map((check) => ({
      id: check.id,
      status: check.status,
      measured: check.measured,
      threshold: check.threshold,
      message: check.message,
    })),
    failedCheckIds: failed.map((check) => check.id),
    warnedCheckIds: warned.map((check) => check.id),
    warnings: data.warnings ?? [],
    errors: data.errors ?? [],
    restorationSucceeded: data.restoration?.succeeded ?? null,
  };
}

function median(values) {
  const sorted = [...values].filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  return sorted[Math.floor(sorted.length / 2)];
}

function analyzeMatrix(file) {
  const data = file.data;
  return {
    file: file.name,
    kind: 'matrix',
    quality: data.quality ?? null,
    presets: data.presets ?? [],
    summary: data.summary ?? null,
    items: (data.items ?? []).map((item) => ({
      preset: item.preset,
      outcome: item.outcome,
      error: item.error ?? null,
    })),
  };
}

function analyzeAgentDebug(file) {
  const data = file.data;
  return {
    file: file.name,
    kind: 'agent-debug',
    severity: data.hints?.severity ?? null,
    headline: data.hints?.headline ?? null,
    nextActions: data.hints?.nextActions ?? [],
    readyForCampaign: data.runtime?.readyForCampaign ?? null,
    lastOutcome: data.lastRigidMotionCampaign?.outcome ?? null,
  };
}

function buildHints(campaigns, matrices, agentDebugs) {
  const nextActions = [];
  const outcomes = campaigns.map((c) => c.outcome);
  const worst = worstOutcome(outcomes.length ? outcomes : ['go']);
  let severity = worst === 'no-go' ? 'blocked' : worst === 'conditional-go' ? 'attention' : 'ok';
  let headline = campaigns.length === 0
    ? 'Aucun rapport de campagne trouvé dans le dossier.'
    : `Matrice locale worst=${worst} sur ${campaigns.length} campagne(s).`;

  if (campaigns.length === 0) {
    severity = 'attention';
    nextActions.push('Relancer `node scripts/run-rigid-motion-campaign-browser.mjs --matrix smoke --url <preview>`.');
  }

  for (const campaign of campaigns) {
    for (const id of campaign.failedCheckIds) {
      nextActions.push(`[${campaign.preset}] fail ${id}`);
    }
    for (const id of campaign.warnedCheckIds.slice(0, 2)) {
      nextActions.push(`[${campaign.preset}] warning ${id}`);
    }
    if (campaign.perf.flags.includes('gpu-heavy')) {
      nextActions.push(
        `[${campaign.preset}] GPU p50 ${campaign.perf.gpuComputeP95MsP50.toFixed(1)} ms — vérifier runtimeProfile=lite et grille Safe.`,
      );
      if (severity === 'ok') severity = 'attention';
    }
    if (campaign.restorationSucceeded === false) {
      severity = 'blocked';
      nextActions.push(`[${campaign.preset}] restauration de scène échouée.`);
    }
  }

  const noLite = campaigns.filter((c) => c.runtimeProfile && c.runtimeProfile !== 'lite');
  if (noLite.length > 0 && campaigns.some((c) => c.perf.flags.includes('gpu-over-60hz'))) {
    nextActions.push('Certaines campagnes ne sont pas en profil lite — relancer avec --profile lite.');
  }

  for (const debug of agentDebugs) {
    if (debug.severity === 'blocked') {
      severity = 'blocked';
      headline = debug.headline || headline;
    }
    for (const action of (debug.nextActions ?? []).slice(0, 3)) {
      nextActions.push(action);
    }
  }

  if (matrices[0]?.summary?.hardFailure) {
    severity = 'blocked';
    nextActions.push('hardFailure matrix — inspecter failure-*.json et console-*.json.');
  }

  if (nextActions.length === 0) {
    nextActions.push('GO structurel OK. Pour la gate Windows/NVIDIA, rejouer la même matrice hors macOS Metal.');
  }

  return {
    severity,
    headline,
    worstOutcome: worst,
    nextActions: [...new Set(nextActions)].slice(0, 12),
  };
}

const files = await loadJsonFiles(targetDir);
const campaigns = [];
const matrices = [];
const environments = [];
const agentDebugs = [];
const other = [];

for (const file of files) {
  if (!file.data) {
    other.push({ file: file.name, kind: 'invalid-json' });
    continue;
  }
  const method = file.data.method;
  if (method === 'scripted-relative-wall-trajectory-campaign-v1') {
    campaigns.push(analyzeCampaign(file));
  } else if (method === 'scripted-relative-wall-trajectory-campaign-matrix-v1') {
    matrices.push(analyzeMatrix(file));
  } else if (method === 'flame-lab-agent-debug-snapshot-v1') {
    agentDebugs.push(analyzeAgentDebug(file));
  } else if (file.data.userAgent || file.data.capabilities || file.name === 'env.json') {
    environments.push({
      file: file.name,
      kind: 'environment',
      quality: file.data.quality ?? null,
      userAgent: typeof file.data.userAgent === 'string' ? file.data.userAgent.slice(0, 80) : null,
      applicationVersion: file.data.applicationVersion ?? null,
    });
  } else if (file.name.startsWith('summary-') || file.name.startsWith('failure-') || file.name.startsWith('console-')) {
    other.push({ file: file.name, kind: 'sidecar' });
  } else {
    other.push({ file: file.name, kind: 'unknown' });
  }
}

const hints = buildHints(campaigns, matrices, agentDebugs);
const analysis = {
  schemaVersion: 1,
  method: 'flame-lab-rigid-motion-artifact-analysis-v1',
  generatedAt: new Date().toISOString(),
  directory: targetDir,
  directoryName: basename(targetDir),
  counts: {
    campaigns: campaigns.length,
    matrices: matrices.length,
    environments: environments.length,
    agentDebugs: agentDebugs.length,
    other: other.length,
  },
  hints,
  campaigns,
  matrices,
  environments,
  agentDebugs,
  other,
};

if (!stdoutOnly) {
  const outPath = join(targetDir, 'agent-analysis.json');
  await writeFile(outPath, `${JSON.stringify(analysis, null, 2)}\n`);
  console.log(`Wrote ${outPath}`);
}

console.log(`\n# Rigid-motion analysis — ${basename(targetDir)}\n`);
console.log(`**Severity:** ${hints.severity}`);
console.log(`**Headline:** ${hints.headline}\n`);

if (campaigns.length > 0) {
  console.log('## Campaigns\n');
  console.table(campaigns.map((c) => ({
    preset: c.preset,
    outcome: c.outcome,
    profile: c.runtimeProfile,
    penMax: Number(c.physics.relativePenetrationRatioMax.toFixed(4)),
    divMax: Number(c.physics.interfaceDivergenceLInfMax.toFixed(3)),
    trackLin: Number(c.physics.linearSpeedTrackingErrorP95.toFixed(3)),
    gpuP50: Number(c.perf.gpuComputeP95MsP50.toFixed(1)),
    fpsP50: Number(c.perf.fpsP50.toFixed(1)),
    droppedMax: Number(c.perf.droppedSimulationSecondsMax.toFixed(3)),
    fails: c.failedCheckIds.join(',') || '—',
  })));
}

if (matrices.length > 0) {
  console.log('\n## Matrices\n');
  for (const matrix of matrices) {
    console.log(
      `- ${matrix.file}: worst=${matrix.summary?.worstOutcome ?? '?'} `
      + `go=${matrix.summary?.goCount ?? 0} cond=${matrix.summary?.conditionalGoCount ?? 0} `
      + `nogo=${matrix.summary?.noGoCount ?? 0}`,
    );
  }
}

console.log('\n## Next actions (agent)\n');
for (const action of hints.nextActions) {
  console.log(`- ${action}`);
}

if (hints.severity === 'blocked') process.exit(2);
if (hints.severity === 'attention') process.exit(0);
process.exit(0);
