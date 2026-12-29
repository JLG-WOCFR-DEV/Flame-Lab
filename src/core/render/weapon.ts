/**
 * C251: the flamethrower one holds, put together from scanned parts (Poly Haven, CC0; see
 * THIRD_PARTY_NOTICES.md): the burner of a blowtorch, a flanged pipe, a valve with its hand wheel, a
 * hose. Drawing only. Its tip is at the origin and its body goes toward −Z. The metal sends back the
 * dusk of the place, the fire of the scene (its own light) and, near the tip, the heat of the shot.
 */
import * as THREE from 'three/webgpu';
import { float, modelViewMatrix, normalMap, normalView, positionLocal, positionView, positionViewDirection, smoothstep, texture, uniform, vec3, vec4 } from 'three/tsl';
import type { ScanSource } from './forestPack.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;

/** Seconds of fire for the tip to redden, and to cool down. */
const HEAT = { rise: 6, fall: 5 } as const;

/** What the metal mirrors: the last light of the day over dark ground (equirectangular, linear). */
export function duskMirror(width = 128, height = 64): THREE.DataTexture {
  const data = new Float32Array(width * height * 4);
  for (let j = 0; j < height; j += 1) for (let i = 0; i < width; i += 1) {
    const up = Math.sin((0.5 - (j + 0.5) / height) * Math.PI), side = 0.5 + 0.5 * Math.cos(((i + 0.5) / width) * 2 * Math.PI - 0.6);
    const low = Math.exp(-Math.abs(up) * 5) * (0.35 + 0.65 * side), sky = up > 0 ? 1 : 0.12, o = (j * width + i) * 4;
    data[o] = 0.62 * low + 0.035 * sky; data[o + 1] = 0.36 * low + 0.05 * sky; data[o + 2] = 0.27 * low + 0.09 * sky; data[o + 3] = 1;
  }
  const map = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
  map.mapping = THREE.EquirectangularReflectionMapping;
  map.colorSpace = THREE.LinearSRGBColorSpace;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export class Weapon {
  private readonly group = new THREE.Group();
  private readonly heat: Node = uniform(0);
  /** Light of the jet on the metal behind it: the fire grid of the scene is too coarse for a barrel. */
  private readonly glare: Node = uniform(0);
  private owned: { dispose(): void }[] = [];
  private clock = Number.NaN;
  private gone = false;
  ready = false;

  constructor(parent: THREE.Object3D, scans: ScanSource | undefined) {
    this.group.name = 'core/weapon';
    this.group.visible = false;
    parent.add(this.group);
    // Without its scans the drawn weapon stays: the scene is never without one.
    scans?.arms().then((pack) => {
      if (this.gone) return;
      const mirror = duskMirror(), material = new THREE.MeshStandardNodeMaterial({ envMap: mirror, envMapIntensity: 3.2 });
      material.name = 'core/weapon';
      const matter: Node = texture(pack.matter), from: Node = (positionLocal as Node).z.negate();
      // Soot of the shots before on the burner, and its tip that reddens.
      const soot = float(1).sub(smoothstep(0.02, 0.26, from)).mul(0.82);
      material.colorNode = (texture(pack.color) as Node).rgb.mul(float(1).sub(soot));
      material.roughnessNode = matter.g.add(soot.mul(0.35)).min(1);
      material.metalnessNode = matter.b.mul(float(1).sub(soot.mul(0.6)));
      material.aoNode = matter.r;
      material.normalNode = normalMap(texture(pack.relief));
      // The jet as a lamp a metre ahead of the tip, a little above it: what the metal gives back of it.
      const lamp: Node = (modelViewMatrix as Node).mul(vec4(0, 0.22, 0.75, 1)).xyz.sub(positionView), light: Node = lamp.normalize(), look: Node = positionViewDirection;
      const facing: Node = (normalView as Node).dot(light).max(0), shine: Node = (normalView as Node).dot(light.add(look).normalize()).max(0).pow(float(26).sub(matter.g.mul(20)));
      const glare = (material.colorNode as Node).mul(vec3(1, 0.5, 0.17)).mul(facing.mul(0.55).add(shine.mul(facing.mul(4).min(1)).mul(1.5))).mul(this.glare).div(lamp.dot(lamp).add(0.35)).mul(matter.r);
      material.emissiveNode = glare.add(vec3(1, 0.16, 0.025).mul(float(1).sub(smoothstep(0, 0.085, from)).pow(1.5)).mul(this.heat).mul(0.55));
      const mesh = new THREE.Mesh(pack.shape, material);
      mesh.name = 'core/weapon-mesh';
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.owned.push(mirror, material);
      this.ready = true;
    }, (error) => { if (!this.gone) console.warn('Arme numérisée indisponible, arme dessinée à la place.', error); });
  }

  /** The object to put at the nozzle at the simulated `time`, its tip as hot as the shots have made it. */
  place(pressure: number, time: number): THREE.Object3D {
    const dt = time > this.clock ? Math.min(0.2, time - this.clock) : 0;
    if (!(time >= this.clock)) this.heat.value = 0;
    this.clock = time;
    this.heat.value += (pressure - this.heat.value) * (1 - Math.exp(-dt / (pressure > this.heat.value ? HEAT.rise : HEAT.fall)));
    this.glare.value = 5.5 * pressure * (0.88 + 0.08 * Math.sin(time * 23) + 0.05 * Math.sin(time * 41 + 1));
    this.group.visible = true;
    return this.group;
  }

  hide(): void { this.group.visible = false; }

  /** The scans belong to their source. */
  dispose(): void {
    this.gone = true;
    this.group.removeFromParent();
    for (const item of this.owned.splice(0)) item.dispose();
  }
}
