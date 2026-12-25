// C170.1 / C170.4: aim on the drawn surfaces, CPU only (src/core/pick/surfacePick.ts).
import assert from 'node:assert/strict';
import { SurfacePicker } from '../src/core/pick/surfacePick.ts';
import { getPreset } from '../src/core/presets.ts';
import { planPour, pourLanes, laneAt, POUR } from '../src/core/pick/pourPath.ts';
import * as THREE from 'three/webgpu';

const bois = getPreset('bois');
const props = bois.props.map((prop) => ({ solid: prop.solid, model: prop.model }));
const floor = { y: 0, min: [-0.9, 0, -0.9], max: [0.9, 1.8, 0.9] };
const picker = new SurfacePicker(props, floor, 7);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const len = (a) => Math.hypot(...a);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const towards = (from, to) => sub(to, from);
const checks = [];

// 1. A log seen from the recipe camera: wood, positive distance, unit normal facing the ray, stable revision.
const eye = bois.camera.position;
const first = picker.pick(eye, towards(eye, [0.15, 0.07, 0.05]));
assert.ok(first && first.kind === 'bois' && first.id.startsWith('piece-'));
assert.ok(first.distance > 0 && Math.abs(len(first.normal) - 1) < 1e-6 && dot(first.normal, towards(eye, first.point)) < 0);
assert.equal(first.revision, 7);
checks.push('bûche vue depuis la caméra de la recette : bois, distance positive, normale unitaire tournée vers l’œil, révision portée');

// 2. The point lies on the drawn surface: a second ray towards it meets the same object at the same distance.
const again = picker.pick(eye, towards(eye, first.point));
assert.equal(again.id, first.id);
assert.ok(Math.abs(again.distance - len(sub(first.point, eye))) < 1e-4);
checks.push('point sur la surface dessinée (re-visée au même point, écart < 0,1 mm)');

// 3. Two logs on top of each other: straight down at the crossing, the upper log answers.
const down = picker.pick([-0.0035, 1, 0], [0, -1, 0]);
assert.equal(down.id, 'piece-2');
assert.ok(down.point[1] > 0.2, `haut de la bûche supérieure : ${down.point[1]}`);
checks.push('deux bûches superposées : la bûche du dessus répond');

// 4. The front log hides the one behind: a ray through both stops on the nearer one.
const through = picker.pick([0.15, 0.07, -1.2], [0, 0, 1]);
const ids = new Set();
for (let z = -1.2; z < 1.2; z += 0.01) { const hit = picker.pick([0.15, 0.07, z], [0, 0, 1]); if (hit) ids.add(hit.id); }
assert.ok(ids.size >= 2, 'le rayon traverse deux bûches');
assert.ok(through.point[2] < 0.05, `bûche avant : z ${through.point[2]}`);
checks.push('bûche avant et bûche arrière : seul le premier contact est retenu');

// 5. Edge of a sawn end: along the axis of log 0, the cut answers with a normal along the axis.
const log0 = bois.solids[0];
const axis = sub(log0.b, log0.a).map((v) => v / len(sub(log0.b, log0.a)));
const beyond = log0.a.map((v, i) => v - axis[i] * 0.6);
const cut = picker.pick(beyond, axis);
assert.equal(cut.id, 'piece-0');
assert.ok(Math.abs(dot(cut.normal, axis)) > 0.9, `normale de la coupe : ${dot(cut.normal, axis)}`);
const rim = picker.pick(beyond.map((v, i) => v + [0, 0.058, 0][i]), axis);
assert.ok(rim && rim.id === 'piece-0', 'bord de la coupe');
checks.push('bord d’une coupe : la face sciée répond, normale le long de l’axe');

// 6. A non-uniform scale keeps the bark normal perpendicular to the axis (normal matrix).
const middle = log0.a.map((v, i) => (v + log0.b[i]) / 2);
const side = picker.pick([middle[0], 1, middle[2]], [0, -1, 0]);
assert.ok(Math.abs(dot(side.normal, axis)) < 0.2, `écorce : ${dot(side.normal, axis)}`);
checks.push('écorce sous échelle non uniforme : normale perpendiculaire à l’axe');

