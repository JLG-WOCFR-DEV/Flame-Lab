/**
 * C244: the lens in the picture (numbers: ../lens.ts). Two small fragment passes at half resolution blur the opaque
 * scene by its distance; the composition then takes the sharp or the blurred scene, pixel by pixel. The fire itself is
 * drawn after, sharp: the camera is focused on it. Vignette and grain close the image, before the tone mapping.
 *
 *   core/lens-half   RGB scene, A blur radius (pixels of this target), weighted so that what is sharp stays out
 *   core/lens-blur   RGB the disc of blur, gathered from the first
 *
 * No readback, no storage texture. With no blur (`blur` = 0) neither pass is drawn.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, Loop, NodeUpdateType, float, floor, fract, int, length, mix, nodeObject, passTexture, perspectiveDepthToViewZ, screenCoordinate,
  screenUV, smoothstep, sqrt, texture, uniform, uniformArray, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { GRAIN, MAX_DISC, VIGNETTE, type LensView } from '../lens.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

interface EffectBuilder extends THREE.NodeBuilder {
  getNodeProperties(node: THREE.Node): Record<string, Node>;
  getSharedContext(): unknown;
}

/** Taps of the disc: a sunflower, even over its surface. */
export const LENS_TAPS = 28;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
export const lensTaps = (): THREE.Vector2[] => Array.from({ length: LENS_TAPS }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / LENS_TAPS), a = i * GOLDEN;
  return new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r);
});

export class LensNode extends THREE.TempNode<'vec4'> {
  static get type(): string { return 'LensNode'; }
  /** The composition reads the scene with these; `blur` 0: the scene as drawn. */
  private readonly u = {
    focus: uniform(1), blur: uniform(0), clip: uniform(new THREE.Vector2(0.01, 100)),
    /** Height of the image and size of the half target, in pixels. */
    height: uniform(1), half: uniform(new THREE.Vector2(1, 1)),
    /** tan of the half field of view, across and up. */
    field: uniform(new THREE.Vector2(1, 1)), seed: uniform(0),
  };
  private readonly targets = ['core/lens-half', 'core/lens-blur'].map((name) => {
    const target = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    target.texture.name = name;
    return target;
  });
  private readonly output: Node;
  private readonly materials = ['core/lens-half', 'core/lens-blur'].map((name) => {
    const material = new THREE.NodeMaterial();
    material.name = name;
    material.depthTest = material.depthWrite = false;
    return material;
  });
  private readonly quads = this.materials.map((material) => { const quad = new THREE.QuadMesh(material); quad.name = material.name; return quad; });
  private readonly color: Node;
  private readonly depth: Node;
  private rendererState?: ReturnType<typeof THREE.RendererUtils.saveRendererState>;
  private disposed = false;

  private readonly camera: THREE.PerspectiveCamera;

  constructor(scenePass: Node, camera: THREE.PerspectiveCamera) {
    super('vec4');
    this.camera = camera;
    this.color = scenePass.getTextureNode();
    this.depth = scenePass.getTextureNode('depth');
    this.output = passTexture(this as Node, this.targets[1].texture);
    this.updateBeforeType = NodeUpdateType.FRAME;
  }

  /** Once per image, before the pipeline renders. */
  sync(view: LensView): void {
    const { u, camera } = this, tan = Math.tan(camera.fov * Math.PI / 360);
    u.focus.value = view.focus;
    u.blur.value = view.blur;
    u.seed.value = view.seed;
    u.clip.value.set(camera.near, camera.far);
    u.field.value.set(tan * camera.aspect, tan);
  }

  /** Blur radius, in pixels of an image `height` high (mirror: blurDisc). */
  private radius(depth: Node, height: Node): Node {
    const away = perspectiveDepthToViewZ(depth, this.u.clip.x, this.u.clip.y).negate().max(1e-3);
    return float(1).sub(this.u.focus.div(away)).abs().mul(this.u.blur).min(MAX_DISC).mul(height).mul(0.5);
  }

