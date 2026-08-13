#!/usr/bin/env node
/**
 * Validate / package a Windows+NVIDIA gate artefact folder for agent handoff.
 *
 * Usage:
 *   node scripts/pack-windows-nvidia-validation.mjs validation-artifacts/win-nvidia-…
 *   npm run windows-nvidia:pack -- validation-artifacts/win-nvidia-…
 *
 * Does not invent GPU results. Exits 1 if critical files or NVIDIA markers missing.
 */
import { readdir, readFile, writeFile, stat } from 'node:fs/promises';
import { join, resolve, basename } from 'node:path';

const dir = resolve(process.argv[2] ?? '');
if (!dir || dir === process.cwd()) {
  console.error('Usage: node scripts/pack-windows-nvidia-validation.mjs <artefact-dir>');
  process.exit(2);
}

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function loadJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

function dig(obj, path, fallback = null) {
  let cur = obj;
  for (const key of path) {
    if (cur == null || typeof cur !== 'object') return fallback;
    cur = cur[key];
  }
  return cur ?? fallback;
}

const entries = await readdir(dir);
const files = new Set(entries);

const requiredHints = [
  { pattern: /^env\.json$/, role: 'environment' },
  { pattern: /^(matrix-|SOAK_REPORT)/, role: 'campaign-matrix-or-soak' },
];
const optionalHints = [
  { pattern: /^runtime-health\.json$/, role: 'runtime-health' },
  { pattern: /^agent-debug\.json$/, role: 'agent-debug' },
  { pattern: /^campaign-/, role: 'campaign-report' },
  { pattern: /^summary-/, role: 'campaign-summary' },
  { pattern: /^console-/, role: 'console' },
  { pattern: /^NOTES\.md$/i, role: 'notes' },
  { pattern: /^SOAK_REPORT\.(json|md)$/, role: 'soak-report' },
];

const found = {
  env: files.has('env.json') ? 'env.json' : null,
  runtimeHealth: files.has('runtime-health.json') ? 'runtime-health.json' : null,
  agentDebug: files.has('agent-debug.json') ? 'agent-debug.json' : null,
  matrix: entries.find((name) => name.startsWith('matrix-') && name.endsWith('.json')) ?? null,
  soak: files.has('SOAK_REPORT.json') ? 'SOAK_REPORT.json' : null,
  campaigns: entries.filter((name) => name.startsWith('campaign-') && name.endsWith('.json')),
  summaries: entries.filter((name) => name.startsWith('summary-') && name.endsWith('.json')),
  notes: entries.find((name) => /^NOTES\.md$/i.test(name)) ?? null,
};

const issues = [];
const findings = [];
const checks = [];

if (!found.env) issues.push('Missing env.json (export getEnvironmentSnapshot / downloadEnvironmentSnapshot).');
if (!found.matrix && !found.soak) {
  issues.push('Missing matrix-*.json and SOAK_REPORT.json — run smoke or soak on the Windows client.');
}
if (!found.runtimeHealth) {
  findings.push('No runtime-health.json — paste getRuntimeHealth() output as runtime-health.json for stronger NVIDIA proof.');
}
if (found.campaigns.length === 0) {
  findings.push('No campaign-*.json full reports (summaries alone are weaker).');
}

let env = null;
let health = null;
let matrix = null;
let soak = null;

if (found.env) {
  env = await loadJson(join(dir, found.env));
  checks.push({ id: 'env-present', status: 'pass', message: 'env.json loaded' });
}
if (found.runtimeHealth) {
  health = await loadJson(join(dir, found.runtimeHealth));
  checks.push({ id: 'health-present', status: 'pass', message: 'runtime-health.json loaded' });
}
if (found.matrix) {
  matrix = await loadJson(join(dir, found.matrix));
}
if (found.soak) {
  soak = await loadJson(join(dir, found.soak));
}

