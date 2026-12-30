/**
 * HDR output of the image (screens with headroom above the white of the interface). The canvas is then an extended
 * rgba16float one and the ACES curve is followed by a gain that lifts bright light above 1. Below HDR_KNEE, and
 * everywhere while the headroom is 1 (photo, clip, SDR screen), the result is that of ACES to the bit.
 * Without an HDR screen nothing here is used: same canvas, same tone mapping, same shader as before. Visual effect.
 */
import * as THREE from 'three/webgpu';
import { Fn, acesFilmicToneMapping, float, log2, smoothstep, uniform, vec3 } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/**
 * Scene luminance (exposed, linear) where the image leaves ACES, and where it reaches the headroom.
 * Measured on the brightest pixels of the fires: torch 1.3, candle 2.3, blaze 2.8, logs 4.3.
 */
export const HDR_KNEE = 0.6;
export const HDR_FULL = 4;
/** Web pages cannot read the real headroom of the screen; twice the white holds on common HDR screens. */
export const HDR_HEADROOM = 2;

const SCREEN = '(dynamic-range: high)';

/** `on` forces the extended canvas, `off` refuses it; otherwise the screen decides. */
export function wantsHdr(choice: 'off' | 'on' | null | undefined): boolean {
  return choice === 'on' || (choice !== 'off' && window.matchMedia(SCREEN).matches);
}

/** Gain applied to the ACES colour (linear). Mirror of the node below. */
export function hdrGain(luminance: number, headroom: number): number {
  const t = Math.min(1, Math.max(0, Math.log2(Math.max(luminance, HDR_KNEE) / HDR_KNEE) / Math.log2(HDR_FULL / HDR_KNEE)));
  return 1 + (headroom - 1) * t * t * (3 - 2 * t);
}

export class HdrOutput {
  private readonly headroom = uniform(1);
  private readonly screen: MediaQueryList | null;
  private held = false;

  /** Null when the browser did not grant an extended canvas. */
  static attach(renderer: THREE.WebGPURenderer, choice: 'off' | 'on' | null | undefined): HdrOutput | null {
    const { context } = renderer.backend as unknown as { context: GPUCanvasContext };
    const got = context.getConfiguration?.();
    return got?.format === 'rgba16float' && got.toneMapping?.mode === 'extended' ? new HdrOutput(renderer, choice === 'on') : null;
  }

  private constructor(renderer: THREE.WebGPURenderer, forced: boolean) {
    const { headroom } = this;
    const extended = Fn(([color, exposure]: Node[]) => {
      const light = color.mul(exposure).max(0).dot(vec3(0.2126, 0.7152, 0.0722)).max(HDR_KNEE).div(HDR_KNEE);
      return (acesFilmicToneMapping(color, exposure) as Node).mul(float(1).add(headroom.sub(1).mul(smoothstep(0, 1, log2(light).div(Math.log2(HDR_FULL / HDR_KNEE))))));
    });
    (renderer.library as unknown as { addToneMapping(fn: unknown, id: number): void }).addToneMapping(extended, THREE.CustomToneMapping);
    renderer.toneMapping = THREE.CustomToneMapping;
    this.screen = forced ? null : window.matchMedia(SCREEN);
    this.screen?.addEventListener('change', this.sync);
    this.sync();
  }

  /** Hold the image within SDR: what a photo or a clip can carry. */
  hold(on: boolean): void { this.held = on; this.sync(); }

  /** The window may move to a screen without headroom. */
  private readonly sync = (): void => { this.headroom.value = this.held || this.screen?.matches === false ? 1 : HDR_HEADROOM; };

  dispose(): void { this.screen?.removeEventListener('change', this.sync); }
}
