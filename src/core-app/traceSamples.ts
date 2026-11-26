/** Common CPU reduction: missing sections are null, totals are interval unions. */
import { TRACE_SECTIONS, type DiagnosticRange, type TraceSection } from '../core/engine/diagnostics.ts';
import { rangeTiming, type TimestampRange } from './traceTiming.ts';
export interface TraceFrame {
  id: number; threeFrame: number; rafMs: number; intervalMs: number | null; cpuMs: number;
  substeps: number | null; simulationTime: number | null;
  raySteps: number; renderScale: number; maxSubsteps: number;
  computeCalls: number; renderCalls: number;
}
export interface GpuSample {
  frameId: number; rafMs: number; resolvedAtMs: number;
  computeMs: number | null; renderMs: number | null; simulationMs: number | null; lightMs: number | null;
  totalMs: number; spanMs: number; computePassSumMs: number; renderPassSumMs: number;
  sections: Record<TraceSection, { status: 'present' | 'absent'; ms: number | null }>;
  compute: { uid: string; name: string; ms: number }[];
  render: { uid: string; name: string; ms: number }[];
  ranges: TimestampRange[];
}
export function gpuSample(frame: TraceFrame, ranges: DiagnosticRange[], resolvedAtMs: number): GpuSample {
  if (!ranges.length || ranges.some(r => !TRACE_SECTIONS.includes(r.section) || BigInt(r.startNs) <= 0n || BigInt(r.endNs) < BigInt(r.startNs))) {
    throw new Error(`Horodatages absents ou invalides : frame ${frame.id}.`);
  }
  const duration = (rs: DiagnosticRange[]) => rs.length ? rangeTiming(rs).unionMs : null;
  const entries = (kind: DiagnosticRange['kind']) => ranges.filter(r => r.kind === kind).map(r => ({ uid: r.uid, name: r.section,
    ms: Number(BigInt(r.endNs) - BigInt(r.startNs)) / 1e6 }));
  const compute = entries('compute'), render = entries('render');
  const sections = Object.fromEntries(TRACE_SECTIONS.map(section => {
    const ms = duration(ranges.filter(r => r.section === section));
    return [section, { status: ms === null ? 'absent' : 'present', ms }];
  })) as GpuSample['sections'];
  const timing = rangeTiming(ranges);
  return { frameId: frame.id, rafMs: frame.rafMs, resolvedAtMs, computeMs: duration(ranges.filter(r => r.kind === 'compute')),
    renderMs: duration(ranges.filter(r => r.kind === 'render')), simulationMs: sections.simulation.ms, lightMs: sections.light.ms,
    totalMs: timing.unionMs, spanMs: timing.spanMs, computePassSumMs: compute.reduce((s, r) => s + r.ms, 0),
    renderPassSumMs: render.reduce((s, r) => s + r.ms, 0), sections, compute, render, ranges };
}