  /**
   * The scene behind and before the fire, as the lens sees it at `at`. Where two neighbours differ strongly, their mean:
   * the filter that a sensor carries against stair steps.
   */
  scene(at: Node): Node {
    const blurred = nodeObject(this) as Node, { height } = this.u;
    const seen = (place: Node): Node => mix(this.color.sample(place).rgb, blurred.sample(place).rgb, smoothstep(0.45, 1.3, this.radius(this.depth.sample(place).r, height)));
    return Fn(() => {
      // Compared and averaged as the eye sees them, c / (1 + c): a bright edge would otherwise hide the dark side.
      const squeeze = (c: Node): Node => c.div(c.r.max(c.g).max(c.b).add(1));
      const own = squeeze(seen(at)).toVar(), mean = vec3(0).toVar(), step = vec2(height).mul(this.u.field.y.div(this.u.field)).reciprocal().mul(0.5).toVar();
      for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) mean.addAssign(squeeze(seen(at.add(step.mul(vec2(x, y))))).mul(0.25));
      const gap = length(mean.sub(own)).div(length(mean.add(own)).add(0.02));
      const kept = mix(own, mean, smoothstep(0.06, 0.2, gap)).toVar();
      return kept.div(float(1).sub(kept.r.max(kept.g).max(kept.b)).max(1e-3));
    })();
  }

  /** Light lost towards the corners, then grain. */
  finish(rgb: Node): Node {
    const { field, seed } = this.u;
    const aim = screenUV.mul(2).sub(1).mul(field);
    const lit = rgb.mul(aim.dot(aim).add(1).pow(-VIGNETTE / 2));
    const hash = (cell: Node, salt: number): Node => {
      const p: Node = fract(vec3(cell.x, cell.y, seed.add(salt)).mul(vec3(0.1031, 0.103, 0.0973)));
      const q: Node = p.add(p.dot(p.yzx.add(33.33)));
      return fract(vec3(q.x.add(q.y).mul(q.z), q.x.add(q.z).mul(q.y), q.y.add(q.z).mul(q.x)));
    };
    const pixel: Node = floor(screenCoordinate.xy);
    // Two draws per pixel and one per 2×2 block: close to a bell curve, and not all at the scale of the pixel.
    const noise = hash(pixel, 1).add(hash(pixel, 57)).add(hash(floor(pixel.div(2)), 113)).sub(1.5).mul(2);
    // Mostly in brightness: a sensor of today leaves little noise in colour.
    const grain = mix(vec3(noise.g), noise, 0.35);
    return lit.add(grain.mul(sqrt(lit.max(0).mul(GRAIN.photon).add(GRAIN.read * GRAIN.read)))).max(0);
  }

  setup(builder: THREE.NodeBuilder): Node {
    const effect = builder as EffectBuilder, { half } = this.u;
    // The scene must be drawn before these passes, blurred or not.
    effect.getNodeProperties(this).inputNode = this.color;
    this.materials[0].fragmentNode = Fn(() => {
      const at: Node = uv(), sum = vec4(0).toVar(), weight = float(0).toVar();
      for (const [x, y] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) {
        const place = at.add(vec2(x, y).div(half)), r = this.radius(this.depth.sample(place).r, half.y).toVar(), w = r.min(1).add(1e-3);
        sum.addAssign(vec4(this.color.sample(place).rgb, r).mul(w));
        weight.addAssign(w);
      }
      return sum.div(weight);
    })().context(effect.getSharedContext());
    const taps = uniformArray(lensTaps()) as Node;
    this.materials[1].fragmentNode = Fn(() => {
      const at: Node = uv(), source = texture(this.targets[0].texture) as Node;
      const own = source.sample(at).toVar();
      // Under what is sharp, the blur of its neighbours is carried on: its edge does not bleed.
      const reach = own.a.max(2.5).toVar(), kept = own.a.min(1).add(1e-3).toVar(), sum = own.rgb.mul(kept).toVar();
      Loop({ start: int(0), end: int(LENS_TAPS), type: 'int', condition: '<' }, ({ i }: { i: Node }) => {
        const offset = taps.element(i).mul(reach).toVar(), tap = source.sample(at.add(offset.div(half))).toVar();
        // A neighbour counts if its own disc reaches here.
        const w = tap.a.sub(length(offset)).add(1).clamp(0, 1).mul(tap.a.min(1));
        sum.addAssign(tap.rgb.mul(w));
        kept.addAssign(w);
      });
      return vec4(sum.div(kept), 1);
    })().context(effect.getSharedContext());
    for (const material of this.materials) material.needsUpdate = true;
    return this.output;
  }

  updateBefore({ renderer }: THREE.NodeFrame): undefined {
    if (this.disposed || !renderer) return;
    const { width, height } = (this.color.value as THREE.Texture).image as { width: number; height: number };
    this.u.height.value = height;
    if (!(this.u.blur.value > 0)) return;
    const w = Math.max(1, Math.round(width / 2)), h = Math.max(1, Math.round(height / 2));
    this.u.half.value.set(w, h);
    for (const target of this.targets) target.setSize(w, h);
    const state = THREE.RendererUtils.saveRendererState(renderer, this.rendererState);
    this.rendererState = state;
    THREE.RendererUtils.resetRendererState(renderer, state);
    try {
      for (let i = 0; i < 2; i += 1) { renderer.setRenderTarget(this.targets[i]); this.quads[i].render(renderer); }
    } finally {
      THREE.RendererUtils.restoreRendererState(renderer, state);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const target of this.targets) target.dispose();
    for (const material of this.materials) material.dispose();
    super.dispose();
  }
}