const adapterVendor = String(
  dig(health, ['adapter', 'vendor'])
  ?? dig(env, ['adapter', 'vendor'])
  ?? dig(env, ['capabilities', 'adapterVendor'])
  ?? dig(env, ['capabilities', 'vendor'])
  ?? '',
).toLowerCase();
const adapterDescription = String(
  dig(health, ['adapter', 'description'])
  ?? dig(env, ['adapter', 'description'])
  ?? dig(env, ['capabilities', 'adapterDescription'])
  ?? '',
).toLowerCase();
const adapterDevice = String(
  dig(health, ['adapter', 'device'])
  ?? dig(env, ['capabilities', 'adapterDevice'])
  ?? '',
).toLowerCase();
const isFallback = dig(health, ['adapter', 'isFallback'])
  ?? dig(env, ['capabilities', 'adapterIsFallback'])
  ?? null;
const secureContext = dig(health, ['page', 'secureContext']);
const webgpu = dig(health, ['page', 'webgpu']);
const insecureRemote = dig(health, ['page', 'insecureRemoteHost']);

const nvidiaMarker = /nvidia|geforce|rtx|quadro|tesla|cuda/.test(
  `${adapterVendor} ${adapterDescription} ${adapterDevice}`,
);
const appleMarker = /apple|metal|m1|m2|m3|m4/.test(
  `${adapterVendor} ${adapterDescription} ${adapterDevice}`,
);

if (nvidiaMarker && isFallback !== true) {
  checks.push({
    id: 'nvidia-adapter',
    status: 'pass',
    message: `Adapter looks NVIDIA: vendor=${adapterVendor || '?'} desc=${adapterDescription || adapterDevice || '?'}`,
  });
} else if (appleMarker) {
  issues.push(
    `Adapter looks Apple/Metal (${adapterVendor || adapterDescription}) — this folder is not a Windows/NVIDIA gate proof.`,
  );
  checks.push({ id: 'nvidia-adapter', status: 'fail', message: 'Apple/Metal adapter detected' });
} else if (!adapterVendor && !adapterDescription) {
  issues.push('No adapter vendor/description found in env or runtime-health — cannot prove NVIDIA.');
  checks.push({ id: 'nvidia-adapter', status: 'fail', message: 'adapter missing' });
} else {
  issues.push(
    `Adapter not clearly NVIDIA (vendor=${adapterVendor || 'n/a'} desc=${adapterDescription || 'n/a'}).`,
  );
  checks.push({
    id: 'nvidia-adapter',
    status: 'fail',
    message: `vendor=${adapterVendor} description=${adapterDescription}`,
  });
}

if (isFallback === true) {
  issues.push('adapterIsFallback=true — not a discrete NVIDIA proof.');
}

if (secureContext === false || insecureRemote === true) {
  issues.push(
    'Page was not a secure context (or insecureRemoteHost) — WebGPU may be wrong/blocked; re-run on localhost or HTTPS.',
  );
  checks.push({ id: 'secure-context', status: 'fail', message: 'insecure page' });
} else if (secureContext === true) {
  checks.push({ id: 'secure-context', status: 'pass', message: 'secureContext true' });
}

if (webgpu === false) {
  issues.push('page.webgpu=false in runtime-health.');
  checks.push({ id: 'webgpu', status: 'fail', message: 'navigator.gpu missing' });
} else if (webgpu === true) {
  checks.push({ id: 'webgpu', status: 'pass', message: 'webgpu true' });
}

const worstOutcome = dig(matrix, ['summary', 'worstOutcome'])
  ?? dig(soak, ['worstOutcome'])
  ?? null;
const deviceLost = Boolean(dig(soak, ['deviceLost']));
const goCount = dig(matrix, ['summary', 'goCount']) ?? dig(soak, ['outcomeHistogram', 'go']) ?? null;
const noGoCount = dig(matrix, ['summary', 'noGoCount']) ?? dig(soak, ['outcomeHistogram', 'no-go']) ?? null;

if (deviceLost) {
  issues.push('deviceLost=true in soak report.');
  checks.push({ id: 'device-lost', status: 'fail', message: 'GPU device lost during soak' });
} else if (soak || matrix) {
  checks.push({ id: 'device-lost', status: 'pass', message: 'no deviceLost flag in soak/matrix summary' });
}

