/**
 * Flame Core v2 volume renderer.
 *
 *  - Light volume (compute, half resolution): transmittance toward the key
 *    light through soot and obstacles (R), once per frame. The raymarch reads
 *    one filtered texel per step instead of marching shadow rays per sample.
 *    C75: fire glow (G), the mean emission of a fixed symmetric neighbourhood,
 *    gathered in the same pass, occluded by solids read block by block.
 *    C76: heat (B) and soot (A) averaged over the 2³ fine block, the low pass
 *    of the sub-voxel sharpening.
 *  - Raymarch (fragment, own pass at `renderScale`): emission from the
 *    blackbody LUT and the reaction rate (blue zone), soot extinction,
 *    single scattering of the key light, ambient; analytic per-step
 *    integration; ray clipped by the scene depth; early exit. C75: fire glow
 *    scattered by smoke, visual density faded toward the open domain faces.
 *    C76: heat and soot sharpened against their low pass, bounded both ways.
 *  - Temporal resolve: linear HDR + opacity, 3×3 neighbourhood clamp.
 *  - Composition: scene · (1 − α) + resolved volume, bloom, ACES output.
 *
 * CPU mirrors: flameShading.ts, temporalBlend.ts. No readback, no React state.
 */
import * as THREE from 'three/webgpu';
import {
  Break,
  Continue,
  Fn,
  If,
  Loop,
  cameraFar,
  cameraNear,
  cameraPosition,
  ceil,
  dot,
  exp,
  float,
  floor,
  fract,
  instanceIndex,
  int,
  interleavedGradientNoise,
  ivec3,
  perspectiveDepthToViewZ,
  max,
  min,
  mix,
  pass,
  positionWorld,
  pow,
  screenCoordinate,
  screenUV,
  select,
  smoothstep,
  texture,
  texture3D,
  textureStore,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { BLACKBODY_LUT_SIZE, BLACKBODY_TEMPERATURE_MAX_K, BLACKBODY_TEMPERATURE_MIN_K, generateBlackbodyLut } from '../../shared/blackbody.ts';
import type { FlameSolver } from '../sim/FlameSolver.ts';
import { DEFAULT_RENDER, EDGE_FADE_TOP_SCALE, FIRE_GLOW_BLOCK, FIRE_GLOW_COOL_BAND, FIRE_GLOW_MAX, FIRE_GLOW_RECEIVER_FLOOR, FIRE_GLOW_RECEIVER_OFFSETS, FIRE_GLOW_TAPS, fireGlowTint,
  SHARPEN_MAX_BOOST, type FlameRenderParams } from './flameShading.ts';
import { temporalVolume, type TemporalVolumeNode } from './TemporalVolumeNode.ts';
import { BLUE_VISIBILITY_EPSILON, CELL_EXIT_EPSILON, OCCUPANCY_BLOCK, PARALLEL_EPSILON, SOOT_VISIBILITY_EPSILON,
  maxCoarseCrossings, occupancyDims, skipSupportsDetail } from './emptySpace.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

export interface FlameVolumeRendererOptions {
  renderer: THREE.WebGPURenderer;
  solver: FlameSolver;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  params?: Partial<FlameRenderParams>;
}

type UniformKey = Exclude<keyof FlameRenderParams, 'raySteps' | 'lightSteps' | 'renderScale' | 'temporalBlend' | 'bloomStrength' | 'bloomRadius' | 'bloomThreshold'>;

export class FlameVolumeRenderer {
  readonly pipeline: THREE.RenderPipeline;
  readonly volumeScene = new THREE.Scene();
  params: FlameRenderParams;

  private readonly renderer: THREE.WebGPURenderer;
  private readonly solver: FlameSolver;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly lightVolume: THREE.Storage3DTexture;
  private readonly lightDims: [number, number, number];
  private lightPass: Node;
  private readonly occupancy: THREE.Storage3DTexture;
  private readonly occupancyRaw: THREE.Storage3DTexture;
  private readonly coarseDims: [number, number, number];
  private readonly occupancyPass: Node;
  private readonly dilationPass: Node;
  private readonly blackbodyLut: THREE.DataTexture;
  private readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshBasicNodeMaterial;
  // Owned: RenderPipeline.dispose() frees only its quad material, not passes.
  private readonly scenePass: THREE.PassNode;
  private readonly volumePass: Node;
  private readonly temporalPass: TemporalVolumeNode;
  private readonly bloomPass: Node;
  private readonly u: Record<UniformKey, Node> & {
    frame: Node; time: Node; boxMin: Node; boxSize: Node; cameraForward: Node; raySteps: Node;
    /** C75: linear RGB tint of the fire glow, from the recipe's colour temperature (CPU). */
    fireGlowTint: Node;
  };
  /** kelvinBase and kelvinPerHeat of the current tint: recomputed only when they change. */
  private readonly tintKelvin: [number, number] = [NaN, NaN];
  /** Scene depth (view z) behind the current fragment, wired into the raymarch. */
  private readonly sceneViewZ: Node;
  private frame = 0;
  private disposed = false;
  /** Reduced motion: keep the raymarch jitter pattern fixed (frame 0). */
  jitterFrozen = false;

  constructor(options: FlameVolumeRendererOptions) {
    this.renderer = options.renderer;
    this.solver = options.solver;
    this.camera = options.camera;
    this.params = { ...DEFAULT_RENDER, ...options.params };

    const dims = this.solver.grid.dims;
    this.coarseDims = occupancyDims(dims);
    const occupancyTexture = (name: string) => {
      const field = new THREE.Storage3DTexture(...this.coarseDims);
      field.name = name;
      field.format = THREE.RedFormat;
      field.type = THREE.FloatType; // r32float: core storage, loads only
      field.minFilter = field.magFilter = THREE.NearestFilter;
      return field;
    };
    this.occupancyRaw = occupancyTexture('core/occupancy-raw');
    this.occupancy = occupancyTexture('core/occupancy');
    this.lightDims = [Math.ceil(dims[0] / 2), Math.ceil(dims[1] / 2), Math.ceil(dims[2] / 2)];
    this.lightVolume = new THREE.Storage3DTexture(...this.lightDims);
    this.lightVolume.name = 'core/light-volume';
    this.lightVolume.format = THREE.RGBAFormat;
    this.lightVolume.type = THREE.HalfFloatType;
    this.lightVolume.minFilter = THREE.LinearFilter;
    this.lightVolume.magFilter = THREE.LinearFilter;
    this.lightVolume.wrapS = THREE.ClampToEdgeWrapping;
    this.lightVolume.wrapT = THREE.ClampToEdgeWrapping;
    this.lightVolume.wrapR = THREE.ClampToEdgeWrapping;

    this.blackbodyLut = new THREE.DataTexture(generateBlackbodyLut(), BLACKBODY_LUT_SIZE, 1, THREE.RGBAFormat, THREE.FloatType);
    this.blackbodyLut.name = 'core/blackbody-lut';
    this.blackbodyLut.minFilter = THREE.LinearFilter;
    this.blackbodyLut.magFilter = THREE.LinearFilter;
    this.blackbodyLut.generateMipmaps = false;
    this.blackbodyLut.needsUpdate = true;

    const bounds = this.solver.bounds;
    const p = this.params;
    const scalarUniforms = {} as Record<UniformKey, Node>;
    for (const key of Object.keys(p) as (keyof FlameRenderParams)[]) {
      const value = p[key];
      if (key === 'raySteps' || key === 'lightSteps' || key === 'renderScale' || key === 'temporalBlend' || key.startsWith('bloom')) continue;
      scalarUniforms[key as UniformKey] = Array.isArray(value) ? uniform(new THREE.Vector3(...value)) : uniform(value as number);
    }
    this.u = {
      ...scalarUniforms,
      frame: uniform(0),
      time: uniform(0),
      boxMin: uniform(bounds.min),
      boxSize: uniform(bounds.size),
      cameraForward: uniform(new THREE.Vector3(0, 0, -1)),
      raySteps: uniform(p.raySteps, 'int'),
      fireGlowTint: uniform(new THREE.Vector3(1, 1, 1)),
    };

    // The scene pass comes first: the raymarch clips rays by its depth.
    const scenePass = pass(options.scene, this.camera);
    this.scenePass = scenePass;
    // Sample the scene depth at this fragment's screen position, not at the box UVs.
    this.sceneViewZ = perspectiveDepthToViewZ(scenePass.getTextureNode('depth').sample(screenUV), cameraNear, cameraFar);
    this.occupancyPass = this.buildOccupancyPass();
    this.dilationPass = this.buildDilationPass();
    this.lightPass = this.buildLightPass();
    this.material = this.buildMaterial();

    const box = new THREE.BoxGeometry(bounds.size.x, bounds.size.y, bounds.size.z);
    this.mesh = new THREE.Mesh(box, this.material);
    this.mesh.position.copy(bounds.min).addScaledVector(bounds.size, 0.5);
    this.mesh.frustumCulled = false;
    this.volumeScene.add(this.mesh);

    // The volume alone, in its own scene, at reduced resolution.
    this.volumePass = pass(this.volumeScene, this.camera);
    this.volumePass.setResolutionScale(p.renderScale);
    this.temporalPass = temporalVolume(this.volumePass.getTextureNode(), this.camera, bounds.min, bounds.size);
    this.bloomPass = bloom(this.temporalPass);
    this.bloomPass.setResolutionScale(0.5);
    this.applyBloom();
    const volume = this.temporalPass;
    const composite = scenePass.rgb.mul(float(1).sub(volume.a)).add(volume.rgb).add(this.bloomPass.rgb);
    this.pipeline = new THREE.RenderPipeline(this.renderer);
    this.pipeline.outputNode = vec4(composite, 1);
  }

  setParams(patch: Partial<FlameRenderParams>): void {
    const previousLightSteps = this.params.lightSteps;
    // Explicit look edits invalidate history; governor no-op patches do not.
    if ((Object.keys(patch) as (keyof FlameRenderParams)[]).some((key) => patch[key] !== this.params[key])) {
      this.temporalPass.resetHistory();
    }
    this.params = { ...this.params, ...patch };
    if (patch.renderScale !== undefined) this.volumePass.setResolutionScale(this.params.renderScale);
    // The light march length is unrolled in the kernel: rebuild it (one new
    // compute pipeline, compiled on next use) only when it actually changes.
    const lightSteps = Math.max(1, Math.round(this.params.lightSteps));
    if (lightSteps !== previousLightSteps) {
      this.params.lightSteps = lightSteps;
      this.lightPass.dispose?.();
      this.lightPass = this.buildLightPass();
    }
    this.applyBloom();
  }

  /** Light-volume compute pass, exposed for pipeline warm-up. */
  get lightComputePass(): Node {
    return this.lightPass;
  }

  /**
   * C72: restart the jitter sequence and drop the temporal history, so the
   * images after a scene reset do not depend on the frames rendered before it.
   */
  resetSequence(): void {
    this.frame = 0;
    this.temporalPass.resetHistory();
  }

  /** Light volume + composited frame. Call once per animation frame. */
  render(time: number): void {
    if (this.disposed) return;
    const p = this.params;
    for (const key of Object.keys(this.u) as (keyof FlameVolumeRenderer['u'])[]) {
      if (!(key in p)) continue;
      const value = p[key as keyof FlameRenderParams];
      const node = this.u[key];
      if (Array.isArray(value)) node.value.set(value[0], value[1], value[2]);
      else node.value = value;
    }
    const light = new THREE.Vector3(...p.lightDirection).normalize();
    this.u.lightDirection.value.copy(light);
    this.u.raySteps.value = Math.max(8, Math.round(p.raySteps));
    this.u.frame.value = this.jitterFrozen ? 0 : this.frame++ % 4096;
    this.u.time.value = time;
    if (p.kelvinBase !== this.tintKelvin[0] || p.kelvinPerHeat !== this.tintKelvin[1]) {
      this.tintKelvin[0] = p.kelvinBase; this.tintKelvin[1] = p.kelvinPerHeat;
      const tint = fireGlowTint(p);
      this.u.fireGlowTint.value.set(tint[0], tint[1], tint[2]);
    }
    // The fixed 3×3×3 halo cannot cover larger displacement. Fall back to
    // the original march (and no occupancy dispatches) for those look edits.
    this.u.emptySpaceSkip.value = p.emptySpaceSkip === 1 && skipSupportsDetail(p.detailAmplitude) ? 1 : 0;
    this.camera.getWorldDirection(this.u.cameraForward.value);
    this.temporalPass.prepare(time, p.temporalBlend, this.jitterFrozen);
    if (this.u.emptySpaceSkip.value === 1) {
      this.renderer.compute(this.occupancyPass);
      this.renderer.compute(this.dilationPass);
    }
    this.renderer.compute(this.lightPass);
    this.pipeline.render();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.volumeScene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.bloomPass.dispose?.();
    this.temporalPass.dispose();
    this.volumePass.dispose?.();
    this.scenePass.dispose();
    this.pipeline.dispose?.();
    this.lightPass.dispose?.();
    this.occupancyPass.dispose?.();
    this.dilationPass.dispose?.();
    this.occupancyRaw.dispose();
    this.occupancy.dispose();
    this.lightVolume.dispose();
    this.blackbodyLut.dispose();
  }

  // ---------------------------------------------------------------------------

  private applyBloom(): void {
    if (!this.bloomPass) return;
    this.bloomPass.strength.value = this.params.bloomStrength;
    this.bloomPass.radius.value = this.params.bloomRadius;
    this.bloomPass.threshold.value = this.params.bloomThreshold;
  }

  /** Box exit distance from p along direction d (d may have zero components). */
  private exitDistance(origin: Node, direction: Node): Node {
    const inv = vec3(1).div(select(direction.abs().lessThan(vec3(1e-6)) as Node, vec3(1e-6), direction));
    const t0 = this.u.boxMin.sub(origin).mul(inv);
    const t1 = this.u.boxMin.add(this.u.boxSize).sub(origin).mul(inv);
    const tMax: Node = max(t0, t1);
    return min(tMax.x, min(tMax.y, tMax.z)).max(0);
  }

  /**
   * C75 fade of the visual density toward the open faces, at a box coordinate.
   * A face fades when the solver opens it and its boundary cell is not solid
   * (one extra solid-mask read, only inside the band). The floor never fades.
   * Mirror: edgeFadeFactor. Callers test the `edgeFade` switch first.
   */
  private edgeFadeAt(uvw: Node): Node {
    const solver = this.solver, dims = solver.grid.dims;
    const fade = float(1).toVar();
    const face = (distance: Node, reach: Node, open: Node, boundaryUvw: Node) => {
      If(open.greaterThan(0.5).and(distance.lessThan(reach)), () => {
        const solid = texture3D(solver.solidMask, boundaryUvw, 0).r.clamp(0, 1);
        fade.mulAssign(mix(smoothstep(0, reach, distance), float(1), solid));
      });
    };
    const side = this.u.edgeFadeCells, { topOpen, sidesOpen } = solver.uniforms;
    const top = float(1).sub(uvw.y).mul(dims[1]);
    const x0 = uvw.x.mul(dims[0]), x1 = float(1).sub(uvw.x).mul(dims[0]);
    const z0 = uvw.z.mul(dims[2]), z1 = float(1).sub(uvw.z).mul(dims[2]);
    // Most samples are far from every face: one test skips the five bands.
    If(min(top.div(EDGE_FADE_TOP_SCALE), min(min(x0, x1), min(z0, z1))).lessThan(side), () => {
      face(top, side.mul(EDGE_FADE_TOP_SCALE), topOpen, vec3(uvw.x, 1 - 0.5 / dims[1], uvw.z));
      face(x0, side, sidesOpen, vec3(0.5 / dims[0], uvw.y, uvw.z));
      face(x1, side, sidesOpen, vec3(1 - 0.5 / dims[0], uvw.y, uvw.z));
      face(z0, side, sidesOpen, vec3(uvw.x, uvw.y, 0.5 / dims[2]));
      face(z1, side, sidesOpen, vec3(uvw.x, uvw.y, 1 - 0.5 / dims[2]));
    });
    return fade;
  }

  private buildLightPass(): Node {
    const dims = this.lightDims;
    const solver = this.solver;
    const steps = this.params.lightSteps;
    const fine = solver.grid.dims;
    return Fn(() => {
      const index = instanceIndex;
      const c = ivec3(int(index.mod(dims[0])), int(index.div(dims[0]).mod(dims[1])), int(index.div(dims[0] * dims[1])));
      const uvw = vec3(c).add(0.5).div(vec3(dims[0], dims[1], dims[2]));
      const origin = this.u.boxMin.add(uvw.mul(this.u.boxSize));
      const direction = this.u.lightDirection;
      const distance = this.exitDistance(origin, direction);
      const ds = distance.div(steps);
      const depth = float(0).toVar();
      for (let i = 0; i < steps; i += 1) {
        const position = origin.add(direction.mul(ds.mul(i + 0.5)));
        const sampleUvw = position.sub(this.u.boxMin).div(this.u.boxSize);
        const soot = texture3D(solver.scalars, sampleUvw, 0).z.toVar();
        const solid = texture3D(solver.solidMask, sampleUvw, 0).r;
        // C75: the shadow sees the same faded density as the raymarch (solids are not faded).
        If(this.u.edgeFade.greaterThan(0.5), () => { soot.mulAssign(this.edgeFadeAt(sampleUvw)); });
        depth.addAssign(soot.mul(this.u.sootExtinction).add(solid.mul(60)).mul(ds));
      }
      // C75 fire glow (mirror: fireGlowGather): weighted mean of the emission over a
      // fixed symmetric neighbourhood. No history; skipped entirely when the gain is 0.
      const glow = float(0).toVar();
      // Only voxels whose filtered texel can serve smoke pay for the gather (mirror: fireGlowNeeded).
      const nearSoot = float(0).toVar();
      If(this.u.fireGlow.greaterThan(0), () => {
        for (const offset of FIRE_GLOW_RECEIVER_OFFSETS) {
          nearSoot.assign(max(nearSoot, texture3D(solver.scalars, uvw.add(vec3(offset[0] / fine[0], offset[1] / fine[1], offset[2] / fine[2])), 0).z));
        }
      });
      If(nearSoot.mul(solver.grid.cellSize).mul(this.u.sootExtinction).greaterThan(FIRE_GLOW_RECEIVER_FLOOR), () => {
        const u = this.u;
        const fineDims = vec3(fine[0], fine[1], fine[2]);
        const receiver = uvw.mul(fineDims);
        const ownBlock = floor(receiver.div(FIRE_GLOW_BLOCK));
        for (const tap of FIRE_GLOW_TAPS) {
          const visibility = float(1).toVar();
          const direction = vec3(...tap.direction).mul(u.fireGlowRadius);
          let previous = 0;
          for (const fraction of tap.fractions) {
            const at = (f: number) => uvw.add(vec3(tap.direction[0] * f / fine[0], tap.direction[1] * f / fine[1], tap.direction[2] * f / fine[2]).mul(u.fireGlowRadius));
            // Path occlusion (mirror: fireGlowGather): blocks of the light volume read less than one
            // block apart, so no one-cell wall is stepped over; the receiver's own block is not read.
            // A read past the box reads the clamped edge; the sample there is outside and counts zero.
            const span = fraction - previous, start = previous;
            const reads = int(floor(u.fireGlowRadius.mul(span / FIRE_GLOW_BLOCK))).add(1);
            Loop({ start: int(1), end: reads, type: 'int', condition: '<=' }, ({ i }: { i: Node }) => {
              const block = floor(receiver.add(direction.mul(float(i).div(float(reads)).mul(span).add(start))).div(FIRE_GLOW_BLOCK));
              const meanSolid = texture3D(solver.solidMask, block.add(0.5).mul(FIRE_GLOW_BLOCK).div(fineDims), 0).r;
              const away = dot(block.sub(ownBlock).abs(), vec3(1)).greaterThan(0.5);
              visibility.mulAssign(select(away, float(1).sub(meanSolid.mul(FIRE_GLOW_BLOCK ** 3).clamp(0, 1)), float(1)));
            });
            const position: Node = at(fraction);
            const inside = min(position.x, min(position.y, position.z)).greaterThanEqual(0)
              .and(max(position.x, max(position.y, position.z)).lessThanEqual(1));
            const s = texture3D(solver.scalars, position, 0);
            const emission = u.exposure.mul(pow(s.y.sub(u.heatFloor).max(0), u.emissionGamma))
              .mul(u.sootExtinction.mul(s.z.max(0)).mul(float(1).sub(u.smokeAlbedo)).add(u.gasGlow));
            glow.addAssign(select(inside, emission.mul(visibility).mul(tap.weight), float(0)));
            previous = fraction;
          }
        }
      });
      // C76 low pass (mirror: sharpenBlockMean): at the voxel centre, the shared corner of its
      // 2³ fine cells, one trilinear read is their mean. Skipped when the gain is 0 (B, A unread).
      const low = vec2(0, 0).toVar();
      If(this.u.sharpen.greaterThan(0), () => { low.assign(texture3D(solver.scalars, uvw, 0).yz); });
      textureStore(this.lightVolume, c, vec4(exp(depth.negate()), glow.min(FIRE_GLOW_MAX), low.x, low.y)).toWriteOnly();
    })().compute(dims[0] * dims[1] * dims[2]).setName('core/light-volume');
  }

  /** Max over 4³ fine cells; one output storage texture, sampled inputs.
   * The solid mask participates to preserve the ray's obstacle early exit. */
  private buildOccupancyPass(): Node {
    const d = this.coarseDims, fine = this.solver.grid.dims;
    return Fn(() => {
      const i = instanceIndex;
      const c: Node = ivec3(int(i.mod(d[0])), int(i.div(d[0]).mod(d[1])), int(i.div(d[0] * d[1])));
      const occupied = float(0).toVar();
      // C76: a sharpened sample never exceeds fine · (1 + SHARPEN_MAX_BOOST); judge the block with
      // that margin so the skip stays conservative (mirror: sharpenOccupancyScale). 1 at gain 0.
      const boost = select(this.u.sharpen.greaterThan(0), float(1 + SHARPEN_MAX_BOOST), float(1));
      Loop({ start: int(0), end: int(64), type: 'int', condition: '<' }, ({ i: tap }: { i: Node }) => {
        const offset = ivec3(tap.mod(4), tap.div(4).mod(4), tap.div(16));
        const coord = c.mul(OCCUPANCY_BLOCK).add(offset).min(ivec3(fine[0] - 1, fine[1] - 1, fine[2] - 1));
        const s: Node = texture3D(this.solver.scalars).load(coord).level(float(0));
        const solid = texture3D(this.solver.solidMask).load(coord).level(float(0)).r;
        const visible = s.z.max(0).mul(boost).mul(this.u.sootExtinction).mul(this.solver.grid.cellSize).greaterThan(SOOT_VISIBILITY_EPSILON)
          .or(s.y.mul(boost).greaterThan(this.u.heatFloor))
          .or(s.w.max(0).mul(this.u.blueStrength).greaterThan(BLUE_VISIBILITY_EPSILON))
          .or(solid.greaterThan(0));
        occupied.assign(max(occupied, select(visible, float(1), float(0))));
      });
      textureStore(this.occupancyRaw, c, vec4(occupied, 0, 0, 0)).toWriteOnly();
    })().compute(d[0] * d[1] * d[2]).setName('core/occupancy-reduce');
  }

  /** One coarse-cell halo covers trilinear support + detail displacement. */
  private buildDilationPass(): Node {
    const d = this.coarseDims;
    return Fn(() => {
      const i = instanceIndex;
      const c: Node = ivec3(int(i.mod(d[0])), int(i.div(d[0]).mod(d[1])), int(i.div(d[0] * d[1])));
      const occupied = float(0).toVar();
      for (let z = -1; z <= 1; z++) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
        const coord = c.add(ivec3(x, y, z)).clamp(ivec3(0), ivec3(d[0] - 1, d[1] - 1, d[2] - 1));
        occupied.assign(max(occupied, texture3D(this.occupancyRaw).load(coord).level(float(0)).r));
      }
      textureStore(this.occupancy, c, vec4(occupied, 0, 0, 0)).toWriteOnly();
    })().compute(d[0] * d[1] * d[2]).setName('core/occupancy-dilate');
  }

  private buildMaterial(): THREE.MeshBasicNodeMaterial {
    const solver = this.solver;
    const u = this.u;
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: false });
    material.name = 'core/flame-volume';
    material.blending = THREE.CustomBlending;
    material.blendEquation = THREE.AddEquation;
    material.blendSrc = THREE.OneFactor;
    material.blendDst = THREE.OneMinusSrcAlphaFactor;
    material.blendEquationAlpha = THREE.AddEquation;
    material.blendSrcAlpha = THREE.OneFactor;
    material.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;

    const kelvinRange = BLACKBODY_TEMPERATURE_MAX_K - BLACKBODY_TEMPERATURE_MIN_K;
    material.fragmentNode = Fn(() => {
      const origin = cameraPosition;
      const direction = positionWorld.sub(cameraPosition).normalize();
      const inv = vec3(1).div(select(direction.abs().lessThan(vec3(1e-6)) as Node, vec3(1e-6), direction));
      const t0 = u.boxMin.sub(origin).mul(inv);
      const t1 = u.boxMin.add(u.boxSize).sub(origin).mul(inv);
      const near: Node = min(t0, t1);
      const far: Node = max(t0, t1);
      const tNear = max(near.x, max(near.y, near.z)).max(0);
      const tBox = min(far.x, min(far.y, far.z));
      // Clip by the opaque scene: view z → distance along this ray.
      const viewZ = this.sceneViewZ;
      const tScene = viewZ.negate().div(max(dot(direction, u.cameraForward), 1e-4));
      const tFar = min(tBox, tScene);
      const steps = u.raySteps;
      const ds = tFar.sub(tNear).max(0).div(float(steps));
      const jitter = fract(interleavedGradientNoise(screenCoordinate.xy.add(vec2(float(u.frame).mul(5.588238), float(u.frame).mul(3.1416)))));
      const t = tNear.add(ds.mul(jitter)).toVar();
      const radiance = vec3(0).toVar();
      const transmittance = float(1).toVar();
      const cosTheta = dot(direction, u.lightDirection);
      const g = u.anisotropy;
      const phase = float(1).sub(g.mul(g)).div(pow(float(1).add(g.mul(g)).sub(g.mul(2).mul(cosTheta)), 1.5).mul(4 * Math.PI));
      const cellUvw = vec3(solver.grid.cellSize).div(u.boxSize);

      const shadeStep = () => {
        const position = origin.add(direction.mul(t));
        const uvw = position.sub(u.boxMin).div(u.boxSize);
        const detail = texture3D(solver.noise, position.mul(u.detailScale).add(vec3(0, u.time.mul(u.detailRise).mul(u.detailScale).negate(), 0)), 0).xyz.sub(0.5);
        const warped = uvw.add(detail.mul(cellUvw).mul(u.detailAmplitude));
        const s = texture3D(solver.scalars, warped, 0);
        const heat = s.y.toVar();
        const soot = s.z.max(0).toVar();
        // C76 sub-voxel sharpening (mirror: sharpenScalar), low pass read at the same displaced
        // coordinate: x + clamp(gain · (x − low), −x, SHARPEN_MAX_BOOST · x). Gain 0: untouched.
        If(u.sharpen.greaterThan(0), () => {
          const low = texture3D(this.lightVolume, warped, 0);
          const sharpen = (fine: Node, blurred: Node) => {
            const x = fine.max(0);
            return x.add(u.sharpen.mul(x.sub(blurred.max(0))).clamp(x.negate(), x.mul(SHARPEN_MAX_BOOST)));
          };
          heat.assign(sharpen(heat, low.b));
          soot.assign(sharpen(soot, low.a));
        });
        const reaction = s.w.max(0);
        // Inside an obstacle: stop marching; the opaque prop behind is shaded by the scene pass.
        If(texture3D(solver.solidMask, uvw, 0).r.greaterThan(0.5), () => {
          Break();
        });

        const lut = u.kelvinBase.add(heat.max(0).mul(u.kelvinPerHeat)).sub(BLACKBODY_TEMPERATURE_MIN_K).div(kelvinRange).clamp(0, 1);
        const chroma = texture(this.blackbodyLut, vec2(lut, 0.5)).rgb;
        const sigmaT = u.sootExtinction.mul(soot).toVar();
        const radianceB = u.exposure.mul(pow(heat.sub(u.heatFloor).max(0), u.emissionGamma));
        const intensity = radianceB.mul(sigmaT.mul(float(1).sub(u.smokeAlbedo)).add(u.gasGlow));
        const blue = u.blueColor.mul(u.blueStrength.mul(reaction).mul(float(1).sub(smoothstep(0, u.blueSootCut, soot))));
        const light = texture3D(this.lightVolume, uvw, 0);
        const lightT = light.r;
        const scatter = u.lightColor.mul(lightT.mul(phase)).add(u.ambientColor).mul(sigmaT.mul(u.smokeAlbedo));
        const source = chroma.mul(intensity).add(blue).add(scatter).toVar();
        // C75: fire glow scattered by cool smoke, not by the emitting flame body (mirror: fireGlowSource).
        // Gain 0 leaves the source untouched.
        If(u.fireGlow.greaterThan(0), () => {
          const cool = float(1).sub(smoothstep(u.heatFloor, u.heatFloor.add(FIRE_GLOW_COOL_BAND), heat));
          source.addAssign(u.fireGlowTint.mul(u.fireGlow.mul(light.g).mul(sigmaT).mul(u.smokeAlbedo).mul(cool)));
        });
        // C75: every term is linear in the visual density, so fading σ_t and the source fades the medium.
        If(u.edgeFade.greaterThan(0.5), () => {
          const fade = this.edgeFadeAt(uvw);
          sigmaT.mulAssign(fade);
          source.mulAssign(fade);
        });
        const stepT = exp(sigmaT.mul(ds).negate());
        // ∫ T·S over the step for constant S: S·(1 − e^(−σ·ds))/σ, → S·ds as σ → 0.
        const weight = select(sigmaT.greaterThan(1e-4), float(1).sub(stepT).div(sigmaT), ds);
        radiance.addAssign(source.mul(weight).mul(transmittance));
        transmittance.mulAssign(stepT);
        t.addAssign(ds);
        If(transmittance.lessThan(0.01), () => { Break(); });
      };

      If(u.emptySpaceSkip.lessThan(0.5), () => {
        // Rollback: original loop, sample positions, jitter and early exit.
        Loop({ start: int(0), end: steps, type: 'int', condition: '<' }, shadeStep);
      }).Else(() => {
        const sample = int(0).toVar();
        const coarseSize = OCCUPANCY_BLOCK * solver.grid.cellSize;
        const coarseDirection = direction.div(coarseSize);
        Loop({ start: int(0), end: steps.add(maxCoarseCrossings(this.coarseDims)), type: 'int', condition: '<' }, () => {
          If(sample.greaterThanEqual(steps), () => { Break(); });
          const coarsePosition: Node = origin.add(direction.mul(t)).sub(u.boxMin).div(coarseSize).toVar();
          const c: Node = (ivec3(floor(coarsePosition) as Node) as Node).clamp(ivec3(0), ivec3(...this.coarseDims).sub(1));
          If(texture3D(this.occupancy).load(c).level(float(0)).r.lessThan(0.5), () => {
            const boundary = floor(coarsePosition).add(select(coarseDirection.greaterThan(vec3(0)) as Node, vec3(1), vec3(0)));
            // No division by zero / 0×infinity at axis-aligned boundaries.
            const parallel: Node = coarseDirection.abs().lessThan(vec3(PARALLEL_EPSILON));
            const safeDirection = select(parallel, vec3(1), coarseDirection);
            const distances: Node = select(parallel, vec3(1e30), boundary.sub(coarsePosition).div(safeDirection));
            const distance = min(distances.x, min(distances.y, distances.z)).max(0);
            const count = (int(ceil(distance.add(CELL_EXIT_EPSILON * coarseSize).div(ds.max(1e-12)))) as Node).max(1);
            // Snap forward to the SAME jittered ds lattice, never restart it
            // at a cell boundary (that would change all occupied samples).
            t.addAssign(float(count).mul(ds));
            sample.addAssign(count);
            Continue();
          });
          shadeStep();
          sample.addAssign(1);
        });
      });

      return vec4(radiance, float(1).sub(transmittance));
    })();
    // Keep the material unaffected by scene fog/tone mapping in its own pass.
    material.fog = false;
    material.toneMapped = false;
    return material;
  }
}
