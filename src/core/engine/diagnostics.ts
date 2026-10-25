/** Optional, explicitly requested diagnostics. No GPU handle crosses this contract. */
export type TraceSection = 'simulation' | 'light' | 'raymarch' | 'temporal' | 'bloom' | 'composition' | 'scene';
export const TRACE_SECTIONS: readonly TraceSection[] = ['simulation', 'light', 'raymarch', 'temporal', 'bloom', 'composition', 'scene'];
export const TRACE_MAX_FRAMES = 600;
export interface DiagnosticRange {
  frameIndex: number;
  uid: string;
  section: TraceSection;
  kind: 'compute' | 'render';
  startNs: string;
  endNs: string;
}
export interface EngineDiagnostics {
  readonly supported: boolean;
  reset(): void;
  beginFrame(index: number): void;
  endFrame(): void;
  /** Only called after the requested window closes, never from a frame. */
  read(): Promise<DiagnosticRange[]>;
  resize(width: number, height: number, dpr: number): void;
  dispose(): void;
}