// 7. Grazing ray just over the top of log 0: finite, and either the wood or what lies beyond.
const top = 0.07 + 0.065;
const graze = picker.pick([middle[0] - 1, top - 0.002, middle[2]], [1, 0.0005, 0]);
assert.ok(!graze || graze.point.every(Number.isFinite));
checks.push('surface rasante : résultat fini, pas de valeur non définie');

// 8. A hole between the logs reaches the floor; the sky and the floor outside the domain give nothing.
const hole = picker.pick([0.32, 1, 0.3], [0, -1, 0]);
assert.equal(hole.id, 'sol');
assert.deepEqual(hole.normal, [0, 1, 0]);
assert.equal(picker.pick(eye, [0, 1, 0]), null);
assert.equal(picker.pick([2, 1, 0], [0, -1, 0]), null);
checks.push('trou entre les bûches : le sol ; ciel et sol hors domaine : aucun contact (pas de rabattement)');

// 9. A moved log (scene v2): the aim follows the moved solid, not the recipe one.
const moved = props.map((prop, index) => index === 2 ? { ...prop, solid: { ...prop.solid, a: [0.4, 0.06, -0.3], b: [0.45, 0.06, 0.28] } } : prop);
const placed = new SurfacePicker(moved, floor, 8);
assert.notEqual(placed.pick([-0.0035, 1, 0], [0, -1, 0]).id, 'piece-2');
assert.equal(placed.pick([0.425, 1, 0], [0, -1, 0]).id, 'piece-2');
assert.equal(placed.pick([0.425, 1, 0], [0, -1, 0]).revision, 8);
checks.push('bûche v2 déplacée : la visée suit la pièce déplacée, nouvelle révision');

// 10. Pour from the rose: the top of a log receives it as aimed; under an overhang, the upper log blocks it.
const height = 1.8 * 0.31, radius = 1.8 * 0.087;
const onTop = picker.pour(down, height, radius);
assert.equal(onTop.blocked, false);
assert.deepEqual(onTop.impact, down);
let blocked = 0, consistent = 0;
for (let x = -0.25; x <= 0.25; x += 0.01) {
  const aim = picker.pick([x, 0.075, -1.2], [0, 0, 1]);
  if (!aim) continue;
  const pour = picker.pour(aim, height, radius);
  const firstDown = picker.pick([aim.point[0], aim.point[1] + height, aim.point[2]], [0, -1, 0]);
  assert.equal(pour.impact.id, firstDown.id);
  consistent++;
  if (pour.blocked) { blocked++; assert.notEqual(pour.impact.id, aim.id); }
}
assert.ok(consistent > 10 && blocked > 0, `pluie arrêtée par la bûche du dessus : ${blocked}/${consistent}`);
checks.push(`versement : le dessus reçoit l’eau visée ; sous une bûche, la bûche supérieure l’arrête (${blocked}/${consistent} visées)`);

// 11. Negative control: the former aim (vertical plane through the orbit target) is not on the wood.
// Any point of the ray reprojects onto the pointer, so the check that fails is the contact depth.
const target = bois.camera.target;
const view = sub(target, eye); view[1] = 0;
const normal = view.map((v) => v / len(view));
const ray = towards(eye, [0.15, 0.07, 0.05]).map((v, _, a) => v / len(a));
const t = dot(sub(target, eye), normal) / dot(ray, normal);
const planePoint = eye.map((v, i) => v + ray[i] * t);
const contact = picker.pick(eye, ray);
const gap = Math.abs(len(sub(planePoint, eye)) - contact.distance);
assert.ok(gap > 0.05, `le plan central tombe à ${gap.toFixed(3)} m du bois`);
checks.push(`contre-épreuve : le plan central de l’ancienne visée tombe à ${(gap * 100).toFixed(1)} cm de la surface visée ; le contrôle de profondeur l’aurait refusé`);

