/**
 * C125 — scene light that reads the fire's light field (DecorLightField). It is
 * an ordinary THREE.Light for the scene graph: every lit material of the scene
 * pass (floor, logs, recipe props, glTF decor, carried nozzle, paddle) receives
 * it through the renderer's light nodes, with no change to those materials.
 * `intensity` is the look gain; `color` tints it (white by default).
 *
 * The directional part goes through the lighting model like a point light
 * (diffuse and specular); the isotropic part is added to the irradiance.
 * No shadow map: occlusion is in the field itself.
 *
 * C208: a material marked by `litByFlame` (things around the candle, outside the simulated box) reads
 * the flame itself instead, hidden by the shapes of FlameShadows, plus the glow of
 * the wax and a faint light of the room.
 */
import * as THREE from 'three/webgpu';
import { Fn, If, cameraViewMatrix, float, mix, normalWorld, normalWorldGeometry, pointShadow, positionWorld, uniform, vec3, vec4 } from 'three/tsl';
import { DECOR_LIGHT_LUMA } from './decorLight.ts';
import type { DecorLightField } from './DecorLightField.ts';
import { FLAME_SHADOW, type FlameShadows } from './flameShadows.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

export const FLAME_ROOM = {
  /** Gain of the flame on the things around it: the table is lit as the eye keeps it, not as the wax. */
  gain: 26,
  /** Light the glowing wax sends back, as a share of the flame, and its colour. */
  wax: 0.05, waxColor: [1, 0.6, 0.27],
  /** Faint light of the room: share of the flame's power per m². */
  room: 0.8,
  /** Share of its colour the flame loses on the things: eyes used to a candle see brown wood, not red. */
  pale: 0.3,
} as const;

export class FireFieldLight extends THREE.Light {
  readonly isFireFieldLight = true;
  /** One light per field: a rebuilt recipe gets a new light, so no compiled material keeps the old textures. */
  readonly field: DecorLightField;
  readonly shadows?: FlameShadows;
  /** C218b: optional cube shadow map (Détaillé 512, Ultra 1024); enabled only via applyFireShadowMap(). */
  readonly shadow = new THREE.PointLight().shadow;
  distance = 0;
  readonly shadowFloor = uniform(1);

  constructor(field: DecorLightField, intensity = 1, shadows?: FlameShadows) {
    super(0xffffff, intensity);
    this.field = field;
    this.shadows = shadows;
    this.name = 'core/fire-field-light';
  }

  disposeShadow(): void {
    this.shadow.dispose();
  }
}

class FireFieldLightNode extends (THREE.AnalyticLightNode as unknown as new (light: THREE.Light) => Node) {
  static get type(): string { return 'FireFieldLightNode'; }

  setupShadowNode(): Node {
    return pointShadow(this.light as unknown as THREE.PointLight);
  }

  setup(builder: Node): void {
    if (builder.material?.userData.litByFlame && (this.light as FireFieldLight).shadows) { this.setupFlame(builder); return; }
    const fieldLight = this.light as FireFieldLight;
    const baseColor: Node = this.baseColorNode || this.colorNode;
    this.colorNode = baseColor;
    const receiveShadow = Boolean(fieldLight.castShadow && builder.object.receiveShadow && builder.renderer.shadowMap?.enabled);
    if (fieldLight.castShadow) {
      if (receiveShadow) {
        this.setupShadow(builder);
        this.colorNode = baseColor;
      }
    } else if (this.shadowNode !== null) {
      this.disposeShadow();
    }
    const surface = fieldLight.field.surfaceLight(positionWorld, normalWorld);
    // colorNode = light.color × light.intensity (AnalyticLightNode.update, once per frame).
    builder.context.irradiance.addAssign(surface.ambient.mul(baseColor));
    const directColor = receiveShadow && this.shadowNode
      ? surface.direct.mul(baseColor).mul(mix(fieldLight.shadowFloor, float(1), this.shadowNode))
      : surface.direct.mul(baseColor);
    builder.lightsNode.setupDirectLight(builder, this, {
      lightDirection: cameraViewMatrix.mul(vec4(surface.toLight, 0)).xyz.normalize(),
      lightColor: directColor,
    });
  }

  /** C208: the flame itself, with the shadows of the things on the table. */
  private setupFlame(builder: Node): void {
    const { field, shadows: held } = this.light as FireFieldLight, shadows = held!, flame = field.flame(FLAME_SHADOW.lights);
    const from: Node = positionWorld.add(normalWorldGeometry.mul(FLAME_SHADOW.bias)).toVar(), gain: Node = this.colorNode.mul(FLAME_ROOM.gain);
    const power: Node = mix(flame.power.rgb, vec3(flame.power.rgb.dot(vec3(...DECOR_LIGHT_LUMA))), FLAME_ROOM.pale).mul(gain).toVar();
    const side: Node = flame.power.w.mul(FLAME_SHADOW.wide), up: Node = flame.at.w.mul(FLAME_SHADOW.wide);
    const d: Node = flame.at.xyz.sub(from).toVar();
    const direct = (Fn(() => {
      const light: Node = vec3(0).toVar();
      If(normalWorldGeometry.dot(d).greaterThan(0), () => {
        light.assign(power.div(d.dot(d).max(1e-6)).mul(shadows.open(from, d, side, up)).mul(shadows.openCandle(from, d, side, up)));
      });
      return light;
    }) as Node)();
    builder.lightsNode.setupDirectLight(builder, this, { lightDirection: cameraViewMatrix.mul(vec4(d, 0)).xyz.normalize(), lightColor: direct });
    // The glowing wax: a wide source on the side of the candle that faces the surface; then the room.
    const around = (Fn(() => {
      const foot: Node = shadows.candle, flat: Node = from.xz.sub(foot.xz).toVar(), out: Node = flat.div(flat.length().max(1e-5)).mul(foot.w.mul(1.1)).toVar();
      const wax: Node = vec3(foot.x.add(out.x), foot.y.add(shadows.glow.mul(0.72)), foot.z.add(out.y)).sub(from).toVar();
      const facing: Node = normalWorld.dot(wax.normalize()).add(0.15).div(1.15).max(0), wide: Node = foot.w.mul(0.7);
      const glow: Node = vec3(...FLAME_ROOM.waxColor).mul(FLAME_ROOM.wax).div(wax.dot(wax).add(4e-4)).mul(facing).mul(shadows.open(from, wax, wide, wide));
      return glow.add(normalWorld.y.mul(0.25).add(0.75).mul(FLAME_ROOM.room).mul(shadows.ambientOpen(from, normalWorldGeometry))).mul(power);
    }) as Node)();
    builder.context.irradiance.addAssign(around);
  }
}

let registered = false;

/**
 * Teach WebGPURenderer the light node of FireFieldLight. Since r187 the node class
 * is carried by the light class (`Light.registerNode`), so one call covers every
 * renderer; the parameter is kept for the existing call sites. Idempotent.
 */
export function registerFireFieldLight(_renderer?: THREE.WebGPURenderer): void {
  if (registered) return;
  registered = true;
  FireFieldLight.registerNode(FireFieldLightNode as unknown as new (light: FireFieldLight) => THREE.AnalyticLightNode<FireFieldLight>);
}
