/**
 * F01 trial (iteration 2): meshes of the burning sheets, their foreground curling
 * flame ribbons and their ash flakes (no simulation effect; sim/paperBurn.ts drives
 * them).
 * - The sheet uses controlled diffuse albedo so the strong orange decor fire light
 *   gives warm flicker without blowing out burning paper or turning ash orange; a
 *   normal-shaded cool hemisphere term renders crisp white paper and matte grey
 *   crumpled ash with tactile crease relief.
 * - Sharp sculpted golden-yellow flame ribbons rise in front of each actively burning
 *   sheet, driven directly by the same 64 × 64 state texture (invisible when cold or
 *   burnt out). Nothing is allocated before the first sheet is thrown.
 */
import * as THREE from 'three/webgpu';
import { attribute, dot, float, max, mix, normalWorld, smoothstep, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import {
  MAX_FLAKES, MAX_SHEETS, PAPER_CELLS, SHEET_HEIGHT, SHEET_WIDTH, paperNoise,
  type PaperFire, type PaperSheet,
} from '../sim/paperBurn.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;

const COLUMNS = 36, ROWS = 48, DETAIL = 256;
const FLAME_LAYERS = 4, FLAME_COLS = 20, FLAME_ROWS = 26;
const FLAME_VERTS_PER_LAYER = (FLAME_COLS + 1) * (FLAME_ROWS + 1);

function hashPeriodic(x: number, y: number, px: number, py: number, seed: number): number {
  const ix = ((x % px) + px) % px;
  const iy = ((y % py) + py) % py;
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function periodicNoise(u: number, v: number, px: number, py: number, seed: number): number {
  const x = u * px, y = v * py;
  const i = Math.floor(x), j = Math.floor(y), fu = x - i, fv = y - j;
  const a = fu * fu * (3 - 2 * fu), b = fv * fv * (3 - 2 * fv);
  const n00 = hashPeriodic(i, j, px, py, seed), n10 = hashPeriodic(i + 1, j, px, py, seed);
  const n01 = hashPeriodic(i, j + 1, px, py, seed), n11 = hashPeriodic(i + 1, j + 1, px, py, seed);
  return (n00 + (n10 - n00) * a) * (1 - b) + (n01 + (n11 - n01) * a) * b;
}

/** Static detail texture: R handwriting ink, G seamless fine noise, B seamless coarse noise, A paper fibres. */
export function paperDetail(): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(DETAIL * DETAIL * 4);
  const octaves = (u: number, v: number, bx: number, by: number, seed: number) =>
    0.5 * periodicNoise(u, v, bx, by, seed)
    + 0.3 * periodicNoise(u, v, bx * 2, by * 2, seed + 1)
    + 0.2 * periodicNoise(u, v, bx * 4, by * 4, seed + 2);
  for (let j = 0; j < DETAIL; j += 1) for (let i = 0; i < DETAIL; i += 1) {
    const k = 4 * (i + DETAIL * j), u = i / DETAIL, v = j / DETAIL;
    data[k + 1] = 255 * octaves(u, v, 16, 16, 101);
    data[k + 2] = 255 * octaves(u, v, 6, 6, 131);
    data[k + 3] = 255 * periodicNoise(u, v, 48, 128, 151);
  }
  // Handwriting: looping cursive lines from top to bottom (no real text), inset well away from texture borders.
  const LINES = 15;
  for (let line = 0; line < LINES; line += 1) {
    const base = DETAIL * (0.89 - 0.78 * line / (LINES - 1));
    const end = line === LINES - 1 ? 0.45 : 0.79 + 0.08 * paperNoise(line * 3.1, 2, 171);
    for (let s = 0; s < 2600; s += 1) {
      const u = 0.11 + (end - 0.11) * s / 2600;
      if (paperNoise(u * 26, line * 7.3, 181) < 0.33) continue;
      const a = u * 330, tall = paperNoise(u * 70, line * 5, 191) > 0.72 ? 2.1 : 1;
      const x = Math.round(u * DETAIL + 0.9 * Math.cos(a)), y = Math.round(base + 1.9 * tall * Math.sin(a) * (0.6 + paperNoise(u * 45, line, 193)));
      if (x >= 0 && x < DETAIL && y >= 0 && y < DETAIL) data[4 * (x + DETAIL * y)] = 235;
    }
  }
  return data;
}

/** Build one multi-layer ribbon geometry (ordered back-to-front) for foreground curling flames. */
function createFlameGeometry(): THREE.BufferGeometry {
  const totalVerts = FLAME_LAYERS * FLAME_VERTS_PER_LAYER;
  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const layers = new Float32Array(totalVerts * 2);
  const indices: number[] = [];
  for (let l = 0; l < FLAME_LAYERS; l += 1) {
    const layerNorm = l / Math.max(1, FLAME_LAYERS - 1);
    const phase = l * 1.37 + 0.4;
    const topV = 1.32 + 0.62 * layerNorm;
    const base = l * FLAME_VERTS_PER_LAYER;
    for (let j = 0; j <= FLAME_ROWS; j += 1) {
      const v = (j / FLAME_ROWS) * topV;
      for (let i = 0; i <= FLAME_COLS; i += 1) {
        const u = -0.14 + 1.28 * (i / FLAME_COLS);
        const idx = base + j * (FLAME_COLS + 1) + i;
        uvs[idx * 2] = u;
        uvs[idx * 2 + 1] = v;
        layers[idx * 2] = layerNorm;
        layers[idx * 2 + 1] = phase;
      }
    }
    for (let j = 0; j < FLAME_ROWS; j += 1) {
      for (let i = 0; i < FLAME_COLS; i += 1) {
        const a = base + j * (FLAME_COLS + 1) + i;
        const b = a + 1;
        const c = a + (FLAME_COLS + 1);
        const d = c + 1;
        indices.push(a, b, d, a, d, c);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('aLayer', new THREE.BufferAttribute(layers, 2));
  geometry.setIndex(indices);
  return geometry;
}

interface Slot {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertNodeMaterial>;
  flames: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial>;
  state: THREE.DataTexture;
  crumble: { value: number };
  cooling: { value: number };
  /** Drops paper diffuse/fill while intense flames engulf it, preventing white blowout. */
  dim: { value: number };
  /** Simulated sheet age driving flame ribbon turbulence (freezes on pause, slows with timeScale). */
  flameTime: { value: number };
  /** Overall flame envelope on this sheet (0 when unlit or burnt out). */
  flameGain: { value: number };
  sheet: PaperSheet | null;
  version: number;
  age: number;
}

export class PaperMeshes {
  readonly group = new THREE.Group();
  /** Fire reaching the sheet, for warm underside translucency (CPU estimate). */
  private readonly glow = uniform(0);
  private detail: THREE.DataTexture | null = null;
  private slots: Slot[] = [];
  private flakes: THREE.InstancedMesh | null = null;
  private readonly pose = new THREE.Object3D();
  private readonly color = new THREE.Color();

  constructor() { this.group.name = 'core/papier'; this.group.visible = false; }

  private createFlameMaterial(state: THREE.DataTexture, flameTime: Node, flameGain: Node): THREE.MeshBasicNodeMaterial {
    const material = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      blending: THREE.NormalBlending,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const at = uv() as Node;
    const layer = attribute('aLayer', 'vec2') as unknown as Node;
    const layerNorm = layer.x as Node;
    const phase = layer.y as Node;
    const topV = float(1.32).add(layerNorm.mul(0.62)) as Node;

    const u = at.x as Node;
    const v = at.y as Node;

    // Sample the burning grid at three rising offsets below (u, v); allow flames to flare slightly past the sheet edges as they climb.
    const sampleFeed = (uCoord: Node, vCoord: Node, flare: Node): Node => {
      const inU = smoothstep(flare.negate(), float(0.06), uCoord).mul(float(1).sub(smoothstep(float(0.94), float(1).add(flare), uCoord)));
      const inV = smoothstep(-0.04, 0.05, vCoord).mul(float(1).sub(smoothstep(0.94, 1.06, vCoord)));
      const clamped = vec2(uCoord.clamp(0, 1), vCoord.clamp(0, 1));
      const b = texture(state, clamped).g;
      const cellFlame = smoothstep(0.01, 0.14, b).mul(float(1).sub(smoothstep(0.46, 0.98, b)));
      return cellFlame.mul(inU).mul(inV);
    };

    const t = flameTime.mul(1.65).add(phase.mul(2.3)) as Node;
    // Vertically stretched domain warp produces long, flowing, sinuous ribbons instead of choppy blotches.
    const wCoord = vec2(u.mul(1.35).add(phase.mul(0.31)), v.mul(0.38).sub(t.mul(0.42))) as Node;
    const wTex = texture(this.detail!, wCoord) as Node;
    const warp = vec2(wTex.b.sub(0.5), wTex.g.sub(0.5)) as Node;

    const uWarped = u.add(warp.x.mul(0.14)) as Node;
    const f0 = sampleFeed(uWarped, v.sub(float(0.04).add(layerNorm.mul(0.05))), float(0.05)) as Node;
    const f1 = sampleFeed(uWarped.add(warp.x.mul(0.08)), v.sub(float(0.22).add(layerNorm.mul(0.16))), float(0.10)) as Node;
    const f2 = sampleFeed(uWarped.sub(warp.y.mul(0.09)), v.sub(float(0.44).add(layerNorm.mul(0.28))), float(0.14)) as Node;
    const feed = max(f0, max(f1.mul(0.92), f2.mul(0.76))) as Node;

    // Soft envelope at ribbon borders with undulating pointed flame-tip heights so the silhouette never looks boxy.
    const sideMargin = float(0.14).add(v.mul(0.08)) as Node;
    const sideFade = smoothstep(sideMargin.negate(), float(0.08).add(v.mul(0.06)), u)
      .mul(float(1).sub(smoothstep(float(0.92).sub(v.mul(0.06)), float(1).add(sideMargin), u))) as Node;
    const tipVar = texture(this.detail!, vec2(u.mul(1.85).add(phase.mul(0.41)), t.mul(0.28).negate())).b as Node;
    const tipLimit = float(0.54).add(tipVar.mul(0.48)) as Node;
    const tipFade = float(1).sub(smoothstep(tipLimit.sub(0.26), tipLimit, v.div(topV))) as Node;
    const baseFade = smoothstep(0.0, 0.08, v) as Node;

    // Strongly elongated vertical ribbon streams warped laterally into distinct, curling S-shaped tongues.
    const n1Coord = vec2(
      u.mul(2.85).add(warp.x.mul(0.68)).add(phase.mul(0.23)),
      v.mul(0.46).sub(t.mul(0.76)).add(warp.y.mul(0.18)),
    ) as Node;
    const n2Coord = vec2(
      u.mul(5.2).sub(warp.x.mul(0.38)).add(warp.y.mul(0.28)).add(phase.mul(0.57)),
      v.mul(0.95).sub(t.mul(1.28)),
    ) as Node;
    const n1 = texture(this.detail!, n1Coord) as Node;
    const n2 = texture(this.detail!, n2Coord) as Node;
    const turb = n1.b.mul(0.62).add(n1.g.mul(0.20)).add(n2.b.mul(0.18)) as Node;

    // Higher threshold carves crisp, separated tongues with translucent gaps revealing the charring letter beneath.
    const active = smoothstep(0.03, 0.28, feed).mul(flameGain) as Node;
    const field = feed.mul(0.54).add(turb.mul(0.84)).sub(float(0.46)).mul(active).mul(sideFade).mul(tipFade).mul(baseFade) as Node;
    const mask = smoothstep(0.22, 0.34, field) as Node;
    const body = smoothstep(0.28, 0.56, field) as Node;
    const core = smoothstep(0.54, 0.82, field) as Node;

    // Saturated fiery orange-to-gold palette (very low blue so ACES never washes flames out to flat cream-white).
    const edgeColor = vec3(1.15, 0.11, 0.003);
    const bodyColor = vec3(1.85, 0.46, 0.014);
    const coreColor = vec3(2.85, 1.32, 0.085);
    material.colorNode = mix(mix(edgeColor, bodyColor, body), coreColor, core);
    material.opacityNode = mask.mul(mix(float(0.52), float(0.84), body)).mul(mix(float(0.82), float(0.46), layerNorm));
    return material;
  }

  private createSlot(): Slot {
    if (!this.detail) {
      this.detail = new THREE.DataTexture(paperDetail(), DETAIL, DETAIL, THREE.RGBAFormat);
      this.detail.wrapS = THREE.RepeatWrapping;
      this.detail.wrapT = THREE.RepeatWrapping;
      this.detail.magFilter = THREE.LinearFilter;
      this.detail.minFilter = THREE.LinearMipmapLinearFilter;
      this.detail.generateMipmaps = true;
      this.detail.anisotropy = 4;
      this.detail.needsUpdate = true;
    }
    const state = new THREE.DataTexture(new Uint8Array(PAPER_CELLS * PAPER_CELLS * 4), PAPER_CELLS, PAPER_CELLS, THREE.RGBAFormat);
    state.magFilter = state.minFilter = THREE.LinearFilter;
    const crumble = uniform(0), cooling = uniform(0), dim = uniform(1);
    const flameTime = uniform(0), flameGain = uniform(0);

    // Lambertian material (zero dielectric specular) so crumpled ash creases never catch plastic orange highlights from FireFieldLight.
    const material = new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide, alphaTest: 0.5 });
    const at = uv() as Node;
    const d = texture(this.detail, at) as Node;
    const fine = d.g.sub(0.5) as Node, coarse = d.b.sub(0.5) as Node;
    // Displace the state read so scorch borders, glowing rims and ash edges look organic and torn.
    const s = texture(state, at.add(vec2(fine, coarse).mul(0.032))) as Node;
    const scorch = s.r.add(coarse.mul(0.32).add(fine.mul(0.24)).mul(s.r).mul(float(1).sub(s.r)).mul(3)).clamp(0, 1) as Node;
    const life = s.g as Node;
    const ash = s.b.add(fine.mul(0.6).add(coarse.mul(0.45)).mul(s.b.mul(float(1).sub(s.b)).mul(3.5))).clamp(0, 1) as Node;

    // Normal-based cool sky + soft directional crease modeling so paper reads crisp white and ash reads true matte silver-grey.
    const up = normalWorld.y.mul(0.5).add(0.5) as Node;
    const key = dot(normalWorld, vec3(0.32, 0.86, 0.39)).clamp(0, 1) as Node;
    const crease = float(0.76).add(d.b.mul(0.24)).add(d.g.mul(0.12)).sub(float(0.06)) as Node;
    const skyShade = float(0.24).add(up.mul(0.38)).add(key.mul(0.46)).mul(crease) as Node;

    // 1. Controlled diffuse albedo (reacts to the strong orange fire light without blowing out or turning ash orange).
    const paperTint = mix(vec3(0.92, 0.90, 0.86), vec3(1.0, 0.98, 0.95), d.a) as Node;
    const inkMask = d.r.mul(0.84) as Node;
    const whitePaper = mix(paperTint, vec3(0.07, 0.08, 0.14), inkMask) as Node;
    const tanStage = smoothstep(0.10, 0.48, scorch) as Node;
    const brownStage = smoothstep(0.42, 0.84, scorch) as Node;
    const charStage = smoothstep(0.80, 0.99, scorch).max(smoothstep(0.0, 0.16, life)) as Node;

    // Diffuse stays very restrained on ash (0.012..0.018) so orange decorLight gives only a subtle warm rim on edges.
    const diffUnburnt = whitePaper.mul(0.12).mul(dim) as Node;
    const diffBrown = mix(diffUnburnt, vec3(0.022, 0.011, 0.005), brownStage) as Node;
    const diffChar = mix(diffBrown, vec3(0.004, 0.004, 0.0045), charStage) as Node;
    const diffAsh = vec3(0.012, 0.014, 0.017) as Node;
    material.colorNode = mix(diffChar, diffAsh, ash.mul(0.95));

    // 2. Cool ambient/sky surface fill + scorch/char/ash appearance + glowing burning frontier.
    const fillWhite = whitePaper.mul(vec3(0.36, 0.35, 0.33)).mul(mix(float(0.42), float(1.0), dim)) as Node;
    const fillTan = mix(fillWhite, fillWhite.mul(vec3(0.68, 0.42, 0.22)), tanStage) as Node;
    const fillBrown = mix(fillTan, vec3(0.024, 0.011, 0.005), brownStage) as Node;
    const fillChar = mix(fillBrown, vec3(0.005, 0.005, 0.006), charStage) as Node;
    // Matte cool silver-grey ash grounded in night lighting: rich shadow folds, crisp silver ridges, subtly charred rim.
    const rimDist = at.x.min(float(1).sub(at.x)).min(at.y.min(float(1).sub(at.y))) as Node;
    const rimDarken = float(0.62).add(smoothstep(0.0, 0.08, rimDist).mul(0.38)) as Node;
    const ashTone = mix(
      vec3(0.048, 0.052, 0.060),
      vec3(0.168, 0.178, 0.194),
      smoothstep(0.18, 0.84, d.a.mul(0.42).add(d.b.mul(0.58))),
    ).add(d.r.mul(0.014)).mul(rimDarken) as Node;
    const surfaceFill = mix(fillChar, ashTone, ash.mul(0.96)).mul(skyShade) as Node;

    // Thin bright orange-red ember rim right at the burning frontier, cooling rapidly once ash forms.
    const rim = smoothstep(0.005, 0.035, life).mul(float(1).sub(smoothstep(0.055, 0.18, life.add(fine.mul(0.22))))) as Node;
    const speck = smoothstep(0.60, 0.80, d.g.mul(0.65).add(d.b.mul(0.35))) as Node;
    const ember = speck.mul(smoothstep(0.28, 0.52, life)).mul(float(1).sub(smoothstep(0.12, 0.72, ash.add(cooling)))) as Node;
    // Gentle warm firelight shining through thin unburnt/lightly-scorched paper, suppressed during heavy engulfment.
    const through = whitePaper.mul(vec3(0.45, 0.18, 0.035)).mul(this.glow).mul(dim).mul(float(1).sub(smoothstep(0.28, 0.82, scorch))) as Node;

    material.emissiveNode = surfaceFill
      .add(vec3(1.55, 0.26, 0.02).mul(rim))
      .add(vec3(1.0, 0.16, 0.018).mul(ember.mul(0.6)))
      .add(through);

    // Subtle organic singed border once burnt so the ash sheet never looks like a ruler-straight rectangle.
    const singedRim = float(1).sub(smoothstep(0.0, 0.038, rimDist.add(coarse.mul(0.028)).add(fine.mul(0.014)))).mul(smoothstep(0.35, 0.9, life)) as Node;
    const gone = smoothstep(0.42, 0.72, s.a.add(fine.mul(0.35).mul(s.a.greaterThan(0.02).select(1, 0))))
      .max(smoothstep(0.45, 0.75, singedRim))
      .max(smoothstep(0, 0.12, crumble.mul(1.25).sub(d.b.mul(0.7).add(d.g.mul(0.3))))) as Node;
    material.opacityNode = float(1).sub(gone);

    const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertNodeMaterial>(new THREE.PlaneGeometry(1, 1, COLUMNS, ROWS), material);
    mesh.frustumCulled = false; mesh.visible = false;
    (mesh.geometry.getAttribute('position') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);

    const flameMat = this.createFlameMaterial(state, flameTime, flameGain);
    const flames = new THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial>(createFlameGeometry(), flameMat);
    flames.frustumCulled = false;
    flames.visible = false;
    flames.renderOrder = 2;

    this.group.add(mesh, flames);
    return { mesh, flames, state, crumble, cooling, dim, flameTime, flameGain, sheet: null, version: -1, age: -1 };
  }

  /** Allocate the three slots (sheet + foreground flame ribbons) and the flakes; called on the first throw. */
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
    if (!this.group.visible) {
      for (const slot of this.slots) { slot.sheet = null; slot.mesh.visible = false; slot.flames.visible = false; }
      return;
    }
    if (this.slots.length === 0) this.allocate();
    this.glow.value = 0.24 * Math.min(1.5, activity) * (0.9 + 0.1 * Math.sin(time * 13));
    // A slot stays with its sheet until that sheet is gone.
    for (const slot of this.slots) {
      if (slot.sheet && !fire.sheets.includes(slot.sheet)) {
        slot.sheet = null; slot.mesh.visible = false; slot.flames.visible = false;
      }
    }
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
      slot.dim.value = 1 / (1 + 7 * sheet.flame);
      slot.cooling.value = sheet.ashAge < 0 ? 0 : Math.min(1, sheet.ashAge / 2.4);
      slot.flameTime.value = sheet.age;
      const flameActive = sheet.flame > 1e-3;
      slot.flameGain.value = flameActive ? Math.min(1, Math.sqrt(sheet.flame / 0.12)) : 0;
      slot.flames.visible = flameActive;
      if (slot.age !== sheet.age) {
        slot.age = sheet.age;
        this.shape(slot.mesh.geometry, sheet);
        if (flameActive) this.shapeFlames(slot.flames.geometry, sheet);
      }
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

  private shapeFlames(geometry: THREE.BufferGeometry, sheet: PaperSheet): void {
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    const { right: r, toward: d, age, seed } = sheet;
    for (let l = 0; l < FLAME_LAYERS; l += 1) {
      const layerNorm = l / Math.max(1, FLAME_LAYERS - 1);
      const phase = l * 1.37 + seed * 0.31;
      const topV = 1.32 + 0.62 * layerNorm;
      const base = l * FLAME_VERTS_PER_LAYER;
      for (let j = 0; j <= FLAME_ROWS; j += 1) {
        const v = (j / FLAME_ROWS) * topV;
        const vClamped = v < 0 ? 0 : v > 1 ? 1 : v;
        const above = v > 1 ? v - 1 : 0;
        const vLift = v < 0.35 ? v / 0.35 : 1;
        const smoothLift = vLift * vLift * (3 - 2 * vLift);
        for (let i = 0; i <= FLAME_COLS; i += 1) {
          const u = -0.14 + 1.28 * (i / FLAME_COLS);
          const uClamped = u < 0 ? 0 : u > 1 ? 1 : u;
          const p = sheet.position(uClamped, vClamped, this.point);
          const extraU = (u - uClamped) * SHEET_WIDTH * 0.88;
          // Taper tips gently inward as tongues rise above the paper, with buoyant curling sway.
          const taper = above * (0.5 - u) * SHEET_WIDTH * 0.30;
          const swayR = (0.018 + 0.036 * above + 0.012 * layerNorm) * Math.sin(v * 4.8 - age * 7.2 + phase + u * 2.1);
          const swayD = (0.015 + 0.024 * layerNorm) * Math.cos(v * 4.2 - age * 6.2 + phase * 1.2 + u * 4.8);
          const front = (0.010 + 0.088 * layerNorm) * (0.45 + 0.55 * smoothLift) + swayD;
          const x = p[0] + r[0] * (extraU + taper + swayR) + d[0] * front;
          const y = p[1] + above * SHEET_HEIGHT * 0.92 + front * 0.42;
          const z = p[2] + r[2] * (extraU + taper + swayR) + d[2] * front;
          position.setXYZ(base + j * (FLAME_COLS + 1) + i, x, Math.max(0.01, y), z);
        }
      }
    }
    position.needsUpdate = true;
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
      // Born with a brief ember spark, quickly cooling to dark matte charcoal.
      const g = Math.exp(-f.age * 4.5);
      mesh.setColorAt(i, color.setRGB(0.012 + 1.6 * g, 0.012 + 0.32 * g * g, 0.013 + 0.04 * g * g * g));
    }
    mesh.count = fire.flakes.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const { mesh, flames, state } of this.slots) {
      mesh.geometry.dispose(); mesh.material.dispose();
      flames.geometry.dispose(); flames.material.dispose();
      state.dispose();
    }
    this.slots = [];
    this.detail?.dispose(); this.detail = null;
    if (this.flakes) { this.flakes.geometry.dispose(); (this.flakes.material as THREE.Material).dispose(); this.flakes.dispose(); this.flakes = null; }
  }
}