// C170.3 — the triangle tree answers like the Three.js raycaster on the same meshes (log model, capsules, boxes).
{
  const cabane = getPreset('cabane');
  let compared = 0;
  for (const recipe of [bois, cabane]) {
    const pieces = recipe.props.map((prop) => ({ solid: prop.solid, model: prop.model }));
    const tree = new SurfacePicker(pieces, null, 1);
    const meshes = tree.root.children;
    const raycaster = new THREE.Raycaster();
    const from = recipe.camera.position;
    for (let i = 0; i < 400; i += 1) {
      const to = [Math.sin(i * 1.3) * 0.6, 0.02 + (i % 37) / 37 * 0.6, Math.cos(i * 0.7) * 0.6];
      const dir = towards(from, to);
      const mine = tree.pick(from, dir);
      raycaster.set(new THREE.Vector3(...from), new THREE.Vector3(...dir).normalize());
      const theirs = raycaster.intersectObjects(meshes, false)[0];
      assert.equal(Boolean(mine), Boolean(theirs), `rayon ${i} : contact différent de Three.js`);
      if (!mine) continue;
      compared++;
      assert.equal(mine.id, theirs.object.userData.id);
      assert.ok(Math.abs(mine.distance - theirs.distance) < 1e-5, `distance ${mine.distance} / ${theirs.distance}`);
    }
    tree.dispose();
  }
  assert.ok(compared > 300, `contacts comparés : ${compared}`);
  checks.push(`arbre de triangles : mêmes pièces et mêmes distances que Three.js sur ${compared} contacts (Bois, Cabane)`);
}

// C170.3 — the arc from a visible spout. Recipe camera, 16:10 frame.
const camera = new THREE.PerspectiveCamera(bois.camera.fov ?? 40, 1.6, 0.01, 50);
camera.position.set(...eye); camera.lookAt(...bois.camera.target); camera.updateMatrixWorld();
const projectView = {
  right: new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).toArray(),
  project: (p) => new THREE.Vector3(...p).project(camera).toArray(),
};
const clearBetween = (pick, a, b) => { const d = sub(b, a); return !pick.pick(a, d, len(d) * 0.999); };

// 12. Arcs onto the logs: they land on the aim, start at a visible spout 30 cm above it and meet nothing on the way.
const aims = [];
for (let x = -0.3; x <= 0.3; x += 0.02) for (const y of [0.04, 0.09, 0.16, 0.22]) {
  const aim = picker.pick(eye, towards(eye, [x, y, 0.05]));
  if (aim && aim.kind === 'bois') aims.push(aim);
}
let landed = 0, visible = 0;
for (const aim of aims) {
  const plan = planPour(picker, aim, projectView);
  assert.deepEqual(plan.path[0], plan.spout);
  assert.deepEqual(plan.path.at(-1), plan.impact.point);
  const toEye = sub(eye, plan.spout);
  assert.ok(dot(plan.edge, toEye) / len(toEye) < 0.4, 'le bec ne part pas vers la caméra');
  for (let i = 0; i + 1 < plan.path.length - 1; i += 1) assert.ok(clearBetween(picker, plan.path[i], plan.path[i + 1]), 'le trajet ne traverse rien avant son contact');
  if (plan.blocked) {
    // Undersides and faces under the crossing log: the water stops higher up, on what overhangs the aim.
    assert.ok(plan.impact.point[1] > aim.point[1] + 0.005, `eau arrêtée sous le point visé (${aim.id})`);
    continue;
  }
  landed++;
  assert.deepEqual(plan.impact, aim);
  assert.ok(Math.abs(plan.spout[1] - aim.point[1] - POUR.rise) < 1e-9 || Math.abs(plan.spout[1] - aim.point[1] - POUR.rise * 1.6) < 1e-9);
  if (plan.visible) visible++;
}
assert.ok(aims.length > 40 && landed / aims.length > 0.85 && visible === landed, `arcs posés ${landed}/${aims.length}, bec visible ${visible}`);
checks.push(`trajet : ${landed}/${aims.length} visées sur le bois reçoivent l’arc sans rien traverser, bec visible et hors du point visé ; les autres (dessous, sous la bûche croisée) s’arrêtent plus haut, sur ce qui les surplombe`);

// 13. Where the C170 vertical pour was stopped by the upper log, the spout moves and the arc reaches the aim.
let stopped = 0, reached = 0;
for (const aim of aims) {
  if (!picker.pour(aim, 1.8 * 0.31, 0.157).blocked) continue;
  stopped++;
  if (!planPour(picker, aim, projectView).blocked) reached++;
}
assert.ok(stopped > 0 && reached > 0, `bec déplacé : ${reached}/${stopped}`);
checks.push(`bec déplacé : ${reached} des ${stopped} visées que la pluie verticale n’atteignait pas sont atteintes`);

