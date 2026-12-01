/**
 * C127 bench only: the detail noise as the GPU computes it, at given coordinates, outside any frame.
 * Never imported by the studio or by the engine: scripts/refonte/c127-detail-noise-parity.mjs loads it
 * in the bench page, with the frame loop stopped, and judges what it reads back on CPU.
 *
 * Three kernels are drawn, one pixel per coordinate, into a float target that is read back once:
 *   lattice  the production kernel (latticeDetailNode), on lattices built as the renderer builds them;
 *   volume   the read it replaces: the solver's 64³ noise volume through its sampler;
 *   legacy   the kernel as first delivered (half texel subtracted before the wrap): a control that
 *            must be caught at large coordinates, or the sweep proves nothing.
 * The coordinates reach the shader as uniforms: exactly the single-precision values the CPU judges.
 */
import * as THREE from 'three/webgpu';
import { Fn, floor, fract, int, mix, screenCoordinate, texture3D, uniformArray, vec4 } from 'three/tsl';
import type { FlameCore } from '../core/FlameCore.ts';
import { NOISE_FBM_PERIODS, NOISE_FBM_WEIGHTS, NOISE_SIZE } from '../core/noise.ts';
import { createDetailLattices, latticeDetailNode, type DetailLattices } from '../core/render/detailLattice.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/** Coordinates per draw: the width of the target, and of the uniform array. */
export const PROBE_BATCH = 256;
export const PROBE_KERNELS = ['lattice', 'volume', 'legacy'] as const;
export type ProbeKernel = typeof PROBE_KERNELS[number];

/** The kernel of commit 0581732: the volume's half texel subtracted BEFORE the coordinate is wrapped. */
function legacyLatticeNode(lattices: DetailLattices, coordinate: Node): Node {
  const quintic = (t: Node): Node => t.mul(t).mul(t).mul(t.mul(t.mul(6).sub(15)).add(10));
  const band = (index: 0 | 1): Node => {
    const period = NOISE_FBM_PERIODS[index], samples = NOISE_SIZE / period;
    const x = fract(coordinate.sub(0.5 / NOISE_SIZE)).mul(period).toVar();
    const cell = floor(x).toVar();
    const a = x.sub(cell).mul(samples).toVar();
    const k = floor(a).toVar();
    const fade = mix(quintic(k.div(samples)), quintic(k.add(1).div(samples)), a.sub(k));
    return texture3D(lattices[index], cell.add(fade).add(0.5).div(period), 0).xyz.mul(NOISE_FBM_WEIGHTS[index]);
  };
  return band(0).add(band(1)).sub(0.5);
}

/**
 * Noise minus 0.5 (r, g, b per coordinate) for each kernel, at `coordinates` (x, y, z triples).
 * One explicit readback per draw, on the page's own renderer; everything created here is released.
 */
export async function probeDetailNoise(core: FlameCore, coordinates: ArrayLike<number>): Promise<Record<ProbeKernel, number[]>> {
  if (core.isRunning) throw new Error('Sonde du bruit de détail : arrêter la boucle d’images d’abord.');
  const renderer = core.renderer as unknown as THREE.WebGPURenderer;
  const noise = (core as unknown as { solver: { noise: THREE.Data3DTexture } }).solver.noise;
  const count = Math.floor(coordinates.length / 3);
  const lattices = createDetailLattices();
  const slots = Array.from({ length: PROBE_BATCH }, () => new THREE.Vector3());
  const input = uniformArray(slots, 'vec3');
  const target = new THREE.RenderTarget(PROBE_BATCH, 1, { type: THREE.FloatType, depthBuffer: false });
  target.texture.minFilter = target.texture.magFilter = THREE.NearestFilter;
  target.texture.generateMipmaps = false;
  const kernels: Record<ProbeKernel, (coordinate: Node) => Node> = {
    lattice: (coordinate) => latticeDetailNode(lattices, coordinate),
    volume: (coordinate) => texture3D(noise, coordinate, 0).xyz.sub(0.5),
    legacy: (coordinate) => legacyLatticeNode(lattices, coordinate),
  };
  const quads = Object.fromEntries(PROBE_KERNELS.map((name) => {
    const material = new THREE.NodeMaterial();
    material.name = `bench/detail-noise-${name}`;
    material.depthTest = material.depthWrite = false;
    material.blending = THREE.NoBlending;
    material.fragmentNode = Fn(() => vec4(kernels[name](input.element(int(screenCoordinate.x))), 1))();
    return [name, new THREE.QuadMesh(material)];
  })) as Record<ProbeKernel, THREE.QuadMesh>;
  const out = Object.fromEntries(PROBE_KERNELS.map((name) => [name, [] as number[]])) as Record<ProbeKernel, number[]>;
  const state = THREE.RendererUtils.saveRendererState(renderer);
  try {
    renderer.setMRT(null);
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputColorSpace = THREE.ColorManagement.workingColorSpace;
    for (let start = 0; start < count; start += PROBE_BATCH) {
      const size = Math.min(PROBE_BATCH, count - start);
      for (let i = 0; i < PROBE_BATCH; i += 1) {
        const at = 3 * (start + Math.min(i, size - 1));
        slots[i].set(coordinates[at], coordinates[at + 1], coordinates[at + 2]);
      }
      for (const name of PROBE_KERNELS) {
        renderer.setRenderTarget(target);
        renderer.autoClear = true;
        quads[name].render(renderer);
        renderer.setRenderTarget(null);
        const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, PROBE_BATCH, 1) as Float32Array;
        for (let i = 0; i < size; i += 1) out[name].push(pixels[4 * i], pixels[4 * i + 1], pixels[4 * i + 2]);
      }
    }
  } finally {
    THREE.RendererUtils.restoreRendererState(renderer, state);
    for (const name of PROBE_KERNELS) (quads[name].material as THREE.Material).dispose();
    for (const lattice of lattices) lattice.dispose();
    target.dispose();
  }
  return out;
}
