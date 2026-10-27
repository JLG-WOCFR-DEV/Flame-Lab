/** Optional, explicitly requested diagnostics. No GPU handle crosses this contract. */
export type TraceSection = 'simulation' | 'light' | 'raymarch' | 'temporal' | 'bloom' | 'composition' | 'scene';
export const TRACE_SECTIONS: readonly TraceSection[] = ['simulation', 'light', 'raymarch', 'temporal', 'bloom', 'composition', 'scene'];
export const TRACE_MAX_FRAMES = 600;
/** C56: wasm submission boundaries, bench only; every mode encodes the same commands. */
export type SubmitMode = 'base' | 'uniform' | 'split';
export const SUBMIT_MODES: readonly SubmitMode[] = ['base', 'uniform', 'split'];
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
  /** wasm only; dispose() restores `base`. */
  setSubmitMode?(mode: SubmitMode): void;
  dispose(): void;
}
