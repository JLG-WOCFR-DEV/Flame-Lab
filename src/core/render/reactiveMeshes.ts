/**
 * Meshes of the gasoline trail and of the reactive props (no simulation
 * effect; the CPU state in sim/fuelTrail.ts and sim/reactiveProps.ts drives
 * them). Two instanced disc layers for the puddles (sheen with a soft, ragged
 * edge so neighbours merge into one wet streak, then additive glow), up to
 * three jerrycans, a glass bell and a steel plate whose face glows hottest
 * where the flame licks it, lit by the scene and the fire rim.
 */
import * as THREE from 'three/webgpu';
import { atan, clamp, exp, float, instanceIndex, length, mix, positionGeometry, sin, smoothstep, step, uniform, uv, vec2, vec3 } from 'three/tsl';
import { TRAIL_MAX_POINTS, intensity, type FuelTrail } from '../sim/fuelTrail.ts';
import { MAX_BIDONS, reactiveLayout, type ReactiveState } from '../sim/reactiveProps.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;
import type { Vec3 } from '../sim/emitters.ts';
import { rimmed } from './guideProps.ts';

export class TrailMesh {
  readonly group = new THREE.Group();
  private readonly geometry = new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2);
  private readonly baseMaterial = new THREE.MeshStandardNodeMaterial({ roughness: 0.04, metalness: 0.55, transparent: true, opacity: 0.92, depthWrite: false });
  private readonly glowMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  private readonly base = new THREE.InstancedMesh(this.geometry, this.baseMaterial, TRAIL_MAX_POINTS);
  private readonly glow = new THREE.InstancedMesh(this.geometry, this.glowMaterial, TRAIL_MAX_POINTS);
  private version = -1;
  /** Outline of the simulated floor while pouring: the trail only burns inside it. */
  readonly zone = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicNodeMaterial({ color: 0xffb347, transparent: true, opacity: 0.55, depthWrite: false }));
  private readonly pose = new THREE.Object3D();
  private readonly color = new THREE.Color();

  constructor() {
    this.group.name = 'core/essence';
    this.base.name = 'core/essence-flaques';
    this.glow.name = 'core/essence-lueur';
    for (const mesh of [this.base, this.glow]) { mesh.count = 0; mesh.frustumCulled = false; this.group.add(mesh); }
    this.zone.name = 'core/essence-zone';
    this.zone.visible = false;
    this.zone.frustumCulled = false;
    this.base.renderOrder = 1;
    this.glow.renderOrder = 2;
    // Soft, ragged rim (per-instance phase): overlapping discs read as one puddle.
    const centred = (uv() as Node).sub(vec2(0.5, 0.5));
    const r = (length(centred) as Node).mul(2);
    const angle = atan(centred.y, centred.x) as Node;
    const seed = float(instanceIndex as Node).mul(1.7);
    const ragged = sin(angle.mul(5).add(seed)).mul(0.08).add(sin(angle.mul(9).add(seed.mul(0.37))).mul(0.05));
    this.baseMaterial.opacityNode = float(0.9).mul(smoothstep(1, 0.55, r.add(ragged)));
    this.glowMaterial.opacityNode = (smoothstep(1, 0, r.add(ragged.mul(0.6))) as Node).pow(1.6);
  }

  update(trail: FuelTrail, h: number, time: number): void {
    const points = trail.points;
    const layout = trail.version !== this.version;
    if (!layout && trail.burning === 0) return;
    this.version = trail.version;
    const { pose, color } = this;
    for (let i = 0; i < points.length; i += 1) {
      const p = points[i];
      const wobble = 0.85 + 0.3 * fract(Math.sin(i * 12.9898) * 43758.5);
      if (layout) {
        pose.position.set(p.x, h * 0.0015 + i * 1e-6, p.z);
        pose.rotation.set(0, i * 2.4, 0);
        pose.scale.set(h * 0.04 * wobble, 1, h * 0.032 * wobble);
        pose.updateMatrix();
        this.base.setMatrixAt(i, pose.matrix);
        pose.position.y += h * 0.0008;
        pose.scale.multiplyScalar(1.35);
        pose.scale.y = 1;
        pose.updateMatrix();
        this.glow.setMatrixAt(i, pose.matrix);
      }
      // Wet: dark oily sheen with a faint tint; spent: matt char.
      if (p.state === 2) color.setRGB(0.025, 0.022, 0.02);
      else if (p.state === 1) color.setRGB(0.05, 0.03, 0.02);
      else color.setRGB(0.2 + 0.08 * Math.sin(i * 1.7), 0.17 + 0.05 * Math.sin(i * 0.9), 0.26 + 0.1 * Math.cos(i * 1.3));
      this.base.setColorAt(i, color);
      const g = p.state === 1 ? intensity(p.burn) * (0.75 + 0.25 * Math.sin(time * 23 + i * 1.9)) : 0;
      this.glow.setColorAt(i, color.setRGB(2.4 * g, 0.75 * g, 0.12 * g));
    }
    this.base.count = this.glow.count = points.length;
    if (layout) { this.base.instanceMatrix.needsUpdate = true; this.glow.instanceMatrix.needsUpdate = true; }
    if (this.base.instanceColor) this.base.instanceColor.needsUpdate = true;
    if (this.glow.instanceColor) this.glow.instanceColor.needsUpdate = true;
    this.group.visible = points.length > 0;
  }


  /** Show (or hide) the pourable footprint: min/size of the domain, on the floor. */
  showZone(on: boolean, min?: THREE.Vector3, size?: THREE.Vector3, h = 1): void {
    this.zone.visible = on;
    if (!on || !min || !size) return;
    const y = h * 0.002;
    this.zone.geometry.setFromPoints([
      new THREE.Vector3(min.x, y, min.z), new THREE.Vector3(min.x + size.x, y, min.z),
      new THREE.Vector3(min.x + size.x, y, min.z + size.z), new THREE.Vector3(min.x, y, min.z + size.z),
      new THREE.Vector3(min.x, y, min.z),
    ]);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.zone.removeFromParent();
    this.zone.geometry.dispose(); (this.zone.material as THREE.Material).dispose();
    this.base.dispose(); this.glow.dispose();
    this.geometry.dispose(); this.baseMaterial.dispose(); this.glowMaterial.dispose();
  }
}

