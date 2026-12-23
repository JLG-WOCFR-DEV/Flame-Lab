// C208: shapes that hide the candle's flame (CPU mirror against rays shot at an ellipsoid of light), the
// flame summed up as one ball, and the things set on the table. CPU only.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FLAME_SHADOW, FlameShadows, hiddenByBall, hiddenByBox, hiddenByRound, litByFlame } from '../src/core/render/flameShadows.ts';
import { DECOR_LIGHT_CLUSTER, decorFlame, decorLightList } from '../src/core/render/decorLight.ts';
import { addStillLife } from '../src/app/scenes/stillLife.ts';
import { disposeDecor } from '../src/app/scenes/disposeDecor.ts';

const checks = [];
let seed = 7; const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
const between = (a, b) => a + (b - a) * random();

/** Does the segment from + t·d, 0 < t < 1, meet the shape? Exact, by its own geometry. */
const meets = {
  round(s, p, d) { for (let i = 1; i < 400; i += 1) { const t = i / 400, y = p[1] + d[1] * t - s.at[1]; if (y < 0 || y > s.height) continue; if (Math.hypot(p[0] + d[0] * t - s.at[0], p[2] + d[2] * t - s.at[2]) < s.r0 + (s.r1 - s.r0) * y / s.height) return true; } return false; },
  box(s, p, d) { const c = Math.cos(s.yaw), n = Math.sin(s.yaw); for (let i = 1; i < 400; i += 1) { const t = i / 400, x = p[0] + d[0] * t - s.at[0], z = p[2] + d[2] * t - s.at[2], y = p[1] + d[1] * t - s.at[1]; if (y > 0 && y < s.height && Math.abs(c * x - n * z) < s.half[0] && Math.abs(n * x + c * z) < s.half[1]) return true; } return false; },
  ball(s, p, d) { for (let i = 1; i < 400; i += 1) { const t = i / 400; if (((p[0] + d[0] * t - s.at[0]) / s.radius) ** 2 + ((p[1] + d[1] * t - s.at[1]) / s.tall) ** 2 + ((p[2] + d[2] * t - s.at[2]) / s.radius) ** 2 < 1) return true; } return false; },
};
/** Within a hair of the shape: contact, where the penumbra is thinner than its floor. */
function touches(s, p) {
  const x = p[0] - s.at[0], z = p[2] - s.at[2], c = Math.cos(s.yaw ?? 0), n = Math.sin(s.yaw ?? 0), hair = 0.0015;
  if (s.kind === 'ball') return Math.hypot(x, p[1] - s.at[1], z) < s.radius + hair;
  if (p[1] < s.at[1] - hair || p[1] > s.at[1] + s.height + hair) return false;
  return s.kind === 'box' ? Math.abs(c * x - n * z) < s.half[0] + hair && Math.abs(n * x + c * z) < s.half[1] + hair : Math.hypot(x, z) < Math.max(s.r0, s.r1) + hair;
}
/** Share hidden, by rays shot at 60 points of the disc the ball of light shows. */
function shot(shape, p, d, side, up) {
  const l = Math.hypot(d[0], d[2]), ax = -d[2] / l, az = d[0] / l; let hit = 0;
  for (let i = 0; i < 60; i += 1) { const r = Math.sqrt((i + 0.5) / 60), a = i * 2.39996; if (meets[shape.kind](shape, p, [d[0] + ax * side * r * Math.cos(a), d[1] + up * r * Math.sin(a), d[2] + az * side * r * Math.cos(a)])) hit += 1; }
  return hit / 60;
}
function compare(shape, hidden, cases) {
  const flame = [0.0015, 0.07, 0.0004], side = 0.0055, up = 0.0095; let worst = 0, sum = 0, dark = 0;
  for (let i = 0; i < cases; i += 1) {
    // From the flame past the shape, to the table, to the wall or halfway.
    const r = (shape.half?.[0] ?? shape.radius ?? shape.r1) * 1.5, q = [shape.at[0] + between(-r, r), Math.max(0, shape.at[1] - (shape.tall ?? 0)) + (shape.height ?? shape.tall * 2) * between(-0.1, 1.2), shape.at[2] + between(-r, r)];
    const far = [q[1] < flame[1] ? (flame[1] - 0.0008) / (flame[1] - q[1]) : 9, q[2] < 0 ? 0.28 / -q[2] : 9, between(1.3, 5)], p = flame.map((v, a) => v + (q[a] - v) * Math.max(1.02, Math.min(...far)));
    if (touches(shape, p)) continue;
    const d = flame.map((v, a) => v - p[a]), exact = shot(shape, p, d, side, up), got = hidden(shape, p, d, side, up);
    worst = Math.max(worst, Math.abs(got - exact)); sum += Math.abs(got - exact); dark += exact > 0.5 ? 1 : 0;
  }
  return { mean: sum / cases, worst, dark: dark / cases };
}

