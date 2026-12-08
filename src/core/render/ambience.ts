/**
 * Ambiences around the fire (visual only): four « écrins » (studio, misty
 * moonlight, dark forge, wet ground) and weather (rain, snow) animated on the
 * GPU from a per-drop id and the time uniform: no CPU work per frame beyond
 * three uniforms. Drops near the fire take its colour (CPU light estimate).
 */
import * as THREE from 'three/webgpu';
import { attribute, float, fract, length, max, mix, positionGeometry, sin, uniform, vec3 } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;

export type AmbienceId = 'studio' | 'lune' | 'forge' | 'mouille';
export type WeatherId = 'aucune' | 'pluie' | 'neige';

export const AMBIENCES: readonly { id: AmbienceId; label: string; hint: string }[] = [
  { id: 'studio', label: 'Studio', hint: 'Fond neutre du studio.' },
  { id: 'lune', label: 'Pleine lune', hint: 'Nuit bleutée, brume et lune froide.' },
  { id: 'forge', label: 'Forge', hint: 'Dalles et murs de pierre qui captent le feu.' },
  { id: 'mouille', label: 'Sol mouillé', hint: 'Sol brillant qui renvoie la lueur.' },
];

export const WEATHERS: readonly { id: WeatherId; label: string }[] = [
  { id: 'aucune', label: 'Aucune' }, { id: 'pluie', label: 'Pluie' }, { id: 'neige', label: 'Neige' },
];

interface FloorLook { color: number; roughness: number; metalness: number }
const FLOORS: Record<AmbienceId, FloorLook> = {
  studio: { color: 0x1d1a18, roughness: 0.92, metalness: 0 },
  lune: { color: 0x1a1e25, roughness: 0.85, metalness: 0 },
  forge: { color: 0x231c18, roughness: 0.78, metalness: 0.05 },
  mouille: { color: 0x0b0d10, roughness: 0.1, metalness: 0.35 },
};
const BACKGROUNDS: Record<AmbienceId, number> = { studio: 0x0b0b0e, lune: 0x0b1322, forge: 0x110b09, mouille: 0x07080a };

/** Builds and swaps the décor of an ambience; owns its meshes and lights. */
export class Ambience {
  readonly group = new THREE.Group();
  private owned: { dispose(): void }[] = [];
  id: AmbienceId = 'studio';

  private readonly scene: THREE.Scene;
  private readonly floor: THREE.Mesh;

  constructor(scene: THREE.Scene, floor: THREE.Mesh) {
    this.scene = scene;
    this.floor = floor;
    this.group.name = 'core/ambience';
    scene.add(this.group);
  }

  apply(id: AmbienceId, h: number): void {
    this.clear();
    this.id = id;
    const look = FLOORS[id];
    const floor = this.floor.material as THREE.MeshStandardNodeMaterial;
    floor.color.setHex(look.color); floor.roughness = look.roughness; floor.metalness = look.metalness;
    (this.scene.background as THREE.Color).setHex(BACKGROUNDS[id]);
    this.scene.fog = null;
    if (id === 'lune') {
      this.scene.fog = new THREE.Fog(BACKGROUNDS.lune, h * 3, h * 16);
      const moon = this.mesh(new THREE.SphereGeometry(h * 0.7, 32, 16), new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(1.6, 1.7, 1.9), fog: false, toneMapped: false }));
      moon.position.set(-h * 7, h * 6, -h * 14);
      const halo = this.mesh(new THREE.SphereGeometry(h * 1.6, 32, 16), new THREE.MeshBasicNodeMaterial({ color: 0x5a7099, transparent: true, opacity: 0.12, depthWrite: false, fog: false }));
      halo.position.copy(moon.position);
      const light = new THREE.DirectionalLight(0x9fb6ff, 0.45);
      light.position.copy(moon.position);
      this.group.add(light);
      this.owned.push(light);
    } else if (id === 'forge') {
      const stone = new THREE.MeshStandardNodeMaterial({ color: 0x3a2e27, roughness: 0.9 });
      this.owned.push(stone);
      const wall = (w: number, x: number, z: number, rot: number) => {
        const mesh = this.mesh(new THREE.BoxGeometry(w, h * 1.6, h * 0.12), stone, false);
        mesh.position.set(x, h * 0.8, z); mesh.rotation.y = rot;
      };
      wall(h * 5, 0, -h * 1.9, 0);
      wall(h * 4, -h * 2.4, -h * 0.2, Math.PI / 2.6);
      wall(h * 4, h * 2.4, -h * 0.2, -Math.PI / 2.6);
      const ring = this.mesh(new THREE.TorusGeometry(h * 0.42, h * 0.05, 8, 24), stone, false);
      ring.rotation.x = Math.PI / 2; ring.position.y = h * 0.02;
      const anvil = this.mesh(new THREE.BoxGeometry(h * 0.35, h * 0.16, h * 0.14), new THREE.MeshStandardNodeMaterial({ color: 0x2b2c30, roughness: 0.35, metalness: 0.8 }));
      anvil.position.set(h * 1.1, h * 0.25, -h * 0.6);
      const foot = this.mesh(new THREE.BoxGeometry(h * 0.12, h * 0.18, h * 0.1), new THREE.MeshStandardNodeMaterial({ color: 0x2b2c30, roughness: 0.4, metalness: 0.8 }));
      foot.position.set(h * 1.1, h * 0.09, -h * 0.6);
    }
  }

  private mesh(geometry: THREE.BufferGeometry, material: THREE.Material, ownMaterial = true): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    this.group.add(mesh);
    this.owned.push(geometry);
    if (ownMaterial) this.owned.push(material);
    return mesh;
  }

  clear(): void {
    this.group.clear();
    for (const item of this.owned) item.dispose();
    this.owned = [];
    this.scene.fog = null;
  }

  dispose(): void {
    this.clear();
    this.scene.remove(this.group);
  }
}

