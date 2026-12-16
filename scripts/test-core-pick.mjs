// C170.1 / C170.4: aim on the drawn surfaces, CPU only (src/core/pick/surfacePick.ts).
import assert from 'node:assert/strict';
import { SurfacePicker } from '../src/core/pick/surfacePick.ts';
import { getPreset } from '../src/core/presets.ts';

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

picker.dispose(); placed.dispose();
for (const check of checks) console.log(`[core:pick] ${check}`);
