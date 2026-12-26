/** Linear HDR volume resolve, before bloom/composition. One fragment pass,
 * two RGBA16F ping-pong targets at the exact size of the source volume pass.
 * Static camera: exact integer texel load (bit-identical).
 * Moving camera: 3D volume-midpoint camera reprojection into previous frame
 * with bilinear lookup and 3×3 neighbourhood clamp (eliminates orbit shimmer).
 * No scene colour in history, no readback, no compute/storage bindings.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, If, NodeUpdateType, dot, float, ivec2, length, max, min, mix, nodeObject, passTexture, select, smoothstep, texture, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { boundedTemporalBlend, TemporalHistory, WEAVE_EDGE } from './temporalBlend.ts';

// r185 TSL's dynamic node API stays confined to this alias.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

// These r185 runtime methods are missing from @types/three 0.185.4.
interface EffectBuilder extends THREE.NodeBuilder {
  getNodeProperties(node: THREE.Node): Record<string, Node>;
  getSharedContext(): unknown;
}

export class TemporalVolumeNode extends THREE.TempNode<'vec4'> {
  static get type(): string { return 'TemporalVolumeNode'; }
  readonly inputNode: Node;
  private readonly output: Node;
  private readonly previous: Node;
  private readonly weight = uniform(0);
  /** C219: 1 removes the weave of the ray steps, 0 is the picture of before. */
  readonly weave = uniform(1);
  private readonly reprojectActive = uniform(0);
  private readonly size = uniform(new THREE.Vector2(1, 1));
  private readonly invViewProjection = uniform(new THREE.Matrix4());
  private readonly prevViewProjection = uniform(new THREE.Matrix4());
  private readonly boxMin: Node;
  private readonly boxSize: Node;
  private readonly targets = [0, 1].map((index) => {
    const target = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    target.texture.name = `core/temporal-volume-${index}`;
    return target;
  });
  private readonly material = new THREE.NodeMaterial();
  private readonly quad = new THREE.QuadMesh(this.material);
  private readonly viewProjection = new THREE.Matrix4();
  private readonly invMatrix = new THREE.Matrix4();
  private readonly history: TemporalHistory;
  private writeIndex = 0;
  private blend = 0.8;
  private reducedMotion = false;
  private time = 0;
  private disposed = false;
  private readonly camera: THREE.PerspectiveCamera;
  private rendererState?: ReturnType<typeof THREE.RendererUtils.saveRendererState>;

  constructor(input: Node, camera: THREE.PerspectiveCamera, boxMin: THREE.Vector3, boxSize: THREE.Vector3) {
    super('vec4');
    this.camera = camera;
    this.inputNode = input;
    this.boxMin = uniform(boxMin.clone());
    this.boxSize = uniform(boxSize.clone());
    this.history = new TemporalHistory(boxMin.toArray(), boxSize.toArray());
    this.previous = texture(this.targets[1].texture);
    // PassTextureNode accepts an effect node at runtime, as in r185 BloomNode.
    this.output = passTexture(this as Node, this.targets[0].texture);
    this.updateBeforeType = NodeUpdateType.FRAME;
    this.material.name = 'core/temporal-volume';
    this.material.depthTest = false;
    this.material.depthWrite = false;
    this.quad.name = 'core/temporal-volume';
  }

  prepare(time: number, blend: number, reducedMotion: boolean): void {
    this.time = time;
    this.blend = boundedTemporalBlend(blend);
    this.reducedMotion = reducedMotion;
  }

  resetHistory(): void { this.history.reset(); }

  setup(builder: THREE.NodeBuilder): Node {
    const effectBuilder = builder as EffectBuilder;
    // This dependency must live in the OUTER graph as well as in the quad's
    // material: the current volume must render even when resolve is bypassed.
    effectBuilder.getNodeProperties(this).inputNode = this.inputNode;
    this.material.fragmentNode = Fn(() => {
      // Exact texel loads: no bilinear widening of the 3×3 bounds. uv() also
      // keeps WebGL/WebGPU texture orientation consistent with PassNode.
      const fragUv: Node = uv();
      const c: Node = ivec2(fragUv.mul(this.size));
      const last = ivec2(this.size).sub(1);
      const current = this.inputNode.load(c).toVar();
      const resolved = current.toVar();
      If(this.weight.greaterThan(0), () => {
        const lo = current.toVar();
        const hi = current.toVar();
        // C219: the start of a ray is shifted by a fixed dither (interleaved gradient noise) whose 3×3 mean is
        // almost constant. Where the picture is smooth, that mean replaces the pixel: the weave of the steps
        // goes, an edge of the flame keeps its own texel.
        const sum = current.toVar(), across = vec4(0).toVar(), down = vec4(0).toVar();
        for (let y = -1; y <= 1; y += 1) for (let x = -1; x <= 1; x += 1) {
          if (x === 0 && y === 0) continue;
          const tap = this.inputNode.load(c.add(ivec2(x, y)).clamp(ivec2(0), last));
          lo.assign(min(lo, tap));
          hi.assign(max(hi, tap));
          sum.addAssign(tap);
          if (x !== 0) across.addAssign(tap.mul(x));
          if (y !== 0) down.addAssign(tap.mul(y));
        }
        const smooth = sum.div(9).toVar();
        const slope = max(length(across), length(down)).div(length(smooth).mul(3).add(0.02));
        const calm = current.toVar();
        calm.assign(mix(current, smooth, smoothstep(float(WEAVE_EDGE[0]), float(WEAVE_EDGE[1]), slope).oneMinus().mul(this.weave)));
        const historySample = current.toVar();
        const sampleWeight = this.weight.toVar();
        If(this.reprojectActive.lessThan(0.5), () => {
          // Static camera: exact integer load (bit-identical to pre-reprojection).
          historySample.assign(this.previous.load(c));
        }).Else(() => {
          // Moving camera: 3D volume-midpoint reprojection into previous frame UV.
          const ndc = vec2(fragUv.x.mul(2).sub(1), float(1).sub(fragUv.y.mul(2)));
          const nearClip = this.invViewProjection.mul(vec4(ndc.x, ndc.y, 0, 1));
          const farClip = this.invViewProjection.mul(vec4(ndc.x, ndc.y, 1, 1));
          const origin = nearClip.xyz.div(select(nearClip.w.abs().lessThan(1e-6), float(1), nearClip.w));
          const farPoint = farClip.xyz.div(select(farClip.w.abs().lessThan(1e-6), float(1), farClip.w));
          const delta = farPoint.sub(origin);
          const direction = delta.div(length(delta).max(1e-6));
          const invDir = vec3(1).div(select(direction.abs().lessThan(vec3(1e-6)) as Node, vec3(1e-6), direction));
          const t0 = this.boxMin.sub(origin).mul(invDir);
          const t1 = this.boxMin.add(this.boxSize).sub(origin).mul(invDir);
          const tMin: Node = min(t0, t1);
          const tMax: Node = max(t0, t1);
          const tNear = max(max(tMin.x, tMin.y), tMin.z).max(0);
          const tFar = min(min(tMax.x, tMax.y), tMax.z);
          const centreOffset = this.boxMin.add(this.boxSize.mul(0.5)).sub(origin);
          const tFallback = dot(centreOffset, direction).max(1e-3);
          const tMid = select(tFar.greaterThan(tNear), tNear.add(tFar).mul(0.5), tFallback);
          const worldPoint = origin.add(direction.mul(tMid));
          const prevClip = this.prevViewProjection.mul(vec4(worldPoint, 1));
          const validW = prevClip.w.greaterThan(1e-5);
          const prevNdc = prevClip.xy.div(select(validW, prevClip.w, float(1)));
          const prevUv = vec2(prevNdc.x.mul(0.5).add(0.5), float(0.5).sub(prevNdc.y.mul(0.5)));
          const inBounds = validW
            .and(prevUv.x.greaterThanEqual(0)).and(prevUv.x.lessThanEqual(1))
            .and(prevUv.y.greaterThanEqual(0)).and(prevUv.y.lessThanEqual(1));
          historySample.assign(this.previous.sample(prevUv.clamp(vec2(0), vec2(1))));
          sampleWeight.assign(select(inBounds, this.weight, float(0)));
        });
        const clamped = historySample.clamp(lo, hi);
        resolved.assign(mix(calm, clamped, sampleWeight));
      });
      return resolved;
    })().context(effectBuilder.getSharedContext());
    this.material.needsUpdate = true;
    return this.output;
  }

  updateBefore({ renderer }: THREE.NodeFrame): undefined {
    if (this.disposed || !renderer) return;
    // inputNode's PassNode dependency has already rendered this frame.
    const source = this.inputNode.value as THREE.Texture;
    if (this.blend === 0 || this.reducedMotion) {
      this.history.reset();
      this.weight.value = 0;
      this.reprojectActive.value = 0;
      this.output.value = source;
      return; // Rollback has no resolve draw or history copy.
    }
    const { width, height } = source.image as { width: number; height: number };
    this.camera.updateWorldMatrix(true, false);
    this.viewProjection.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    const step = this.history.updateWithReprojection(this.viewProjection.elements, width, height, this.time, this.blend, this.reducedMotion);
    this.weight.value = step.weight;
    if (step.reproject) {
      this.invMatrix.copy(this.viewProjection).invert();
      this.invViewProjection.value.copy(this.invMatrix);
      this.prevViewProjection.value.fromArray(this.history.previousViewProjection);
      this.reprojectActive.value = 1;
    } else {
      this.reprojectActive.value = 0;
    }
    this.history.commitViewProjection(this.viewProjection.elements);
    for (const target of this.targets) target.setSize(width, height);
    this.size.value.set(width, height);
    const write = this.targets[this.writeIndex];
    this.previous.value = this.targets[1 - this.writeIndex].texture;
    const state = THREE.RendererUtils.saveRendererState(renderer, this.rendererState);
    this.rendererState = state;
    THREE.RendererUtils.resetRendererState(renderer, state);
    try {
      renderer.setRenderTarget(write);
      this.quad.render(renderer);
      this.output.value = write.texture;
      this.writeIndex = 1 - this.writeIndex;
    } catch (error) {
      this.history.reset();
      throw error;
    } finally {
      THREE.RendererUtils.restoreRendererState(renderer, state);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const target of this.targets) target.dispose();
    this.material.dispose();
    super.dispose();
  }
}

export function temporalVolume(input: Node, camera: THREE.PerspectiveCamera, min: THREE.Vector3, size: THREE.Vector3): TemporalVolumeNode {
  return nodeObject(new TemporalVolumeNode(input, camera, min, size));
}
