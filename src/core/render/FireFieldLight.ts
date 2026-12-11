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
 */
import * as THREE from 'three/webgpu';
import { cameraViewMatrix, normalWorld, positionWorld, vec4 } from 'three/tsl';
import type { DecorLightField } from './DecorLightField.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

export class FireFieldLight extends THREE.Light {
  readonly isFireFieldLight = true;
  /** One light per field: a rebuilt recipe gets a new light, so no compiled material keeps the old textures. */
  readonly field: DecorLightField;

  constructor(field: DecorLightField, intensity = 1) {
    super(0xffffff, intensity);
    this.field = field;
    this.name = 'core/fire-field-light';
  }
}

class FireFieldLightNode extends (THREE.AnalyticLightNode as unknown as new (light: THREE.Light) => Node) {
  static get type(): string { return 'FireFieldLightNode'; }

  setup(builder: Node): void {
    const surface = (this.light as FireFieldLight).field.surfaceLight(positionWorld, normalWorld);
    // colorNode = light.color × light.intensity (AnalyticLightNode.update, once per frame).
    builder.context.irradiance.addAssign(surface.ambient.mul(this.colorNode));
    builder.lightsNode.setupDirectLight(builder, this, {
      lightDirection: cameraViewMatrix.mul(vec4(surface.toLight, 0)).xyz.normalize(),
      lightColor: surface.direct.mul(this.colorNode),
    });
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
