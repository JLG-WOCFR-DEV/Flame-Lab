/**
 * C215: the watering can, one shape for both pours: a round body with a half cover, a long curved spout, a brass rose
 * and one bent handle. Its rose is at the origin, the body lies along -X; about 34 cm long. Drawing only.
 */
import { BufferAttribute, BufferGeometry, DoubleSide, Group, LatheGeometry, Mesh, MeshStandardNodeMaterial, Vector2 } from 'three/webgpu';
import { cameraPosition, float, mix, mx_noise_float, normalWorld, positionLocal, positionWorld, smoothstep, vec3 } from 'three/tsl';
import type { Vec3 } from '../sim/emitters.ts';
import { emptySweep, smoothLine, sweep, type Sweep } from './sweep.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;

/** Middle of the foot of the body, its radius and height (m). */
const BODY = { x: -0.232, y: -0.082, radius: 0.066, height: 0.122 } as const;
const HOLES = 24;

const tube = (parts: Sweep): BufferGeometry => {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(parts.spine.map((v, i) => v + parts.offset[i])), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(parts.normal), 3));
  geometry.setIndex(parts.index);
  return geometry;
};

/** Enamel or brass, with a little light of its own: the can stays readable at night, over a drowned fire. */
function skin(color: Vec3, worn: Vec3, roughness: number, metalness: number): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial({ metalness, side: DoubleSide });
  const wear = smoothstep(0.38, 0.62, (mx_noise_float((positionLocal as Node).mul(34)) as Node).mul(0.7).add((mx_noise_float((positionLocal as Node).mul(120)) as Node).mul(0.3))).toVar();
  const shade = mix(vec3(...color), vec3(...worn), wear);
  material.colorNode = shade;
  material.roughnessNode = mix(float(roughness), float(0.75), wear);
  const facing = (normalWorld as Node).dot((cameraPosition as Node).sub(positionWorld).normalize()).abs();
  material.emissiveNode = shade.mul(facing.mul(0.16).add(0.16)).add(shade.mul(vec3(0.75, 0.9, 1.1)).add(0.014).mul(facing.oneMinus().pow(2.5)).mul(0.6));
  return material;
}

export function wateringCan(): { readonly group: Group; dispose(): void } {
  const group = new Group(), { x, y, radius: r, height: h } = BODY, owned: { dispose(): void }[] = [];
  const enamel = skin([0.035, 0.145, 0.125], [0.02, 0.075, 0.068], 0.34, 0), brass = skin([0.62, 0.4, 0.16], [0.3, 0.19, 0.09], 0.36, 0.65);
  const dark = new MeshStandardNodeMaterial({ color: 0x05080a, roughness: 0.12, metalness: 0 });
  owned.push(enamel, brass, dark);
  const add = (geometry: BufferGeometry, material: MeshStandardNodeMaterial, at: Vec3 = [0, 0, 0]) => { const mesh = new Mesh(geometry, material); mesh.position.set(...at); mesh.castShadow = true; group.add(mesh); owned.push(geometry); return mesh; };

  // Body: a foot, two hoops, a slight taper, a rolled lip; the water a little below it.
  const wall = [[0, 0], [0.98, 0], [1.03, 0.012], [1.03, 0.045], [0.99, 0.06], [0.975, 0.3], [0.955, 0.66], [0.985, 0.68], [0.985, 0.72], [0.945, 0.74], [0.93, 0.95], [0.965, 0.965], [0.965, 1], [0.91, 1.005], [0.905, 0.8]];
  add(new LatheGeometry(wall.map(([q, v]) => new Vector2(q * r, v * h)), 44), enamel, [x, y, 0]);
  add(new LatheGeometry([new Vector2(0, 0), new Vector2(0.92 * r, 0)], 32), dark, [x, y + 0.86 * h, 0]);
  // Half cover on the side of the spout, swollen, as on the cans that pour without spilling.
  const cover = Array.from({ length: 9 }, (_, i) => { const a = i / 8 * Math.PI / 2; return new Vector2(0.95 * r * Math.cos(a), 0.3 * r * Math.sin(a)); });
  add(new LatheGeometry(cover, 26, 0, Math.PI), enamel, [x, y + h, 0]);

  const metal = emptySweep(), rounds = emptySweep();
  // Spout: from low on the body, up and over to the rose.
  sweep(metal, smoothLine([[x + 0.8 * r, y + 0.2 * h, 0], [x + 1.45 * r, y + 0.33 * h, 0], [-0.075, -0.014, 0], [-0.034, 0.012, 0], [-0.012, 0.011, 0]], 7), (u) => 0.0185 - 0.0115 * Math.min(1, u * 1.35) ** 0.8, 18);
  // One handle, from the front of the lip, over the top and down to the back.
  sweep(metal, smoothLine([[x + 0.55 * r, y + 1.14 * h, 0], [x + 0.35 * r, y + 1.52 * h, 0], [x - 0.35 * r, y + 1.62 * h, 0], [x - 1.25 * r, y + 1.36 * h, 0], [x - 1.62 * r, y + 0.86 * h, 0], [x - 1.4 * r, y + 0.42 * h, 0], [x - 0.95 * r, y + 0.24 * h, 0]], 7), () => 0.0072, 12, 0.8);
  // Brace of the spout.
  sweep(metal, [[x + 0.88 * r, y + 0.93 * h, 0], [-0.088, -0.006, 0]], () => 0.0034, 8);
  add(tube(metal), enamel);
  // Rose: a flared cone, its domed face and its holes, turned to the ground ahead.
  const nose: Vec3 = [0.88, -0.475, 0], at = (d: number): Vec3 => [-0.014 + nose[0] * d, 0.0125 + nose[1] * d, 0];
  sweep(rounds, [at(0), at(0.004), at(0.012), at(0.022), at(0.0225), at(0.026), at(0.0275)], (u) => [0.0085, 0.0095, 0.015, 0.0255, 0.0268, 0.0268, 0.0225][Math.round(u * 6)], 26);
  add(tube(rounds), brass);
  const holes = emptySweep(), across: Vec3 = [-nose[1], nose[0], 0];
  for (let i = 0; i < HOLES; i += 1) {
    const d = 0.02 * Math.sqrt((i + 0.4) / HOLES), a = i * 2.39996, q = Math.cos(a) * d, z = Math.sin(a) * d, p = at(0.0275);
    const c: Vec3 = [p[0] + across[0] * q, p[1] + across[1] * q, z];
    sweep(holes, [c, [c[0] + nose[0] * 0.0006, c[1] + nose[1] * 0.0006, z]], () => 0.0013, 6);
  }
  add(tube(holes), dark);
  return { group, dispose() { for (const item of owned) item.dispose(); } };
}