const fract = (x: number) => x - Math.floor(x);

/** Blackbody-ish ramp for the plate and the canister: dull red, orange, yellow. */
function glowColor(t: number, out: THREE.Color): THREE.Color {
  const k = Math.max(0, Math.min(1, t));
  if (k < 0.25) return out.setRGB(0, 0, 0);
  const u = (k - 0.25) / 0.75;
  return out.setRGB(1.3 * u, 0.42 * u * u, 0.08 * u ** 3);
}

export class ReactiveMeshes {
  readonly group = new THREE.Group();
  private readonly bidons: THREE.Group[] = [];
  private readonly paints: THREE.MeshStandardNodeMaterial[] = [];
  private readonly cloche = new THREE.Group();
  private readonly plaque = new THREE.Group();
  private readonly glass = rimmed({ color: 0xcfe6ee, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide });
  private readonly steel = rimmed({ color: 0x3d3f43, roughness: 0.55, metalness: 0.8 });
  /** Plate face: dark mill-scale steel; its glow is a TSL map of `plateHeat`. */
  private readonly glowSteel = new THREE.MeshStandardNodeMaterial({ color: 0x17181b, roughness: 0.78, metalness: 0.35 });
  private readonly plateHeat = uniform(0);
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly color = new THREE.Color();

