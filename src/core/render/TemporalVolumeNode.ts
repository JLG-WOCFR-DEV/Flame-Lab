/** Linear HDR volume resolve, before bloom/composition. One fragment pass,
 * two RGBA16F ping-pong targets at the exact size of the source volume pass.
 * No scene colour in history, no readback, no compute/storage bindings.
 */
import * as THREE from 'three/webgpu';
import { Fn, If, NodeUpdateType, ivec2, max, min, mix, nodeObject, passTexture, texture, uniform, uv } from 'three/tsl';
import { boundedTemporalBlend, TemporalHistory } from './temporalBlend.ts';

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
  private readonly size = uniform(new THREE.Vector2(1, 1));
  private readonly targets = [0, 1].map((index) => {
    const target = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    target.texture.name = `core/temporal-volume-${index}`;
    return target;
  });
  private readonly material = new THREE.NodeMaterial();
  private readonly quad = new THREE.QuadMesh(this.material);
  private readonly viewProjection = new THREE.Matrix4();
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
      const c: Node = ivec2(uv().mul(this.size));
      const last = ivec2(this.size).sub(1);
      const current = this.inputNode.load(c).toVar();
      const resolved = current.toVar();
      If(this.weight.greaterThan(0), () => {
        const lo = current.toVar();
        const hi = current.toVar();
        for (let y = -1; y <= 1; y += 1) for (let x = -1; x <= 1; x += 1) {
          if (x === 0 && y === 0) continue;
          const tap = this.inputNode.load(c.add(ivec2(x, y)).clamp(ivec2(0), last));
          lo.assign(min(lo, tap));
          hi.assign(max(hi, tap));
        }
        const previous = this.previous.load(c).clamp(lo, hi);
        resolved.assign(mix(current, previous, this.weight));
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
      this.output.value = source;
      return; // Rollback has no resolve draw or history copy.
    }
    const { width, height } = source.image as { width: number; height: number };
    this.camera.updateWorldMatrix(true, false);
    this.viewProjection.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.weight.value = this.history.update(this.viewProjection.elements, width, height, this.time, this.blend, this.reducedMotion);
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
