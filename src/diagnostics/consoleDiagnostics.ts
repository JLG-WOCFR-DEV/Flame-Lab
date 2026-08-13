export const MAX_CONSOLE_DIAGNOSTICS = 80;

export type ConsoleDiagnosticLevel = 'error' | 'warning';
export type ConsoleDiagnosticSource = 'console' | 'window-error' | 'unhandled-rejection';

export interface ConsoleDiagnosticEntry {
  id: number;
  capturedAt: string;
  capturedAtMs: number;
  level: ConsoleDiagnosticLevel;
  source: ConsoleDiagnosticSource;
  message: string;
  occurrences: number;
}

const RELEVANT_WARNING = /flame|webgpu|\bgpu\b|shader|wgsl|three(?:\.js)?|device|pipeline|texture|buffer|collision|runtime/i;
const MAX_MESSAGE_LENGTH = 800;

let nextDiagnosticId = 1;
let consoleDiagnostics: ConsoleDiagnosticEntry[] = [];
let installed = false;

function safeTime(value: number): number {
  return Number.isFinite(value) && value >= 0 ? value : Date.now();
}

/**
 * Removes common credentials, URL queries and local account names before a
 * console line can enter an exported diagnostic. It deliberately preserves
 * stack locations and WebGPU validation text, which are the useful parts.
 */
export function sanitizeConsoleText(value: string): string {
  return value
    .replace(/\b(data|blob):[^\s)]+/gi, '[$1-url]')
    .replace(/\bhttps?:\/\/[^\s)]+/gi, (candidate) => {
      try {
        const url = new URL(candidate);
        return `${url.origin}${url.pathname}`;
      } catch {
        return '[url]';
      }
    })
    .replace(/\/Users\/[^/\s]+\//g, '/Users/[user]/')
    .replace(/\b[A-Za-z]:\\Users\\[^\\\s]+\\/g, 'C:\\Users\\[user]\\')
    .replace(/\b(token|api[_-]?key|authorization|password|secret)=([^\s&]+)/gi, '$1=[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_MESSAGE_LENGTH);
}

function formatConsoleValue(value: unknown): string {
  if (value instanceof Error) {
    return sanitizeConsoleText(
      [value.name, value.message, value.stack].filter(Boolean).join(': '),
    );
  }
  if (typeof value === 'string') return sanitizeConsoleText(value);
  if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') {
    return String(value);
  }
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'object') {
    const record = value as { name?: unknown; message?: unknown };
    if (typeof record.message === 'string') {
      const name = typeof record.name === 'string' ? record.name : 'Error';
      return sanitizeConsoleText(`${name}: ${record.message}`);
    }
    const constructorName = value.constructor?.name;
    return constructorName && constructorName !== 'Object'
      ? `[${sanitizeConsoleText(constructorName)}]`
      : '[Object]';
  }
  return `[${typeof value}]`;
}

export function recordConsoleDiagnostic(input: {
  level: ConsoleDiagnosticLevel;
  source: ConsoleDiagnosticSource;
  values: readonly unknown[];
  capturedAtMs?: number;
}): ConsoleDiagnosticEntry | null {
  const message = sanitizeConsoleText(input.values.map(formatConsoleValue).join(' '));
  if (!message) return null;
  if (input.level === 'warning' && !RELEVANT_WARNING.test(message)) return null;

  const capturedAtMs = safeTime(input.capturedAtMs ?? Date.now());
  const previous = consoleDiagnostics.at(-1);
  if (
    previous
    && previous.level === input.level
    && previous.source === input.source
    && previous.message === message
    && capturedAtMs - previous.capturedAtMs < 500
  ) {
    const updated = {
      ...previous,
      capturedAt: new Date(capturedAtMs).toISOString(),
      capturedAtMs,
      occurrences: previous.occurrences + 1,
    };
    consoleDiagnostics = [...consoleDiagnostics.slice(0, -1), updated];
    return updated;
  }

  const entry: ConsoleDiagnosticEntry = {
    id: nextDiagnosticId,
    capturedAt: new Date(capturedAtMs).toISOString(),
    capturedAtMs,
    level: input.level,
    source: input.source,
    message,
    occurrences: 1,
  };
  nextDiagnosticId += 1;
  consoleDiagnostics = [...consoleDiagnostics, entry].slice(-MAX_CONSOLE_DIAGNOSTICS);
  return entry;
}

export function getConsoleDiagnostics(options: { limit?: number } = {}): readonly ConsoleDiagnosticEntry[] {
  const limit = Math.max(
    1,
    Math.min(MAX_CONSOLE_DIAGNOSTICS, Math.round(options.limit ?? MAX_CONSOLE_DIAGNOSTICS)),
  );
  return consoleDiagnostics.slice(-limit).map((entry) => ({ ...entry }));
}

/** Installs a bounded, app-lifetime collector without changing console output. */
export function installConsoleDiagnostics(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const originalError = console.error;
  const originalWarn = console.warn;

  console.error = (...values: unknown[]) => {
    recordConsoleDiagnostic({ level: 'error', source: 'console', values });
    originalError.apply(console, values);
  };
  console.warn = (...values: unknown[]) => {
    recordConsoleDiagnostic({ level: 'warning', source: 'console', values });
    originalWarn.apply(console, values);
  };
  window.addEventListener('error', (event) => {
    recordConsoleDiagnostic({
      level: 'error',
      source: 'window-error',
      values: [event.error ?? event.message],
    });
  });
  window.addEventListener('unhandledrejection', (event) => {
    recordConsoleDiagnostic({
      level: 'error',
      source: 'unhandled-rejection',
      values: [event.reason],
    });
  });
}

export function resetConsoleDiagnosticsForTests(): void {
  consoleDiagnostics = [];
  nextDiagnosticId = 1;
}