// 14. A lid over the whole fire: every arc stops on it, the impact is that contact and the path ends there.
const lid = [...props, { solid: { shape: 'box', a: [0, 0.3, 0], b: [0.85, 0.02, 0.5] } }];
const covered = new SurfacePicker(lid, floor, 9);
const under = covered.pick(eye, towards(eye, [0.15, 0.07, 0.05]));
assert.ok(under && under.kind === 'bois', 'la bûche reste visible sous le couvercle');
const lidPlan = planPour(covered, under, projectView);
assert.equal(lidPlan.blocked, true);
assert.equal(lidPlan.impact.id, `piece-${props.length}`);
assert.ok(lidPlan.flightToImpact < lidPlan.flight && Math.abs(lidPlan.path.at(-1)[1] - 0.32) < 1e-3, 'trajet coupé sur le couvercle');
checks.push('trajet obstrué partout : l’eau s’arrête sur l’obstacle, signalé comme bloqué, trajet coupé à ce contact');

// 15. Drop lanes: none goes on after its first contact, and each ends on a surface (or at the end of its fall).
const lanePlan = planPour(picker, aims[Math.floor(aims.length / 2)], projectView);
const lanes = pourLanes(picker, lanePlan, 0.157);
let ended = 0;
for (let j = 0; j < lanes.ends.length; j += 1) {
  const end = lanes.ends[j];
  for (let k = 0; k < 12; k += 1) assert.ok(clearBetween(picker, laneAt(lanePlan, lanes, j, end * k / 12), laneAt(lanePlan, lanes, j, end * (k + 1) / 12 * 0.995)), `couloir ${j} traverse une surface`);
  const tail = laneAt(lanePlan, lanes, j, end * 0.98), past = laneAt(lanePlan, lanes, j, end * 1.02 + 1e-4);
  if (!clearBetween(picker, tail, past)) ended++;
  else assert.ok(Math.abs(end - lanePlan.flight * POUR.overshoot) < 1e-6);
}
assert.ok(ended > lanes.ends.length * 0.8, `gouttes arrêtées au contact : ${ended}/${lanes.ends.length}`);
checks.push(`gouttes : aucune après son premier contact ; ${ended}/${lanes.ends.length} couloirs finissent sur une surface`);

// 16. The spout does not follow the height of the domain (C170 drew the can at 31 % of it).
const tall = new SurfacePicker(props, { y: 0, min: [-1.8, 0, -1.8], max: [1.8, 3.6, 1.8] }, 10);
assert.deepEqual(planPour(tall, lanePlan.aim, projectView).spout, lanePlan.spout);
checks.push('gabarit découplé : même bec pour un domaine deux fois plus haut');

// 17. C214: a pointer on the flames above the wood waters the wood right under it; beside the fire or far above, nothing.
let onFlames = 0;
for (const x of [-0.2, -0.1, 0, 0.1, 0.2]) for (const y of [0.5, 0.8, 1.1]) {
  const ray = towards(eye, [x, y, 0]);
  if (picker.pick(eye, ray)) continue;
  const under = picker.underFlames(eye, ray, 1.08);
  assert.ok(under && under.kind === 'bois' && Math.hypot(under.point[0] - x, under.point[2]) < 0.35, `flamme (${x}, ${y}) : ${JSON.stringify(under?.point)}`);
  onFlames++;
}
assert.ok(onFlames >= 10, `visées dans la flamme : ${onFlames}`);
for (const away of [[0, 1.75, 0], [1.2, 0.8, -1], [-1.2, 0.8, 1]]) assert.equal(picker.underFlames(eye, towards(eye, away), 1.08), null, `à côté du feu : ${away}`);
assert.equal(new SurfacePicker([], floor, 11).underFlames(eye, towards(eye, [0, 0.8, 0]), 1.08), null);
checks.push(`pointeur sur les flammes : ${onFlames} visées tombent sur le bois juste dessous, aucune à côté du feu`);

picker.dispose(); placed.dispose(); covered.dispose(); tall.dispose();
for (const check of checks) console.log(`[core:pick] ${check}`);
