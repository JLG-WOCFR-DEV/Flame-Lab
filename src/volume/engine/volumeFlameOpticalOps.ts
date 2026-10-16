import { uniform } from 'three/tsl';
import { FLAME_RENDER_DEFAULTS, sanitizeFlameRenderOptions } from '../flameOptics';
import type { FlameRenderOptions } from '../flameOptics';
import type { TslNode } from './volumeEngineHost';

export interface FlameOpticalHost {
  flameOptions?: { enabled: boolean };
  controlsSnapshot?: { compositeMode?: string };
  flameRenderOptions?: FlameRenderOptions;
  flameFieldReady?: boolean;
  uFlameOpticalActive?: TslNode;
  uFlameOpacity?: TslNode;
  uFlameBrightness?: TslNode;
  uFlameReconstruction?: TslNode;
  uFlameCameraForwardDepth?: TslNode;
}
export function refreshFlameOpticalState(host: FlameOpticalHost): void {
  if (host.uFlameOpticalActive) host.uFlameOpticalActive.value =
    host.flameRenderOptions?.enabled && host.flameOptions?.enabled && host.flameFieldReady
      && host.controlsSnapshot?.compositeMode === 'transmittance' ? 1 : 0;
}
export function createFlameOpticalUniforms(host: FlameOpticalHost): void {
  host.flameRenderOptions = { ...FLAME_RENDER_DEFAULTS };
  host.flameFieldReady = false;
  host.uFlameOpticalActive = uniform(0);
  host.uFlameOpacity = uniform(FLAME_RENDER_DEFAULTS.opacity);
  host.uFlameBrightness = uniform(FLAME_RENDER_DEFAULTS.brightness);
  host.uFlameReconstruction = uniform(0);
  host.uFlameCameraForwardDepth = uniform(0);
}
export function setTransientFlameRenderOptions(host: FlameOpticalHost, options: Partial<FlameRenderOptions>): FlameRenderOptions {
  const next = sanitizeFlameRenderOptions({ ...host.flameRenderOptions, ...options });
  host.flameRenderOptions = next;
  if (host.uFlameOpacity) host.uFlameOpacity.value = next.opacity;
  if (host.uFlameBrightness) host.uFlameBrightness.value = next.brightness;
  if (host.uFlameReconstruction) host.uFlameReconstruction.value = next.reconstruction === 'quadratic' ? 1 : 0;
  if (host.uFlameCameraForwardDepth) host.uFlameCameraForwardDepth.value = next.depthMode === 'camera-forward' ? 1 : 0;
  refreshFlameOpticalState(host);
  return { ...next };
}
/** CPU provenance flag, never inferred from a GPU readback. Missing restored life falls back. */
export function invalidateFlameOpticalField(host: FlameOpticalHost): void {
  host.flameFieldReady = false;
  refreshFlameOpticalState(host);
}
/** Called only after the substep containing finalize-flame has been encoded. */
export function markFlameOpticalFieldReady(host: FlameOpticalHost): void {
  host.flameFieldReady = host.flameOptions?.enabled === true;
  refreshFlameOpticalState(host);
}
