/**
 * Meshes of the gasoline trail and of the reactive props (no simulation
 * effect; the CPU state in sim/fuelTrail.ts and sim/reactiveProps.ts drives
 * them). Two instanced disc layers for the puddles (sheen, then additive glow),
 * a jerrycan, a glass bell and a steel plate lit by the scene and the fire rim.
 */
import * as THREE from 'three/webgpu';
import { TRAIL_MAX_POINTS, intensity, type FuelTrail } from '../sim/fuelTrail.ts';
import { reactiveLayout, type ReactiveState } from '../sim/reactiveProps.ts';
import type { Vec3 } from '../sim/emitters.ts';
import { rimmed } from './guideProps.ts';

export class TrailMesh {
  readonly group = new THREE.Group();
  private readonly geometry = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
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
        pose.scale.set(h * 0.034 * wobble, 1, h * 0.027 * wobble);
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
  private readonly bidon = new THREE.Group();
  private readonly cloche = new THREE.Group();
  private readonly plaque = new THREE.Group();
  private readonly bidonPaint = new THREE.MeshStandardNodeMaterial({ color: 0xb3201a, roughness: 0.38, metalness: 0.45 });
  private readonly glass = rimmed({ color: 0xcfe6ee, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide });
  private readonly steel = rimmed({ color: 0x3d3f43, roughness: 0.55, metalness: 0.8 });
  private readonly glowSteel = new THREE.MeshStandardNodeMaterial({ color: 0x26272a, roughness: 0.72, metalness: 0.45 });
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly color = new THREE.Color();

  constructor() {
    this.group.name = 'core/objets-reactifs';
    const dark = rimmed({ color: 0x1d1e21, roughness: 0.5, metalness: 0.5 });
    const brass = rimmed({ color: 0xc49a45, roughness: 0.3, metalness: 0.9 });
    this.materials.push(this.bidonPaint, this.glass, this.steel, this.glowSteel, dark, brass);
    const add = (parent: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material) => {
      this.geometries.push(geometry);
      const mesh = new THREE.Mesh(geometry, material);
      parent.add(mesh);
      return mesh;
    };
    // Jerrycan, 1 unit = its height; base on the floor.
    add(this.bidon, new THREE.BoxGeometry(0.68, 0.86, 0.42).translate(0, 0.43, 0), this.bidonPaint);
    add(this.bidon, new THREE.BoxGeometry(0.5, 0.06, 0.44).translate(0, 0.6, 0), dark);
    add(this.bidon, new THREE.TorusGeometry(0.11, 0.035, 8, 20, Math.PI).translate(-0.12, 0.86, 0), this.bidonPaint);
    add(this.bidon, new THREE.CylinderGeometry(0.07, 0.07, 0.12, 16).rotateZ(-0.5).translate(0.26, 0.92, 0), brass);
    add(this.bidon, new THREE.BoxGeometry(0.69, 0.04, 0.3).translate(0, 0.25, 0), dark);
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
    // Plate, 1 unit = its height; thin along X, two feet.
    add(this.plaque, new THREE.BoxGeometry(0.04, 1, 0.86).translate(0, 0.54, 0), this.glowSteel);
    add(this.plaque, new THREE.BoxGeometry(0.3, 0.04, 0.06).translate(0, 0.02, 0.36), this.steel);
    add(this.plaque, new THREE.BoxGeometry(0.3, 0.04, 0.06).translate(0, 0.02, -0.36), this.steel);
    add(this.plaque, new THREE.BoxGeometry(0.03, 0.08, 0.06).translate(0, 0.07, 0.36), this.steel);
    add(this.plaque, new THREE.BoxGeometry(0.03, 0.08, 0.06).translate(0, 0.07, -0.36), this.steel);
    for (const g of [this.bidon, this.cloche, this.plaque]) { g.visible = false; this.group.add(g); }
    this.cloche.renderOrder = 3;
  }

  update(state: ReactiveState, c: Vec3, h: number, time: number): void {
    const layout = reactiveLayout(c, h, state.bidonYaw, state.plaqueYaw);
    const bidon = state.bidon === 'present';
    this.bidon.visible = bidon;
    if (bidon) {
      const heat = state.bidonHeat;
      const swell = 1 + 0.12 * heat ** 2;
      const shake = heat > 0.7 ? (heat - 0.7) * 0.04 * h : 0;
      this.bidon.position.set(layout.bidon[0] + shake * Math.sin(time * 61), 0, layout.bidon[2] + shake * Math.cos(time * 47));
      this.bidon.rotation.set(0, layout.bidonYaw - 0.6, 0);
      this.bidon.scale.set(layout.bidonSize[0] / 0.68 * swell, layout.bidonSize[1], layout.bidonSize[2] / 0.42 * swell);
      this.bidonPaint.color.setRGB(0.7 - 0.45 * heat, 0.12 - 0.08 * heat, 0.1 - 0.07 * heat);
      this.bidonPaint.emissive.copy(glowColor(heat * 0.8, this.color)).multiplyScalar(0.55);
    }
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
      glowColor(state.plateHeat, this.glowSteel.emissive);
      this.glowSteel.emissiveIntensity = 1;
    }
    this.group.visible = bidon || cloche || plaque;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
