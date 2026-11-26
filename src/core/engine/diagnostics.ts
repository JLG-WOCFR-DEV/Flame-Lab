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
/** C57: bench field exchange. RGBA16F scalars and r32float dilated occupancy, rows unpadded. */
export interface FieldReadback { scalars: Uint8Array; occupancy: Uint8Array }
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
  /** C57: bench only, outside any window; occupancy is the last rendered frame's. */
  readField?(): Promise<FieldReadback>;
  /** C57: bench only; the caller keeps the simulation paused. `simulationTime` in s. */
  restoreField?(scalars: Uint8Array, simulationTime: number): void;
  dispose(): void;
}
