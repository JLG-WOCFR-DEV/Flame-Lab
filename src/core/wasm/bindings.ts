import type { CombustionParams } from '../sim/combustion.ts';
import type { FlowParams } from '../sim/FlameSolver.ts';
import type { FlameRenderParams } from '../render/flameShading.ts';
export interface NativeSettings { combustion: CombustionParams; flow: FlowParams; render: FlameRenderParams }
/** wasm-bindgen ABI. Numeric accessors read CPU metadata, never GPU fields. */
export interface NativeEngine {
  settings(): string;
  simulation_time(): number;
  dispatches(): number;
  step(): void;
  reset(): void;
  reconfigure(preset: string, tier: string): void;
  set_pressure_cycles(cycles: number): void;
  set_render_params(json: string): void;
  set_simulation_params(json: string): void;
  set_tool_brushes(json: string): void;
  set_obstacle_mask(mask: Uint8Array): void;
  set_props(json: string): void;
  set_view(values: Float64Array): void;
  resize(width: number, height: number): void;
  render(freeze: boolean): void;
  finish(): Promise<void>;
  device_lost(): Promise<string>;
  dispose(): void;
  free(): void;
}
export interface Bindings {
  create_engine(canvas: HTMLCanvasElement, preset: string, tier: string, signal?: AbortSignal): Promise<NativeEngine>;
}