const report = {
  schemaVersion: 1,
  method: 'windows-nvidia-gate-handoff-pack-v1',
  generatedAt: new Date().toISOString(),
  directory: dir,
  basename: basename(dir),
  files: found,
  adapter: {
    vendor: adapterVendor || null,
    description: adapterDescription || null,
    device: adapterDevice || null,
    isFallback,
    nvidiaMarker,
    appleMarker,
  },
  page: {
    secureContext: secureContext ?? null,
    webgpu: webgpu ?? null,
    insecureRemoteHost: insecureRemote ?? null,
  },
  campaign: {
    worstOutcome,
    goCount,
    noGoCount,
    deviceLost,
    matrixFile: found.matrix,
    soakFile: found.soak,
    campaignReportCount: found.campaigns.length,
  },
  checks,
  issues,
  findings,
  ok: issues.length === 0,
  interpretation: {
    provesWindowsNvidiaGate: false,
    provesAdapterLooksNvidia: nvidiaMarker && isFallback !== true,
    provesCampaignExecuted: Boolean(found.matrix || found.soak || found.campaigns.length),
    electronNotRequired: true,
    agentMustNotInventMissingMetrics: true,
  },
};

await writeFile(join(dir, 'MANIFEST.windows-nvidia.json'), `${JSON.stringify(report, null, 2)}\n`);

const md = [
  '# Windows / NVIDIA gate handoff pack',
  '',
  `Generated: ${report.generatedAt}`,
  `Directory: \`${dir}\``,
  `Pack OK: **${report.ok}**`,
  '',
  '## Adapter',
  '',
  `- vendor: ${report.adapter.vendor ?? 'n/a'}`,
  `- description: ${report.adapter.description ?? 'n/a'}`,
  `- device: ${report.adapter.device ?? 'n/a'}`,
  `- isFallback: ${String(report.adapter.isFallback)}`,
  `- nvidiaMarker: ${report.adapter.nvidiaMarker}`,
  '',
  '## Page / WebGPU',
  '',
  `- secureContext: ${String(report.page.secureContext)}`,
  `- webgpu: ${String(report.page.webgpu)}`,
  `- insecureRemoteHost: ${String(report.page.insecureRemoteHost)}`,
  '',
  '## Campaign',
  '',
  `- worstOutcome: ${worstOutcome ?? 'n/a'}`,
  `- go / no-go: ${goCount ?? '?'} / ${noGoCount ?? '?'}`,
  `- deviceLost: ${deviceLost}`,
  `- campaign reports: ${found.campaigns.length}`,
  '',
  '## Checks',
  '',
];
for (const check of checks) {
  md.push(`- **${check.status}** \`${check.id}\`: ${check.message}`);
}
md.push('', '## Issues', '');
if (!issues.length) md.push('- (none)');
else for (const issue of issues) md.push(`- ${issue}`);
md.push('', '## Findings', '');
if (!findings.length) md.push('- (none)');
else for (const finding of findings) md.push(`- ${finding}`);
md.push(
  '',
  '## How to give this to the agent',
  '',
  '1. Keep this folder under `validation-artifacts/…`',
  '2. Mention the path in chat, or zip the folder',
  '3. Do not paste only screenshots without env.json / runtime-health.json',
  '',
  'Electron is optional packaging later — not a substitute for Chrome/Edge gate artefacts.',
  '',
);
await writeFile(join(dir, 'HANDOFF.windows-nvidia.md'), `${md.join('\n')}\n`);

console.log(`[windows-nvidia:pack] dir=${dir}`);
console.log(`[windows-nvidia:pack] ok=${report.ok} nvidia=${nvidiaMarker} worst=${worstOutcome}`);
console.log(`[windows-nvidia:pack] wrote MANIFEST.windows-nvidia.json + HANDOFF.windows-nvidia.md`);
if (issues.length) {
  for (const issue of issues) console.error(`  ! ${issue}`);
  process.exitCode = 1;
}