const DROPS = 1800;

/** Rain or snow over the scene; `fire` (xyz, w = glow) tints drops near the flame. */
export class Weather {
  readonly mesh: THREE.Mesh;
  readonly time = uniform(0);
  readonly fire = uniform(new THREE.Vector4(0, 0, 0, 0));
  readonly fireColor = uniform(new THREE.Color(1, 0.55, 0.2));
  private readonly area = uniform(new THREE.Vector3(4, 4, 4));
  private readonly kind = uniform(0);
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshBasicNodeMaterial;
  id: WeatherId = 'aucune';

  constructor() {
    // One thin streak per drop (a quad along Y), its id in an attribute.
    const positions = new Float32Array(DROPS * 4 * 3);
    const ids = new Float32Array(DROPS * 4);
    const index: number[] = [];
    for (let d = 0; d < DROPS; d += 1) {
      const corners = [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]];
      corners.forEach(([x, y], k) => { positions.set([x, y, 0], (d * 4 + k) * 3); ids[d * 4 + k] = d; });
      const o = d * 4;
      index.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geometry.setAttribute('dropId', new THREE.BufferAttribute(ids, 1));
    this.geometry.setIndex(index);
    const id = attribute('dropId', 'float') as unknown as Node;
    const hash = (seed: number): Node => fract(sin(id.mul(12.9898).add(seed)).mul(43758.5453));
    const snow = this.kind.greaterThan(1.5);
    const fall = mix(float(1), float(0.12), snow as unknown as Node);
    const size = this.area as unknown as THREE.Vector3 & Node;
    const t = (this.time as unknown as Node).mul(fall);
    const x: Node = hash(1.1).sub(0.5).mul((size as unknown as Node).x).add(sin(t.mul(0.9).add(hash(4.4).mul(6.28))).mul(mix(float(0), float(0.08), snow as unknown as Node)).mul((size as unknown as Node).y));
    const z: Node = hash(2.2).sub(0.5).mul((size as unknown as Node).z);
    const y: Node = fract(hash(3.3).sub(t.mul(0.35).mul(hash(5.5).mul(0.4).add(0.8)))).mul((size as unknown as Node).y);
    const centre: Node = vec3(x, y, z);
    const g: Node = positionGeometry;
    const width = mix(float(0.0016), float(0.0045), snow as unknown as Node).mul((size as unknown as Node).y);
    const length_ = mix(float(0.034), float(0.0045), snow as unknown as Node).mul((size as unknown as Node).y);
    this.material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.material.positionNode = centre.add(vec3(g.x.mul(width), g.y.mul(length_), g.x.mul(width).mul(0.7)));
    const fire = this.fire as unknown as Node & { xyz: Node; w: Node };
    const near = fire.w.div(max(float(0.05) as Node, (length(centre.sub(fire.xyz)) as Node).div((size as unknown as Node).y).mul(6).pow(2).add(1)));
    const base = mix(vec3(0.55, 0.6, 0.7), vec3(0.9, 0.92, 1), snow as unknown as Node);
    this.material.colorNode = base.add((this.fireColor as unknown as Node).mul(near).mul(2.5));
    this.material.opacityNode = mix(float(0.35), float(0.8), snow as unknown as Node);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'core/weather';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 4;
  }

  set(id: WeatherId, box: { min: THREE.Vector3; size: THREE.Vector3 }, h: number): void {
    this.id = id;
    this.mesh.visible = id !== 'aucune';
    this.kind.value = id === 'neige' ? 2 : 1;
    // A volume a bit wider than the domain, from the floor to well above it.
    const width = Math.max(box.size.x, box.size.z) * 2.2;
    this.area.value.set(width, Math.max(h * 1.8, box.size.y * 1.3), width);
    this.mesh.position.set(box.min.x + box.size.x / 2, 0, box.min.z + box.size.z / 2);
  }

  dispose(): void { this.geometry.dispose(); this.material.dispose(); }
}
