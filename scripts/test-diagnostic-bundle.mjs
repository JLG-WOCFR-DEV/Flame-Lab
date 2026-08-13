import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  MAX_CONSOLE_DIAGNOSTICS,
  getConsoleDiagnostics,
  recordConsoleDiagnostic,
  resetConsoleDiagnosticsForTests,
  sanitizeConsoleText,
} from '../src/diagnostics/consoleDiagnostics.ts';
import {
  DIAGNOSTIC_BUNDLE_METHOD,
  MAX_DIAGNOSTIC_BUNDLE_BYTES,
  createDiagnosticBundle,
  diagnosticBundleFileName,
} from '../src/diagnostics/diagnosticBundle.ts';

const root = new URL('../', import.meta.url);
const nowMs = Date.parse('2026-08-09T12:34:56.789Z');

resetConsoleDiagnosticsForTests();
assert.equal(recordConsoleDiagnostic({
  level: 'warning',
  source: 'console',
  values: ['Un avertissement CSS sans rapport'],
  capturedAtMs: nowMs,
}), null, 'les avertissements sans rapport doivent être ignorés');

const first = recordConsoleDiagnostic({
  level: 'error',
  source: 'console',
  values: [
    'WebGPU pipeline failed at /Users/alice/Code/app.ts https://lab.test/run?token=visible token=secret',
  ],
  capturedAtMs: nowMs,
});
assert.ok(first);
assert.match(first.message, /\/Users\/\[user\]\//);
assert.match(first.message, /https:\/\/lab\.test\/run/);
assert.doesNotMatch(first.message, /alice|visible|secret/);

recordConsoleDiagnostic({
  level: 'error',
  source: 'console',
  values: [
    'WebGPU pipeline failed at /Users/alice/Code/app.ts https://lab.test/run?token=visible token=secret',
  ],
  capturedAtMs: nowMs + 100,
});
assert.equal(getConsoleDiagnostics().at(-1)?.occurrences, 2, 'les doublons rapprochés doivent être coalescés');

for (let index = 0; index < MAX_CONSOLE_DIAGNOSTICS + 8; index += 1) {
  recordConsoleDiagnostic({
    level: 'error',
    source: 'window-error',
    values: [`Erreur WebGPU ${index}`],
    capturedAtMs: nowMs + 1_000 + index * 600,
  });
}
assert.equal(getConsoleDiagnostics().length, MAX_CONSOLE_DIAGNOSTICS);
assert.equal(
  sanitizeConsoleText('C:\\Users\\bob\\project\\app.ts api_key=abc123'),
  'C:\\Users\\[user]\\project\\app.ts api_key=[redacted]',
);

const agentDebugSnapshot = {
  method: 'flame-lab-agent-debug-snapshot-v2',
  schemaVersion: 2,
  generatedAt: new Date(nowMs).toISOString(),
  applicationVersion: '0.6.6-alpha.3',
  apiVersion: 10,
  environment: {
    userAgent: 'Test Browser',
    platform: 'Test OS',
    language: 'fr-FR',
    hardwareConcurrency: 8,
    deviceMemoryGiB: 16,
    secureContext: true,
    webgpu: true,
    adapterVendor: 'test',
    adapterArchitecture: null,
    adapterDevice: null,
    adapterDescription: null,
    adapterIsFallback: false,
  },
  runtime: {
    backend: 'planar2d',
    quality: 'balanced',
    status: { phase: 'ready', message: 'Prêt' },
    busy: {},
    anyBusy: false,
    readyForCampaign: false,
  },
  metrics: null,
  emitter: null,
  lastRigidMotionCampaign: null,
  lastRigidMotionDiagnostic: null,
  lastDiagnostics: {
    smallCellStudy: null,
    smallCellGpuRhs: null,
    pressureConvergence: null,
  },
  recentRuntimeEvents: [],
  hints: { headline: 'Prêt', nextActions: [], severity: 'ok' },
};
const performanceSnapshot = {
  method: 'flame-lab-performance-snapshot-v2',
  generatedAt: new Date(nowMs).toISOString(),
  backend: 'planar2d',
  phase: 'ready',
  message: 'Prêt',
};
const runtimeEvents = Array.from({ length: 90 }, (_, index) => ({
  id: index + 1,
  capturedAt: new Date(nowMs + index).toISOString(),
  capturedAtMs: nowMs + index,
  kind: 'diagnostic',
  scope: 'test',
  message: `event-${index}`,
  detail: {},
}));

const bundle = createDiagnosticBundle({
  applicationVersion: '0.6.6-alpha.3',
  performanceSnapshot,
  agentDebugSnapshot,
  runtimeEvents,
  consoleDiagnostics: getConsoleDiagnostics(),
  nowMs,
});
assert.equal(bundle.method, DIAGNOSTIC_BUNDLE_METHOD);
assert.equal(bundle.generatedAt, '2026-08-09T12:34:56.789Z');
assert.equal(bundle.recentRuntimeEvents.length, 80);
assert.equal(bundle.consoleDiagnostics.length, 40);
assert.equal(bundle.privacy.localExportOnly, true);
assert.equal(bundle.privacy.containsSceneDocument, false);
assert.equal(bundle.privacy.containsSceneAssets, false);
assert.equal(bundle.privacy.containsGpuFieldData, false);
assert.equal(bundle.privacy.triggersGpuReadback, false);
assert.equal(bundle.performanceSession, null);
assert.equal(
  diagnosticBundleFileName(bundle.generatedAt),
  'flame-lab-diagnostic-2026-08-09T12-34-56Z.json',
);

const serialized = JSON.stringify(bundle);
assert.ok(serialized.length < MAX_DIAGNOSTIC_BUNDLE_BYTES);
assert.doesNotMatch(serialized, /sceneDocument|sceneAssets|gpuFieldData|alice|abc123/);

assert.throws(() => createDiagnosticBundle({
  applicationVersion: '0.6.6-alpha.3',
  performanceSnapshot: { ...performanceSnapshot, oversized: 'x'.repeat(MAX_DIAGNOSTIC_BUNDLE_BYTES) },
  agentDebugSnapshot,
  nowMs,
}), /dépasse la limite/);

const [mainSource, panelSource, appSource, viewportStageSource] = await Promise.all([
  readFile(new URL('src/main.tsx', root), 'utf8'),
  readFile(new URL('src/components/PerformanceSessionPanel.tsx', root), 'utf8'),
  readFile(new URL('src/App.tsx', root), 'utf8'),
  readFile(new URL('src/app-shell/AppViewportStage.tsx', root), 'utf8'),
]);
assert.match(mainSource, /installConsoleDiagnostics\(\)/);
assert.match(panelSource, /Exporter le diagnostic/);
assert.match(panelSource, /Scène, assets importés, stockage local et champs GPU/);
assert.match(appSource, /const \{ createDebugSnapshot \} = useFlameLabAppAutomation\(/);
assert.match(appSource, /createDebugSnapshot,/);
assert.match(viewportStageSource, /onCreateAgentDebugSnapshot=\{createDebugSnapshot\}/);

console.log('[diagnostic-bundle:behavior] redaction, bornes, manifeste, taille et wiring UI vérifiés.');
