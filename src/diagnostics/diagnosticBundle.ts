import type { PerformanceSnapshot } from '../components/performanceSnapshot';
import type { AgentDebugSnapshot } from './agentDebugSnapshot';
import type { ConsoleDiagnosticEntry } from './consoleDiagnostics';
import { getConsoleDiagnostics } from './consoleDiagnostics.ts';
import type { PerformanceSessionReport } from './performanceSession';
import type { RuntimeEvent } from './runtimeProfiler';
import { getRuntimeEvents } from './runtimeProfiler.ts';

export const DIAGNOSTIC_BUNDLE_SCHEMA_VERSION = 1 as const;
export const DIAGNOSTIC_BUNDLE_METHOD = 'flame-lab-diagnostic-bundle-v1' as const;
export const MAX_DIAGNOSTIC_BUNDLE_BYTES = 4 * 1024 * 1024;
export const MAX_DIAGNOSTIC_RUNTIME_EVENTS = 80;
export const MAX_DIAGNOSTIC_CONSOLE_ENTRIES = 40;

export interface DiagnosticBundle {
  method: typeof DIAGNOSTIC_BUNDLE_METHOD;
  schemaVersion: typeof DIAGNOSTIC_BUNDLE_SCHEMA_VERSION;
  generatedAt: string;
  applicationVersion: string;
  privacy: {
    localExportOnly: true;
    containsSceneDocument: false;
    containsSceneAssets: false;
    containsGpuFieldData: false;
    triggersGpuReadback: false;
    included: readonly string[];
    excluded: readonly string[];
  };
  environment: AgentDebugSnapshot['environment'];
  performanceSnapshot: PerformanceSnapshot;
  performanceSession: PerformanceSessionReport | null;
  agentDebugSnapshot: AgentDebugSnapshot;
  recentRuntimeEvents: readonly RuntimeEvent[];
  consoleDiagnostics: readonly ConsoleDiagnosticEntry[];
  warnings: readonly string[];
}

export function diagnosticBundleFileName(generatedAt: string): string {
  const stamp = generatedAt.replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
  return `flame-lab-diagnostic-${stamp}.json`;
}

/**
 * Creates a plain-data support bundle from already-published CPU state only.
 * Scene documents/assets and transient GPU fields are absent by construction.
 */
export function createDiagnosticBundle(input: {
  applicationVersion: string;
  performanceSnapshot: PerformanceSnapshot;
  performanceSession?: PerformanceSessionReport | null;
  agentDebugSnapshot: AgentDebugSnapshot;
  runtimeEvents?: readonly RuntimeEvent[];
  consoleDiagnostics?: readonly ConsoleDiagnosticEntry[];
  nowMs?: number;
}): DiagnosticBundle {
  const nowMs = Number.isFinite(input.nowMs) ? Math.max(0, input.nowMs!) : Date.now();
  const recentRuntimeEvents = (input.runtimeEvents ?? getRuntimeEvents({
    limit: MAX_DIAGNOSTIC_RUNTIME_EVENTS,
  })).slice(-MAX_DIAGNOSTIC_RUNTIME_EVENTS);
  const consoleDiagnostics = (input.consoleDiagnostics ?? getConsoleDiagnostics({
    limit: MAX_DIAGNOSTIC_CONSOLE_ENTRIES,
  })).slice(-MAX_DIAGNOSTIC_CONSOLE_ENTRIES);

  const bundle: DiagnosticBundle = {
    method: DIAGNOSTIC_BUNDLE_METHOD,
    schemaVersion: DIAGNOSTIC_BUNDLE_SCHEMA_VERSION,
    generatedAt: new Date(nowMs).toISOString(),
    applicationVersion: input.applicationVersion,
    privacy: {
      localExportOnly: true,
      containsSceneDocument: false,
      containsSceneAssets: false,
      containsGpuFieldData: false,
      triggersGpuReadback: false,
      included: [
        'environment-and-adapter-summary',
        'current-performance-snapshot',
        'latest-completed-performance-session-if-any',
        'compact-agent-debug-snapshot',
        'recent-runtime-events',
        'filtered-and-redacted-console-errors',
      ],
      excluded: [
        'scene-document',
        'scene-assets-and-imported-files',
        'gpu-field-data-and-textures',
        'local-storage-and-indexeddb-content',
        'clipboard-content',
      ],
    },
    environment: { ...input.agentDebugSnapshot.environment },
    performanceSnapshot: input.performanceSnapshot,
    performanceSession: input.performanceSession ?? null,
    agentDebugSnapshot: input.agentDebugSnapshot,
    recentRuntimeEvents: recentRuntimeEvents.map((event) => ({
      ...event,
      detail: { ...event.detail },
    })),
    consoleDiagnostics: consoleDiagnostics.map((entry) => ({ ...entry })),
    warnings: [
      'Les mesures décrivent uniquement cette machine, ce navigateur et cette fenêtre temporelle.',
      'Aucune donnée GPU volumique n’est lue lors de cet export.',
    ],
  };
  const byteLength = new TextEncoder().encode(JSON.stringify(bundle)).byteLength;
  if (byteLength > MAX_DIAGNOSTIC_BUNDLE_BYTES) {
    throw new Error(`Le bundle de diagnostic dépasse la limite de ${MAX_DIAGNOSTIC_BUNDLE_BYTES} octets.`);
  }
  return bundle;
}
