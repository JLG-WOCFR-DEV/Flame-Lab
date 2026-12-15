/**
 * F01 trial: meshes of the burning sheets and of their flakes (no simulation effect;
 * sim/paperBurn.ts drives them). The sheet is a real surface lit by the fire; its
 * compact state texture is roughened per pixel so that the scorch, the glowing rim and
 * the holes have a ragged edge finer than the 64 × 64 cells. Nothing is allocated
 * before the first sheet is thrown.
 */
import * as THREE from 'three/webgpu';
import { float, mix, smoothstep, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import { MAX_FLAKES, MAX_SHEETS, PAPER_CELLS, paperNoise, type PaperFire, type PaperSheet } from '../sim/paperBurn.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;

const COLUMNS = 36, ROWS = 48, DETAIL = 256;

/** Static tileable-free detail: R ink of the handwriting, G fine noise, B coarse noise, A fibres. */
export function paperDetail(): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(DETAIL * DETAIL * 4);
  const octaves = (x: number, y: number, seed: number) => 0.5 * paperNoise(x, y, seed) + 0.3 * paperNoise(x * 2.1, y * 2.1, seed + 1) + 0.2 * paperNoise(x * 4.3, y * 4.3, seed + 2);
  for (let j = 0; j < DETAIL; j += 1) for (let i = 0; i < DETAIL; i += 1) {
    const k = 4 * (i + DETAIL * j), u = i / DETAIL, v = j / DETAIL;
    data[k + 1] = 255 * octaves(u * 34, v * 46, 101);
    data[k + 2] = 255 * octaves(u * 9, v * 12, 131);
    data[k + 3] = 255 * paperNoise(u * 60, v * 170, 151);
  }
  // Handwriting: words of looping strokes on 15 lines, top to bottom (no real text).
  const LINES = 15;
  for (let line = 0; line < LINES; line += 1) {
    const base = DETAIL * (0.9 - 0.8 * line / (LINES - 1));
    const end = line === LINES - 1 ? 0.45 : 0.8 + 0.08 * paperNoise(line * 3.1, 2, 171);
    for (let s = 0; s < 2600; s += 1) {
      const u = 0.1 + (end - 0.1) * s / 2600;
      if (paperNoise(u * 26, line * 7.3, 181) < 0.33) continue;
      const a = u * 330, tall = paperNoise(u * 70, line * 5, 191) > 0.72 ? 2.1 : 1;
      const x = Math.round(u * DETAIL + 0.9 * Math.cos(a)), y = Math.round(base + 1.9 * tall * Math.sin(a) * (0.6 + paperNoise(u * 45, line, 193)));
      if (x >= 0 && x < DETAIL && y >= 0 && y < DETAIL) data[4 * (x + DETAIL * y)] = 235;
    }
  }
  return data;
}

interface Slot {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardNodeMaterial>;
  state: THREE.DataTexture;
  crumble: { value: number };
  cooling: { value: number };
  /** The flames of the sheet itself would burn the picture out: its own albedo drops while they last. */
  dim: { value: number };
  sheet: PaperSheet | null;
  version: number;
  age: number;
}

export class PaperMeshes {
  readonly group = new THREE.Group();
  /** Fire reaching the sheet, for the light that shows through it (CPU estimate). */
  private readonly glow = uniform(0);
  private detail: THREE.DataTexture | null = null;
  private slots: Slot[] = [];
  private flakes: THREE.InstancedMesh | null = null;
  private readonly pose = new THREE.Object3D();
  private readonly color = new THREE.Color();

  constructor() { this.group.name = 'core/papier'; this.group.visible = false; }

