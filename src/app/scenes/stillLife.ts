/**
 * C208: what stands around the candle on its table, drawn by code: a wooden table against a plaster
 * wall, two books, a pewter goblet, an apple, a matchbox and its match. No model, no download.
 *
 * Each thing also lists the plain shapes that hide the flame (core/render/flameShadows.ts); the
 * obstacle mask of the simulation is built from the very same shapes. Metres, table top at y = 0,
 * candle at the origin; everything stands outside the simulated box.
 */
import {
  BoxGeometry, BufferAttribute, CylinderGeometry, DataTexture, Group, LatheGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial,
  PlaneGeometry, RepeatWrapping, RGBAFormat, SphereGeometry, SRGBColorSpace, Vector2, type BufferGeometry, type Texture,
} from 'three';
import { litByFlame, type FireOccluder } from '../../core/render/flameShadows.ts';

const TABLE = { size: [1.16, 0.03, 0.6], z: 0.02, wall: -0.28 } as const;

/** Value noise that repeats every `px` × `py` cells: no seam between two tiles. */
function noise(x: number, y: number, px: number, py: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const at = (i: number, j: number) => {
    let h = Math.imul(((i % px) + px) % px + 1, 374761393) ^ Math.imul(((j % py) + py) % py + 1, 668265263) ^ Math.imul(seed, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

type Texel = readonly [r: number, g: number, b: number, height: number];
/** One tile as two textures: colour (sRGB), and relief that also drives the roughness (green). */
function tile(width: number, height: number, repeat: readonly [number, number], texel: (u: number, v: number) => Texel): { map: Texture; relief: Texture } {
  const colour = new Uint8Array(width * height * 4), relief = new Uint8Array(width * height * 4);
  for (let y = 0, o = 0; y < height; y += 1) for (let x = 0; x < width; x += 1, o += 4) {
    const [r, g, b, h] = texel(x / width, y / height), k = Math.max(0, Math.min(1, h)) * 255;
    colour[o] = r * 255; colour[o + 1] = g * 255; colour[o + 2] = b * 255; colour[o + 3] = 255;
    relief[o] = k; relief[o + 1] = 255 - k * 0.55; relief[o + 2] = k; relief[o + 3] = 255;
  }
  const make = (data: Uint8Array<ArrayBuffer>) => {
    const texture = new DataTexture(data, width, height, RGBAFormat);
    texture.wrapS = texture.wrapT = RepeatWrapping; texture.magFilter = LinearFilter; texture.minFilter = LinearMipmapLinearFilter;
    texture.generateMipmaps = true; texture.anisotropy = 8; texture.repeat.set(...repeat); texture.needsUpdate = true;
    return texture;
  };
  const map = make(colour); map.colorSpace = SRGBColorSpace;
  return { map, relief: make(relief) };
}

/** Oiled planks along x: a tone and a grain per plank, a dark gap between two. */
function planks(): { map: Texture; relief: Texture } {
  const count = 6, tones = [0.92, 1.08, 0.84, 1, 0.9, 1.14];
  return tile(1024, 768, [1, 1], (u, v) => {
    const row = Math.min(count - 1, Math.floor(v * count)), across = v * count - row, shift = row * 7;
    const wave = noise(u * 5, v * 22, 5, 22, 3 + row) * 2.6 + noise(u * 11, v * 46, 11, 46, 4) * 0.7;
    const ring = Math.abs(((across * 5.2 + wave + shift) % 1 + 1) % 1 - 0.5) * 2, fibre = noise(u * 26, v * 560, 26, 560, 9 + row), pore = noise(u * 70, v * 700, 70, 700, 21);
    const edge = Math.min(across, 1 - across), gap = Math.min(1, edge / 0.018), wear = noise(u * 4, v * 3, 4, 3, 31);
    const tone = tones[row] * (0.62 + 0.26 * ring + 0.2 * fibre - (pore > 0.8 ? 0.16 : 0) + 0.12 * wear) * (0.25 + 0.75 * gap);
    return [Math.min(1, 0.6 * tone), Math.min(1, 0.45 * tone), Math.min(1, 0.33 * tone), (0.55 + 0.2 * ring + 0.22 * fibre - (pore > 0.8 ? 0.2 : 0)) * gap];
  });
}

function plaster(): { map: Texture; relief: Texture } {
  return tile(512, 512, [3, 2], (u, v) => {
    const broad = noise(u * 4, v * 4, 4, 4, 5), mid = noise(u * 13, v * 11, 13, 11, 6), fine = noise(u * 47 + mid * 3, v * 41, 47, 41, 7);
    const tone = 0.6 + 0.13 * broad + 0.08 * mid + 0.05 * fine;
    return [tone, tone * 0.93, tone * 0.83, 0.3 + 0.35 * mid + 0.3 * fine];
  });
}

/** Label of the matchbox: a flame in a frame, printed in two inks. */
function label(): Texture {
  const paper = [0.86, 0.77, 0.56], red = [0.6, 0.14, 0.08], ink = [0.2, 0.12, 0.09];
  const { map, relief } = tile(172, 108, [1, 1], (u, v) => {
    const x = (u - 0.5) * 1.72, y = v - 0.5, edge = Math.min(0.86 - Math.abs(x), 0.5 - Math.abs(y)), h = (y + 0.3) / 0.62;
    const flame = h > 0 && h < 1 ? Math.abs(x - 0.03 * Math.sin(h * 5)) - 0.17 * Math.sqrt(h) * (1 - h) * 2.1 : 1, heart = h > 0 && h < 0.6 ? Math.abs(x) - 0.08 * Math.sqrt(h / 0.6) * (1 - h / 0.6) * 2.1 : 1;
    const c = (edge > 0.05 && edge < 0.075) ? ink : flame < 0 && heart > 0 ? red : Math.hypot(x / 1.5, y) > 0.38 && Math.hypot(x / 1.5, y) < 0.4 ? red : paper;
    return [c[0], c[1], c[2], 0.5];
  });
  relief.dispose();
  return map;
}

/** Turns `[radius, height]` points around the vertical. */
const lathe = (points: readonly (readonly [number, number])[], sides = 64) => new LatheGeometry(points.map(([r, y]) => new Vector2(r, y)), sides);

const GOBLET: readonly (readonly [number, number])[] = [
  [0, 0], [0.0275, 0], [0.0285, 0.0012], [0.0278, 0.0026], [0.02, 0.0042], [0.0105, 0.0072], [0.0058, 0.0125], [0.0046, 0.02], [0.0062, 0.0262], [0.0082, 0.0285], [0.0062, 0.0308], [0.005, 0.036],
  [0.0075, 0.0415], [0.016, 0.0465], [0.0228, 0.054], [0.0262, 0.064], [0.0276, 0.076], [0.0284, 0.09], [0.0288, 0.0975], [0.0283, 0.0985], [0.0274, 0.0975], [0.0268, 0.088], [0.0252, 0.066], [0.02, 0.0555], [0.01, 0.0505], [0, 0.0498],
];

function apple(): BufferGeometry {
  const points: [number, number][] = [], turns = 26;
  for (let i = 0; i <= turns; i += 1) {
    const a = i / turns * Math.PI, s = Math.sin(a), c = -Math.cos(a);
    // Broader shoulders, a hollow at each end.
    points.push([0.0355 * s * (1 + 0.07 * c), 0.0325 + 0.0325 * c - 0.0085 * Math.max(0, c) * Math.exp(-((s / 0.3) ** 2)) + 0.004 * Math.max(0, -c) * Math.exp(-((s / 0.26) ** 2))]);
  }
  points[0][0] = points[turns][0] = 0;
  const geometry = lathe(points), at = geometry.getAttribute('position'), colour = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i += 1) {
    const x = at.getX(i), y = at.getY(i), z = at.getZ(i), turn = (Math.atan2(z, x) / (Math.PI * 2) + 1) % 1, h = y / 0.065;
    // Red skin in fine streaks, yellow left around the stem and on one side.
    const streak = noise(turn * 60, h * 3, 60, 8, 41) * 0.5 + noise(turn * 9, h * 2, 9, 8, 42) * 0.5, blush = Math.min(1, Math.max(0, streak * 1.7 - 0.25 - Math.max(0, h - 0.82) * 5 + 0.3 * Math.sin(turn * Math.PI * 2 + 0.6)));
    colour[i * 3] = 0.62 + (0.44 - 0.62) * blush; colour[i * 3 + 1] = 0.4 + (0.022 - 0.4) * blush; colour[i * 3 + 2] = 0.07 + (0.018 - 0.07) * blush;
  }
  geometry.setAttribute('color', new BufferAttribute(colour, 3));
  return geometry;
}

/** Adds everything to `root`; returns the shapes that hide the flame and the solids of the mask. */
export function addStillLife(root: Group): { occluders: readonly FireOccluder[]; solids: Mesh[] } {
  const occluders: FireOccluder[] = [], solids: Mesh[] = [];
  const material = (color: number, roughness: number, more: ConstructorParameters<typeof MeshStandardMaterial>[0] = {}) => litByFlame(new MeshStandardMaterial({ color, roughness, ...more }));
  const add = (name: string, geometry: BufferGeometry, look: MeshStandardMaterial, at: readonly [number, number, number], yaw = 0, parent = root) => {
    const mesh = new Mesh(geometry, look); mesh.name = name; mesh.position.set(...at); mesh.rotation.y = yaw; parent.add(mesh); return mesh;
  };

  const wood = planks(), wall = plaster(), [w, t, d] = TABLE.size;
  const oak = material(0xffffff, 0.62, { map: wood.map, roughnessMap: wood.relief, bumpMap: wood.relief, bumpScale: 0.7 });
  solids.push(add('Table/plateau', new BoxGeometry(w, t, d), oak, [0, -t / 2, TABLE.z]));
  const dark = material(0x2c1c12, 0.8);
  for (const x of [-1, 1]) for (const z of [-1, 1]) add('Table/pied', new BoxGeometry(0.05, 0.7, 0.05), dark, [x * (w / 2 - 0.06), -t - 0.35, TABLE.z + z * (d / 2 - 0.06)]);
  add('Mur', new PlaneGeometry(2.4, 1.6), material(0xffffff, 0.95, { map: wall.map, bumpMap: wall.relief, bumpScale: 0.6 }), [0, 0.1, TABLE.wall]);

  const pages = material(0xcdbb94, 0.95);
  const book = (name: string, at: readonly [number, number, number], half: readonly [number, number], height: number, yaw: number, cloth: number, on?: true) => {
    const group = new Group(); group.name = name; group.position.set(...at); group.rotation.y = yaw; root.add(group);
    const [hx, hz] = half, board = 0.0022, cover = material(cloth, 0.72), gold = material(0xc9a050, 0.38, { metalness: 0.75 });
    for (const y of [board / 2, height - board / 2]) add(`${name}/plat`, new BoxGeometry(hx * 2, board, hz * 2), cover, [0, y, 0], 0, group);
    add(`${name}/pages`, new BoxGeometry(hx * 2 - 0.007, height - board * 2, hz * 2 - 0.008), pages, [0.0015, height / 2, 0], 0, group);
    // Rounded back with its raised bands.
    const back = add(`${name}/dos`, new CylinderGeometry(height / 2, height / 2, hz * 2, 24), cover, [-hx, height / 2, 0], 0, group); back.rotation.x = Math.PI / 2; back.scale.x = 0.42;
    for (const z of [-0.62, -0.25, 0.25, 0.62]) { const band = add(`${name}/nerf`, new CylinderGeometry(height / 2 + 0.0006, height / 2 + 0.0006, 0.0022, 24), gold, [-hx, height / 2, z * hz], 0, group); band.rotation.x = Math.PI / 2; band.scale.x = 0.44; }
    // The block of pages, set back from the boards, must not shade itself.
    occluders.push({ kind: 'box', at, height, half: [hx - 0.003, hz - 0.005], yaw, on });
  };
  book('Livre/bas', [-0.142, 0, -0.062], [0.066, 0.048], 0.024, 0.32, 0x5a1712);
  book('Livre/haut', [-0.139, 0.024, -0.066], [0.056, 0.041], 0.017, -0.12, 0x24504a, true);

  const pewter = material(0xb9aa92, 0.36, { metalness: 0.8 }), cup = [0.03, 0, -0.15] as const;
  add('Gobelet', lathe(GOBLET), pewter, cup);
  // Foot, stem, then the bowl in four slices; a hair thinner than the metal, which must not shade itself.
  for (const [y, height, r0, r1] of [[0, 0.007, 0.0275, 0.0095], [0.007, 0.0345, 0.0042, 0.0046], [0.0415, 0.006, 0.0068, 0.0165], [0.0475, 0.0095, 0.0165, 0.0235], [0.057, 0.013, 0.0235, 0.0266], [0.07, 0.0278, 0.0266, 0.0282]]) {
    occluders.push({ kind: 'round', at: [cup[0], y, cup[2]], height: height + (y < 0.07 ? 0.0015 : 0), r0, r1, on: y > 0 ? true : undefined });
  }

  const fruit = [0.134, 0, 0] as const;
  add('Pomme', apple(), material(0xffffff, 0.34, { vertexColors: true }), fruit, 0.7);
  const stem = add('Pomme/queue', new CylinderGeometry(0.0012, 0.0008, 0.016, 8), material(0x3a2616, 0.9), [fruit[0] + 0.0014, 0.062, fruit[2]]); stem.rotation.z = -0.22;
  occluders.push({ kind: 'ball', at: [fruit[0], 0.032, fruit[2]], radius: 0.0352, tall: 0.0318 }, { kind: 'round', at: [fruit[0] + 0.0014, 0.056, fruit[2]], height: 0.0138, r0: 0.0012, r1: 0.0014 });

  const box = [-0.052, 0, 0.112] as const, yaw = 0.5, sleeve = add('Allumettes', new BoxGeometry(0.052, 0.014, 0.035), material(0x8c2f1c, 0.85), [box[0], 0.007, box[2]], yaw);
  add('Allumettes/etiquette', new BoxGeometry(0.043, 0.0003, 0.027), material(0xffffff, 0.8, { map: label() }), [0, 0.0071, 0], 0, sleeve as unknown as Group);
  add('Allumettes/grattoir', new BoxGeometry(0.05, 0.009, 0.0004), material(0x4a342c, 0.95), [0, 0, 0.0176], 0, sleeve as unknown as Group);
  occluders.push({ kind: 'box', at: box, height: 0.014, half: [0.026, 0.0175], yaw });
  const match = [0.028, 0, 0.1] as const, turn = -0.62;
  add('Allumette', new BoxGeometry(0.046, 0.0022, 0.0022), material(0xcaa56c, 0.85), [match[0], 0.0011, match[2]], turn);
  add('Allumette/tete', new SphereGeometry(0.0021, 16, 12), material(0x7a1810, 0.7), [match[0] + Math.cos(turn) * 0.0235, 0.0021, match[2] - Math.sin(turn) * 0.0235]).scale.x = 1.4;
  occluders.push({ kind: 'box', at: match, height: 0.0022, half: [0.0245, 0.0011], yaw: turn });

  // The mask reads plain closed solids, never drawn, never more than the shapes above.
  for (const shape of occluders) {
    const height = shape.kind === 'ball' ? shape.tall * 2 : shape.height;
    const geometry = shape.kind === 'box' ? new BoxGeometry(shape.half[0] * 2, height, shape.half[1] * 2) : new CylinderGeometry(shape.kind === 'ball' ? shape.radius : shape.r1, shape.kind === 'ball' ? shape.radius : shape.r0, height, 12);
    const solid = add('Table/solide', geometry, dark, [shape.at[0], shape.at[1] + (shape.kind === 'ball' ? 0 : height / 2), shape.at[2]], shape.kind === 'box' ? shape.yaw : 0);
    solid.visible = false; solids.push(solid);
  }
  root.userData.fireOccluders = occluders;
  return { occluders, solids };
}