{
  const shapes = [
    ['bol du gobelet', { kind: 'round', at: [0.03, 0.057, -0.15], height: 0.041, r0: 0.0235, r1: 0.0282 }, hiddenByRound, 0.02, 0.35],
    ['pied droit', { kind: 'round', at: [0.09, 0, 0.05], height: 0.05, r0: 0.012, r1: 0.012 }, hiddenByRound, 0.02, 0.35],
    ['livre', { kind: 'box', at: [-0.142, 0, -0.062], height: 0.041, half: [0.063, 0.043], yaw: 0.32 }, hiddenByBox, 0.03, 0.5],
    ['boîte', { kind: 'box', at: [-0.052, 0, 0.112], height: 0.014, half: [0.026, 0.0175], yaw: 0.5 }, hiddenByBox, 0.03, 0.5],
    ['pomme', { kind: 'ball', at: [0.134, 0.032, 0], radius: 0.0352, tall: 0.0318 }, hiddenByBall, 0.02, 0.3],
  ];
  const seen = shapes.map(([name, shape, hidden, mean, worst]) => {
    const r = compare(shape, hidden, 900);
    assert.ok(r.dark > 0.2, `${name} : des points dans l’ombre (${r.dark})`);
    assert.ok(r.mean < mean && r.worst < worst, `${name} : écart moyen ${r.mean.toFixed(3)}, au pire ${r.worst.toFixed(2)}`);
    return `${name} ${r.mean.toFixed(3)}/${r.worst.toFixed(2)}`;
  });
  checks.push(`ombre calculée contre 60 rayons par point, écart moyen/au pire : ${seen.join(', ')}`);
}
{
  const pole = { at: [0.1, 0, 0], height: 0.1, r0: 0.01, r1: 0.01 }, p = [0.4, 0.05, 0];
  const edge = (z, side) => { let a = 0, b = 0.2; for (let i = 0; i < 40; i += 1) { const m = (a + b) / 2; if (hiddenByRound(pole, [p[0], p[1], m], [-p[0], 0.02, z - m], side, 0.01) > 0.5) a = m; else b = m; } return a; };
  const moved = edge(-0.004, 0.005) - edge(0, 0.005);
  assert.ok(moved > 0.010 && moved < 0.014, `l’ombre bouge trois fois plus que la flamme, à l’opposé (${moved})`);
  const blur = (x) => { const share = (z) => hiddenByRound(pole, [x, 0.05, z], [-x, 0.02, -z], 0.005, 0.01); let n = 0; for (let z = 0; z < 0.2; z += 0.0002) if (share(z) > 0.05 && share(z) < 0.95) n += 1; return n * 0.0002; };
  assert.ok(blur(0.4) > 4 * blur(0.13), `nette près de l’objet, floue loin (${blur(0.13)} m, ${blur(0.4)} m)`);
  assert.equal(hiddenByRound(pole, [0.05, 0.05, 0], [-0.05, 0.02, 0], 0.005, 0.01), 0, 'rien n’est caché devant l’objet');
  for (const d of [[-0.2, 0, 0], [0, 0.05, 0], [0, 0, 1e-12]]) for (const f of [hiddenByRound, hiddenByBox, hiddenByBall]) assert.ok(Number.isFinite(f({ ...pole, half: [0.01, 0.01], yaw: 0, radius: 0.01, tall: 0.01 }, [0.3, 0.01, 0], d, 0.005, 0.01)), 'valeur finie');
  checks.push(`la flamme bouge de 4 mm, le bord de l’ombre de ${(moved * 1000).toFixed(1)} mm ; pénombre qui s’élargit avec la distance`);
}
{
  const dims = [4, 8, 4], burning = new Map([[17, { rgb: [4, 2, 0.4], centre: [0.9, 0.5, 0.2] }], [18, { rgb: [4, 2, 0.4], centre: [0.1, 0.5, 0.2] }], [22, { rgb: [2, 1, 0.2], centre: [0.1, 0.4, 0.2] }]]);
  const at = (i) => { const c = burning.get(i); return c ? { ...c, luma: c.rgb[0] * 0.2126 + c.rgb[1] * 0.7152 + c.rgb[2] * 0.0722 } : { rgb: [0, 0, 0], luma: 0, centre: [0.5, 0.5, 0.5] }; };
  const list = decorLightList(128, at), flame = decorFlame(FLAME_SHADOW.lights, list, dims, at);
  assert.deepEqual(list, [17, 18, 22]); assert.deepEqual(flame.power, [10, 5, 1]);
  assert.ok(Math.abs(flame.centre[0] - 2.02 * DECOR_LIGHT_CLUSTER) < 0.01 * DECOR_LIGHT_CLUSTER, `centre pondéré ${flame.centre}`);
  assert.ok(flame.up > flame.side && flame.side > Math.sqrt(1 / 3) - 1e-9, 'une flamme haute est plus haute que large');
  const none = decorFlame(8, [], dims, at); assert.deepEqual(none.power, [0, 0, 0]); assert.ok(none.centre.every(Number.isFinite) && Number.isFinite(none.up), 'éteinte : aucune valeur infinie');
  checks.push('la flamme résumée en une boule : centre, puissance, taille ; éteinte, rien');
}
{
  const root = new THREE.Group(), { occluders, solids } = addStillLife(root), names = new Set();
  root.traverse((o) => { if (o.isMesh) names.add(o.name); });
  for (const name of ['Table/plateau', 'Mur', 'Livre/bas/pages', 'Gobelet', 'Pomme', 'Allumettes', 'Allumette']) assert.ok(names.has(name), name);
  for (const s of occluders) {
    const reach = s.kind === 'box' ? Math.hypot(...s.half) : s.kind === 'ball' ? s.radius : Math.max(s.r0, s.r1);
    assert.ok(Math.hypot(s.at[0], s.at[2]) - reach > 0.0447, 'aucun objet dans la coupelle'); assert.ok(Math.max(Math.abs(s.at[0]), Math.abs(s.at[2])) > 0.04, 'hors du volume simulé');
    assert.ok(s.kind === 'ball' ? Math.abs(s.at[1] - s.tall) < 0.001 : s.at[1] >= 0, 'posé sur la table');
  }
  assert.equal(solids.length, occluders.length + 1); assert.ok(solids.slice(1).every((m) => !m.visible), 'les solides du masque ne se dessinent pas');
  root.traverse((o) => { if (o.isMesh) assert.equal(o.material.userData.litByFlame, true, `${o.name} éclairé par la flamme`); });
  const light = new FlameShadows(); assert.equal(light.dressed, false);
  light.setOccluders(occluders, { x: 0.1, y: 0, z: 0 }); assert.equal(light.dressed, true);
  assert.ok(Math.abs(light.values.rounds[0].x - occluders.find((s) => s.kind === 'round').at[0] - 0.1) < 1e-9, 'un décor déplacé emporte ses ombres'); light.setOccluders([]); assert.equal(light.dressed, false);
  assert.throws(() => light.setOccluders(Array(FLAME_SHADOW.boxes + 1).fill(occluders.find((s) => s.kind === 'box'))), /Trop d’objets/);
  const plain = new THREE.MeshStandardMaterial(), lit = litByFlame(new THREE.MeshStandardMaterial());
  assert.notEqual(plain.customProgramCacheKey(), lit.customProgramCacheKey(), 'un matériau ordinaire garde son programme');
  let triangles = 0; root.traverse((o) => { if (o.isMesh) triangles += (o.geometry.index?.count ?? o.geometry.getAttribute('position').count) / 3; });
  assert.ok(triangles < 16000, `${triangles} triangles`);
  disposeDecor(root); assert.equal(root.children.length, 0);
  checks.push(`${occluders.length} formes, ${triangles} triangles, tout hors du volume simulé et posé sur la table`);
}
console.log(`core flame shadows: ${checks.length} contrôles\n  - ${checks.join('\n  - ')}`);