  constructor() {
    this.group.name = 'core/objets-reactifs';
    const dark = rimmed({ color: 0x1d1e21, roughness: 0.5, metalness: 0.5 });
    const brass = rimmed({ color: 0xc49a45, roughness: 0.3, metalness: 0.9 });
    this.materials.push(this.glass, this.steel, this.glowSteel, dark, brass);
    const add = (parent: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, own = true) => {
      if (own) this.geometries.push(geometry);
      const mesh = new THREE.Mesh(geometry, material);
      parent.add(mesh);
      return mesh;
    };
    // Jerrycans, 1 unit = height; base on the floor. Shared geometry, own paint (heat glow).
    const can = [
      new THREE.BoxGeometry(0.68, 0.86, 0.42).translate(0, 0.43, 0),
      new THREE.BoxGeometry(0.5, 0.06, 0.44).translate(0, 0.6, 0),
      new THREE.TorusGeometry(0.11, 0.035, 8, 20, Math.PI).translate(-0.12, 0.86, 0),
      new THREE.CylinderGeometry(0.07, 0.07, 0.12, 16).rotateZ(-0.5).translate(0.26, 0.92, 0),
      new THREE.BoxGeometry(0.69, 0.04, 0.3).translate(0, 0.25, 0),
    ];
    this.geometries.push(...can);
    for (let i = 0; i < MAX_BIDONS; i += 1) {
      const paint = new THREE.MeshStandardNodeMaterial({ color: 0xb3201a, roughness: 0.38, metalness: 0.45 });
      this.materials.push(paint);
      this.paints.push(paint);
      const group = new THREE.Group();
      group.name = `core/bidon-${i}`;
      [paint, dark, paint, brass, dark].forEach((material, k) => add(group, can[k], material, false));
      this.bidons.push(group);
    }
    // Bell, 1 unit = its height; radius 0.48.
    const profile: THREE.Vector2[] = [];
    for (let i = 0; i <= 16; i += 1) {
      const a = (i / 16) * Math.PI / 2;
      profile.push(new THREE.Vector2(0.48 * Math.cos(a), 0.52 + 0.4 * Math.sin(a)));
    }
    add(this.cloche, new THREE.LatheGeometry(profile, 40), this.glass);
    add(this.cloche, new THREE.CylinderGeometry(0.48, 0.48, 0.52, 40, 1, true).translate(0, 0.26, 0), this.glass);
    add(this.cloche, new THREE.SphereGeometry(0.06, 16, 10).translate(0, 0.96, 0), brass);
    add(this.cloche, new THREE.TorusGeometry(0.49, 0.012, 8, 48).rotateX(Math.PI / 2).translate(0, 0.01, 0), brass);
    // Plate, 1 unit = its height; thin along X (its +X face looks at the fire), two feet.
    add(this.plaque, new THREE.BoxGeometry(0.04, 1, 0.86, 1, 24, 20).translate(0, 0.54, 0), this.glowSteel);
    add(this.plaque, new THREE.BoxGeometry(0.3, 0.04, 0.06).translate(0, 0.02, 0.36), this.steel);
    add(this.plaque, new THREE.BoxGeometry(0.3, 0.04, 0.06).translate(0, 0.02, -0.36), this.steel);
    add(this.plaque, new THREE.BoxGeometry(0.03, 0.08, 0.06).translate(0, 0.07, 0.36), this.steel);
    add(this.plaque, new THREE.BoxGeometry(0.03, 0.08, 0.06).translate(0, 0.07, -0.36), this.steel);
    // Hottest low and central on the fire side, cooler at the edges and on the back:
    // black, cherry red, orange, then yellow as the plate soaks up heat.
    const p = positionGeometry as Node;
    const spot = exp(p.y.sub(0.38).pow(2).div(0.07).add(p.z.pow(2).div(0.1)).negate()) as Node;
    const face = mix(float(0.7), float(1), step(0, p.x)) as Node;
    const t = clamp((this.plateHeat as unknown as Node).mul(float(0.3).add(spot.mul(1.05))).mul(face).mul(1.25), 0, 1) as Node;
    const cherry = mix(vec3(0, 0, 0), vec3(0.55, 0.025, 0.0), smoothstep(0.18, 0.45, t));
    const orange = mix(cherry, vec3(1.35, 0.36, 0.03), smoothstep(0.45, 0.75, t));
    this.glowSteel.emissiveNode = mix(orange, vec3(1.75, 1.1, 0.38), smoothstep(0.78, 1, t));
    for (const g of [...this.bidons, this.cloche, this.plaque]) { g.visible = false; this.group.add(g); }
    this.cloche.renderOrder = 3;
  }

  update(state: ReactiveState, c: Vec3, h: number, time: number): void {
    const layout = reactiveLayout(c, h, state.plaqueYaw);
    this.bidons.forEach((group, i) => {
      const b = state.bidons[i];
      group.visible = Boolean(b);
      if (!b) return;
      const heat = b.heat;
      const swell = 1 + 0.12 * heat ** 2;
      const shake = heat > 0.7 ? (heat - 0.7) * 0.04 * h : 0;
      group.position.set(b.x + shake * Math.sin(time * 61 + i), 0, b.z + shake * Math.cos(time * 47 + i));
      group.rotation.set(0, b.yaw - 0.6 + i * 0.9, 0);
      group.scale.set(layout.bidonSize[0] / 0.68 * swell, layout.bidonSize[1], layout.bidonSize[2] / 0.42 * swell);
      const paint = this.paints[i];
      paint.color.setRGB(0.7 - 0.45 * heat, 0.12 - 0.08 * heat, 0.1 - 0.07 * heat);
      paint.emissive.copy(glowColor(heat * 0.8, this.color)).multiplyScalar(0.55);
    });
    const cloche = state.cloche !== 'absent';
    this.cloche.visible = cloche;
    if (cloche) {
      const lift = state.cloche === 'lifting' ? state.lift : 0;
      this.cloche.position.set(layout.cloche[0], lift * lift * h * 0.6, layout.cloche[2]);
      this.cloche.scale.set(layout.clocheRadius / 0.48, layout.clocheHeight, layout.clocheRadius / 0.48);
      // Soot and condensation cloud the glass as the air runs out.
      const soot = state.smother;
      this.glass.color.setRGB(0.8 - 0.65 * soot, 0.9 - 0.75 * soot, 0.93 - 0.78 * soot);
      this.glass.opacity = (0.18 + 0.35 * soot) * (1 - lift);
    }
    const plaque = state.plaque === 'present';
    this.plaque.visible = plaque;
    if (plaque) {
      this.plaque.position.set(layout.plaque[0], 0, layout.plaque[2]);
      this.plaque.rotation.set(0, layout.plaqueTurn, 0);
      this.plaque.scale.set(layout.plaqueSize[1], layout.plaqueSize[1], layout.plaqueSize[2] / 0.86);
      this.plateHeat.value = state.plateHeat;
    }
    this.group.visible = state.bidons.length > 0 || cloche || plaque;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
