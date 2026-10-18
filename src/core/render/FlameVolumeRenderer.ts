/**
 * Flame Core v2 volume renderer.
 *
 *  - Light volume (compute, half resolution): transmittance toward the key
 *    light through soot and obstacles, once per frame. The raymarch reads one
 *    filtered texel per step instead of marching shadow rays per sample.
 *  - Raymarch (fragment, own pass at `renderScale`): emission from the
 *    blackbody LUT and the reaction rate (blue zone), soot extinction,
 *    single scattering of the key light, ambient; analytic per-step
 *    integration; ray clipped by the scene depth; early exit.
 *  - Temporal resolve: linear HDR + opacity, 3×3 neighbourhood clamp.
 *  - Composition: scene · (1 − α) + resolved volume, bloom, ACES output.
 *
 * CPU mirrors: flameShading.ts, temporalBlend.ts. No readback, no React state.
 */
import * as THREE from 'three/webgpu';
import {
  Break,
  Fn,
  If,
  Loop,
  cameraPosition,
  dot,
  exp,
  float,
  fract,
  instanceIndex,
  int,
  interleavedGradientNoise,
  ivec3,
  max,
  min,
  pass,
  positionWorld,
  pow,
  screenCoordinate,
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
import { BLACKBODY_LUT_SIZE, BLACKBODY_TEMPERATURE_MAX_K, BLACKBODY_TEMPERATURE_MIN_K, generateBlackbodyLut } from '../../volume/blackbody.ts';
import type { FlameSolver } from '../sim/FlameSolver.ts';
import { DEFAULT_RENDER, type FlameRenderParams } from './flameShading.ts';
import { temporalVolume, type TemporalVolumeNode } from './TemporalVolumeNode.ts';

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
  private readonly blackbodyLut: THREE.DataTexture;
  private readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshBasicNodeMaterial;
  private readonly volumePass: Node;
  private readonly temporalPass: TemporalVolumeNode;
  private readonly bloomPass: Node;
  private readonly u: Record<UniformKey, Node> & {
    frame: Node; time: Node; boxMin: Node; boxSize: Node; cameraForward: Node; raySteps: Node;
  };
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
    };

    // The scene pass comes first: the raymarch clips rays by its depth.
    const scenePass = pass(options.scene, this.camera);
    this.sceneViewZ = scenePass.getViewZNode();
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
    this.camera.getWorldDirection(this.u.cameraForward.value);
    this.temporalPass.prepare(time, p.temporalBlend, this.jitterFrozen);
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
    this.pipeline.dispose?.();
    this.lightPass.dispose?.();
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

  private buildLightPass(): Node {
    const dims = this.lightDims;
    const solver = this.solver;
    const steps = this.params.lightSteps;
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
        const soot = texture3D(solver.scalars, sampleUvw, 0).z;
        const solid = texture3D(solver.solidMask, sampleUvw, 0).r;
        depth.addAssign(soot.mul(this.u.sootExtinction).add(solid.mul(60)).mul(ds));
      }
      textureStore(this.lightVolume, c, vec4(exp(depth.negate()), 0, 0, 1)).toWriteOnly();
    })().compute(dims[0] * dims[1] * dims[2]).setName('core/light-volume');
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

      Loop({ start: int(0), end: steps, type: 'int', condition: '<' }, () => {
        const position = origin.add(direction.mul(t));
        const uvw = position.sub(u.boxMin).div(u.boxSize);
        const detail = texture3D(solver.noise, position.mul(u.detailScale).add(vec3(0, u.time.mul(u.detailRise).mul(u.detailScale).negate(), 0)), 0).xyz.sub(0.5);
        const warped = uvw.add(detail.mul(cellUvw).mul(u.detailAmplitude));
        const s = texture3D(solver.scalars, warped, 0);
        const heat = s.y;
        const soot = s.z.max(0);
        const reaction = s.w.max(0);
        // Inside an obstacle: stop marching; the opaque prop behind is shaded by the scene pass.
        If(texture3D(solver.solidMask, uvw, 0).r.greaterThan(0.5), () => {
          Break();
        });

        const lut = u.kelvinBase.add(heat.max(0).mul(u.kelvinPerHeat)).sub(BLACKBODY_TEMPERATURE_MIN_K).div(kelvinRange).clamp(0, 1);
        const chroma = texture(this.blackbodyLut, vec2(lut, 0.5)).rgb;
        const sigmaT = u.sootExtinction.mul(soot);
        const radianceB = u.exposure.mul(pow(heat.sub(u.heatFloor).max(0), u.emissionGamma));
        const intensity = radianceB.mul(sigmaT.mul(float(1).sub(u.smokeAlbedo)).add(u.gasGlow));
        const blue = u.blueColor.mul(u.blueStrength.mul(reaction).mul(float(1).sub(smoothstep(0, u.blueSootCut, soot))));
        const lightT = texture3D(this.lightVolume, uvw, 0).r;
        const scatter = u.lightColor.mul(lightT.mul(phase)).add(u.ambientColor).mul(sigmaT.mul(u.smokeAlbedo));
        const source = chroma.mul(intensity).add(blue).add(scatter);
        const stepT = exp(sigmaT.mul(ds).negate());
        // ∫ T·S over the step for constant S: S·(1 − e^(−σ·ds))/σ, → S·ds as σ → 0.
        const weight = select(sigmaT.greaterThan(1e-4), float(1).sub(stepT).div(sigmaT), ds);
        radiance.addAssign(source.mul(weight).mul(transmittance));
        transmittance.mulAssign(stepT);
        t.addAssign(ds);
        If(transmittance.lessThan(0.01), () => { Break(); });
      });

      return vec4(radiance, float(1).sub(transmittance));
    })();
    // Keep the material unaffected by scene fog/tone mapping in its own pass.
    material.fog = false;
    material.toneMapped = false;
    return material;
  }
}
