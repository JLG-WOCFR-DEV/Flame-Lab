/**
 * Convex RGBA temporal mean on the pinned r185 AfterImage ping-pong lifecycle (MIT).
 * Derived from the repository's QA TemporalMeanNode, not the upstream max effect.
 */
import AfterImageNode from 'three/addons/tsl/display/AfterimageNode.js';
import { NodeMaterial, type Camera, type NodeBuilder, type NodeFrame, type RenderTarget } from 'three/webgpu';
import { Fn, If, float, uv, convertToTexture, uniform } from 'three/tsl';
import type { TslNode } from '../engine/volumeEngineHost';
import { TemporalViewHistory } from '../temporalViewHistory';

export class VolumeTemporalMeanNode extends AfterImageNode {
  static get type() { return 'VolumeTemporalMeanNode'; }
  // r185's public declarations omit its internal targets. `declare` emits no fields.
  declare _compRT: RenderTarget;
  declare _oldRT: RenderTarget;
  declare _textureNode: TslNode;
  declare _textureNodeOld: TslNode;
  declare _materialComposed: NodeMaterial | null;
  declare damp: TslNode;
  readonly historyValid = uniform(0);
  private readonly viewHistory = new TemporalViewHistory();
  private width = 0;
  private height = 0;
  private textureType: number | undefined;
  private sceneRevision = -1;
  private disposed = false;
  private readonly ownsInputTexture: boolean;

  constructor(input: TslNode, weight = 0.84) {
    // Blur nodes already own a volume-sized texture. Converting the node itself
    // would insert a full-viewport RTT in r185 and hide a third allocation.
    const suppliedTexture = typeof input.getTextureNode === 'function' ? input.getTextureNode() : input;
    const textureInput = convertToTexture(suppliedTexture);
    super(textureInput, uniform(weight));
    this.ownsInputTexture = textureInput !== suppliedTexture;
  }

  resetHistory(): void {
    this.historyValid.value = 0;
    this.viewHistory.reset();
  }

  prepareFrame(camera: Camera, width: number, height: number, scale: number, weight: number, sceneRevision = 0): void {
    if (sceneRevision !== this.sceneRevision) {
      this.resetHistory();
      this.sceneRevision = sceneRevision;
    }
    camera.updateMatrixWorld();
    const changed = this.viewHistory.update(camera.matrixWorld.elements, camera.projectionMatrix.elements, width, height, scale);
    if (changed) this.historyValid.value = 0;
    this.damp.value = changed ? 0 : Math.min(0.95, Math.max(0.5, weight));
  }

  setSize(fallbackWidth: number, fallbackHeight: number): void {
    // AfterImage asks for drawing-buffer size. Keep both targets at the volume
    // input size instead; the final composite alone upscales to the viewport.
    const image = this.textureNode.value.image as { width?: number; height?: number } | null;
    const width = Math.max(1, Math.floor(image?.width ?? fallbackWidth));
    const height = Math.max(1, Math.floor(image?.height ?? fallbackHeight));
    if (width !== this.width || height !== this.height) {
      this.historyValid.value = 0;
      this.width = width; this.height = height;
    }
    super.setSize(width, height);
  }

  updateBefore(frame: NodeFrame): undefined {
    if (this.textureNode.value.type !== this.textureType) {
      this.historyValid.value = 0;
      this.textureType = this.textureNode.value.type;
    }
    super.updateBefore(frame);
    this.historyValid.value = 1;
    return undefined;
  }

  setup(builder: NodeBuilder): TslNode {
    if (!this._textureNodeOld || !this._textureNode) throw new Error('API AfterImage r185 absente.');
    const current = this.textureNode as TslNode, previous = this._textureNodeOld;
    previous.uvNode = current.uvNode || uv();
    const mean = Fn(() => {
      const now = current.sample().toVar(), result = now.toVar();
      // Never sample an uninitialized target, even at weight zero (NaN * 0).
      If(this.historyValid.greaterThan(0.5), () => {
        result.assign(now.mul(float(1).sub(this.damp)).add(previous.sample().mul(this.damp)));
      });
      return result;
    });
    const material = this._materialComposed ?? (this._materialComposed = new NodeMaterial());
    material.name = 'Volume Temporal Mean';
    material.fragmentNode = mean();
    material.toneMapped = false;
    (builder as unknown as { getNodeProperties(node: TslNode): { textureNode: TslNode } })
      .getNodeProperties(this).textureNode = current;
    return this._textureNode;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    super.dispose();
    if (this.ownsInputTexture) this.textureNode.dispose();
  }
}