  private createSlot(): Slot {
    if (!this.detail) {
      this.detail = new THREE.DataTexture(paperDetail(), DETAIL, DETAIL, THREE.RGBAFormat);
      this.detail.magFilter = THREE.LinearFilter; this.detail.minFilter = THREE.LinearMipmapLinearFilter;
      this.detail.generateMipmaps = true; this.detail.anisotropy = 4; this.detail.needsUpdate = true;
    }
    const state = new THREE.DataTexture(new Uint8Array(PAPER_CELLS * PAPER_CELLS * 4), PAPER_CELLS, PAPER_CELLS, THREE.RGBAFormat);
    state.magFilter = state.minFilter = THREE.LinearFilter;
    const crumble = uniform(0), cooling = uniform(0), dim = uniform(1);
    const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.5 });
    const at = uv() as Node;
    const d = texture(this.detail, at) as Node;
    const fine = d.g.sub(0.5) as Node, coarse = d.b.sub(0.5) as Node;
    // The read itself is displaced: a straight front of cells becomes a torn one.
    const s = texture(state, at.add(vec2(fine, coarse).mul(0.035))) as Node;
    const scorch = s.r.add(coarse.mul(0.3).add(fine.mul(0.25)).mul(s.r).mul(float(1).sub(s.r)).mul(3)) as Node;
    const life = s.g as Node;
    const ash = s.b.add(fine.mul(0.7).add(coarse.mul(0.5)).mul(s.b.mul(float(1).sub(s.b)).mul(4))).clamp(0, 1) as Node;
    const paper = mix(vec3(0.46, 0.41, 0.32), vec3(0.53, 0.48, 0.39), d.a) as Node;
    const written = mix(paper, vec3(0.035, 0.04, 0.09), d.r.mul(0.85)) as Node;
    const tan = mix(written, written.mul(vec3(0.72, 0.42, 0.2)), smoothstep(0.12, 0.5, scorch)) as Node;
    const brown = mix(tan, vec3(0.028, 0.011, 0.005), smoothstep(0.42, 0.86, scorch)) as Node;
    const black = mix(brown, vec3(0.004, 0.0038, 0.0038), smoothstep(0.82, 1, scorch).max(smoothstep(0, 0.2, life))) as Node;
    const grey = mix(vec3(0.026, 0.03, 0.045), vec3(0.085, 0.098, 0.15), smoothstep(0.25, 0.8, d.a.mul(0.5).add(d.b.mul(0.5)))) as Node;
    // Ink survives on the ash, slightly lighter, as on a real burnt letter.
    material.colorNode = mix(black, grey.add(d.r.mul(0.03)), ash.mul(0.92)).mul(dim);
    // Rim: a thin bright band where the cell has just caught, then embers that wink out in the char.
    const rim = smoothstep(0.0, 0.03, life).mul(float(1).sub(smoothstep(0.05, 0.2, life.add(fine.mul(0.25))))) as Node;
    const speck = smoothstep(0.56, 0.76, d.g.mul(0.65).add(d.b.mul(0.35))) as Node;
    const ember = speck.mul(smoothstep(0.35, 0.6, life)).mul(float(1).sub(smoothstep(0.2, 0.95, ash.add(cooling)))) as Node;
    const through = written.mul(vec3(1, 0.42, 0.12)).mul(this.glow).mul(dim).mul(float(1).sub(smoothstep(0.35, 0.9, scorch))) as Node;
    material.emissiveNode = vec3(1, 0.24, 0.035).mul(rim.mul(1.5)).add(vec3(1, 0.17, 0.02).mul(ember.mul(1.1))).add(through);
    const gone = smoothstep(0.35, 0.65, s.a.add(fine.mul(0.5).mul(s.a.greaterThan(0.02).select(1, 0))))
      .max(smoothstep(0, 0.12, crumble.mul(1.25).sub(d.b.mul(0.7).add(d.g.mul(0.3))))) as Node;
    material.opacityNode = float(1).sub(gone);
    const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardNodeMaterial>(new THREE.PlaneGeometry(1, 1, COLUMNS, ROWS), material);
    mesh.frustumCulled = false; mesh.visible = false;
    (mesh.geometry.getAttribute('position') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    this.group.add(mesh);
    return { mesh, state, crumble, cooling, dim, sheet: null, version: -1, age: -1 };
  }

  /** Allocate the three slots and the flakes; called on the first throw. */
  private allocate(): void {
    for (let i = 0; i < MAX_SHEETS; i += 1) this.slots.push(this.createSlot());
    const geometry = new THREE.CircleGeometry(1, 5), material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    this.flakes = new THREE.InstancedMesh(geometry, material, MAX_FLAKES);
    // The colours must exist before the pipeline is compiled, or the flakes stay white.
    for (let i = 0; i < MAX_FLAKES; i += 1) this.flakes.setColorAt(i, this.color.setRGB(0, 0, 0));
    this.flakes.frustumCulled = false; this.flakes.count = 0; this.flakes.name = 'core/papier-cendres';
    this.group.add(this.flakes);
  }

  update(fire: PaperFire, activity: number, time: number): void {
    this.group.visible = fire.sheets.length > 0 || fire.flakes.length > 0;
    if (!this.group.visible) { for (const slot of this.slots) { slot.sheet = null; slot.mesh.visible = false; } return; }
    if (this.slots.length === 0) this.allocate();
    this.glow.value = 0.22 * Math.min(1.5, activity) * (0.9 + 0.1 * Math.sin(time * 13));
    // A slot stays with its sheet until that sheet is gone.
    for (const slot of this.slots) if (slot.sheet && !fire.sheets.includes(slot.sheet)) { slot.sheet = null; slot.mesh.visible = false; }
    for (const sheet of fire.sheets) {
      let slot = this.slots.find((s) => s.sheet === sheet);
      if (!slot) {
        slot = this.slots.find((s) => !s.sheet);
        if (!slot) continue;
        slot.sheet = sheet; slot.version = -1; slot.age = -1; slot.mesh.visible = true;
      }
      if (slot.version !== sheet.version) {
        (slot.state.image.data as Uint8Array).set(sheet.pixels);
        slot.state.needsUpdate = true; slot.version = sheet.version;
      }
      slot.crumble.value = sheet.crumble;
      slot.dim.value = 1 / (1 + 5 * sheet.flame);
      slot.cooling.value = sheet.ashAge < 0 ? 0 : Math.min(1, sheet.ashAge / 7);
      if (slot.age !== sheet.age) { slot.age = sheet.age; this.shape(slot.mesh.geometry, sheet); }
    }
    this.updateFlakes(fire);
  }

  private readonly point: [number, number, number] = [0, 0, 0];
  private shape(geometry: THREE.BufferGeometry, sheet: PaperSheet): void {
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let j = 0, k = 0; j <= ROWS; j += 1) for (let i = 0; i <= COLUMNS; i += 1, k += 1) {
      // PlaneGeometry runs from the top row down, uv.y = 1 − j / ROWS.
      const p = sheet.position(i / COLUMNS, 1 - j / ROWS, this.point);
      position.setXYZ(k, p[0], p[1], p[2]);
    }
    position.needsUpdate = true;
    geometry.computeVertexNormals();
  }

  private updateFlakes(fire: PaperFire): void {
    const mesh = this.flakes!, { pose, color } = this;
    for (let i = 0; i < fire.flakes.length; i += 1) {
      const f = fire.flakes[i], age = f.age / f.life;
      pose.position.set(f.x, f.y, f.z);
      pose.rotation.set(f.phase + f.age * 4, f.phase * 2 + f.age * 3, f.age * 2);
      const size = f.size * (1 - Math.max(0, age - 0.8) * 5);
      pose.scale.set(size, size * 0.7, size);
      pose.updateMatrix();
      mesh.setMatrixAt(i, pose.matrix);
      // Born glowing, black within half a second.
      const g = Math.exp(-f.age * 3.2);
      mesh.setColorAt(i, color.setRGB(0.006 + 2.2 * g, 0.005 + 0.5 * g * g, 0.005 + 0.06 * g * g * g));
    }
    mesh.count = fire.flakes.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const { mesh, state } of this.slots) { mesh.geometry.dispose(); mesh.material.dispose(); state.dispose(); }
    this.slots = [];
    this.detail?.dispose(); this.detail = null;
    if (this.flakes) { this.flakes.geometry.dispose(); (this.flakes.material as THREE.Material).dispose(); this.flakes.dispose(); this.flakes = null; }
  }
}
