import type { VolumeQuality } from '../types.ts';
import { recordRuntimeEvent } from './runtimeProfiler.ts';

let sequence = 0;

/** Sparse initialization spans only; clear User Timing entries after recording. */
function begin(quality: VolumeQuality, phase: string): (completed: boolean) => void {
  const name = `flame-volume-init:${quality}:${phase}:${++sequence}`;
  const end = `${name}:end`;
  const startedAt = performance.now();
  performance.mark(name);
  return completed => {
    const durationMs = performance.now() - startedAt;
    performance.mark(end);
    performance.measure(name, name, end);
    performance.clearMarks(name);
    performance.clearMarks(end);
    performance.clearMeasures(name);
    recordRuntimeEvent({ kind: 'status', scope: 'volume3d-initialize',
      message: `${quality} · ${phase} · ${completed ? 'terminé' : 'interrompu'} · ${durationMs.toFixed(1)} ms`,
      detail: { quality, phase, durationMs, completed },
    });
  };
}

export function measureVolumeInitializationSync<T>(quality: VolumeQuality, phase: string, action: () => T): T {
  const finish = begin(quality, phase);
  let completed = false;
  try { const value = action(); completed = true; return value; }
  finally { finish(completed); }
}

export async function measureVolumeInitialization<T>(quality: VolumeQuality, phase: string, action: () => Promise<T>): Promise<T> {
  const finish = begin(quality, phase);
  let completed = false;
  try { const value = await action(); completed = true; return value; }
  finally { finish(completed); }
}
