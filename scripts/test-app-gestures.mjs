// C68: grimoire gestures on recorded and noisy traces, ambiguous traces, keyboard
// equivalents, the grimoire hook with CPU doubles, and the arena recipe. CPU only:
// no renderer, no device. All effects are visual.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { transformWithOxc } from 'vite';
import { parseAst } from 'rolldown/parseAst';
import { Vector3 } from 'three';
import {
  GESTURE_LABEL, GESTURE_SETTINGS, GESTURE_SPELL, GROUND_SPELLS, SPELL_KEYS, classifyStroke, createGestureRecognizer, floorHit,
  measureStroke, spellAim, toNdc,
} from '../src/app/gestures.ts';
import { SPELLS, compileSpell, createSpellSpace, spellInfo } from '../src/core/spells/grimoire.ts';
import { createSpellBook } from '../src/core/spells/book.ts';
import { showDomain } from '../src/core/show/score.ts';
import { getPreset, PRESETS } from '../src/core/presets.ts';
import { createGridSpec } from '../src/core/sim/gridSpec.ts';
import { MAX_BRUSHES } from '../src/core/sim/emitters.ts';
import { TSL_ONLY_PRESETS } from '../src/core/engine/select.ts';
import { acceptsStudioShortcut } from '../src/app/keyboardShortcuts.ts';

const DT = 1 / 60;

// ---------------------------------------------------------------------------
// Traces. A seeded model of a hand: variable speed (eased), tremor, bow, sampling
// at 60 to 125 Hz. No human trace was recorded for this lot (journal C68): the
// « recorded » set below is a fixed-seed draw kept as data, the noisy sets are
// fresh draws at three noise levels and two viewport sizes.
// ---------------------------------------------------------------------------
function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const gauss = (rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
const ease = (u) => u * u * (3 - 2 * u);

/** Samples a parametric path p(u), u in [0, 1], over `duration` ms. */
function sampled(rng, duration, path, jitter, t0 = 1000) {
  const points = [];
  const period = 8 + rng() * 8.5;
  for (let t = 0; ; t += period * (0.8 + 0.4 * rng())) {
    const u = Math.min(1, t / duration);
    const [x, y] = path(ease(u));
    points.push({ x: x + gauss(rng) * jitter, y: y + gauss(rng) * jitter, t: t0 + Math.min(t, duration) });
    if (u >= 1) break;
  }
  return points;
}

/** One trace of `kind` in a viewport `width` × `height`; `noise` in units of the smaller side. */
function draw(kind, rng, { width, height, noise }) {
  const unit = Math.min(width, height);
  const cx = width * (0.35 + 0.3 * rng()), cy = height * (0.35 + 0.3 * rng());
  const jitter = noise * unit;
  const angle = 2 * Math.PI * rng();
  const tremor = Math.min(jitter, 0.004 * unit);
  switch (kind) {
    case 'appui': {
      const duration = 450 + rng() * 750;
      return [sampled(rng, duration, () => [cx, cy], tremor)];
    }
    case 'double-appui': {
      const first = sampled(rng, 60 + rng() * 120, () => [cx, cy], tremor);
      const gap = 80 + rng() * 170;
      const dx = (rng() - 0.5) * 0.04 * unit, dy = (rng() - 0.5) * 0.04 * unit;
      const second = sampled(rng, 60 + rng() * 120, () => [cx + dx, cy + dy], tremor, first.at(-1).t + gap);
      return [first, second];
    }
    case 'trait': case 'balayage': {
      const length = (kind === 'trait' ? 0.3 + 0.3 * rng() : 0.08 + 0.09 * rng()) * unit;
      const duration = kind === 'trait' ? 250 + rng() * 450 : 90 + rng() * 160;
      const bow = (rng() - 0.5) * 0.06 * length;
      const ux = Math.cos(angle), uy = Math.sin(angle);
      return [sampled(rng, duration, (u) => {
        const along = (u - 0.5) * length, side = bow * 4 * u * (1 - u);
        return [cx + ux * along - uy * side, cy + uy * along + ux * side];
      }, jitter)];
    }
    case 'boucle': {
      const radius = (0.08 + 0.12 * rng()) * unit, squash = 0.7 + 0.3 * rng(), turns = 0.95 + 0.17 * rng();
      const sense = rng() < 0.5 ? 1 : -1, duration = 500 + rng() * 600;
      return [sampled(rng, duration, (u) => {
        const a = angle + sense * 2 * Math.PI * turns * u;
        return [cx + radius * Math.cos(a), cy + radius * squash * Math.sin(a)];
      }, jitter)];
    }
    case 'spirale': {
      const turns = 1.7 + 0.9 * rng(), inner = 0.025 * unit, outer = (0.12 + 0.08 * rng()) * unit;
      const outward = rng() < 0.7, sense = rng() < 0.5 ? 1 : -1, duration = 800 + rng() * 800;
      return [sampled(rng, duration, (u) => {
        const r = outward ? inner + (outer - inner) * u : outer - (outer - inner) * u;
        const a = angle + sense * 2 * Math.PI * turns * u;
        return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
      }, jitter)];
    }
  }
  throw new Error(kind);
}

/** Feeds the strokes of one trace to a fresh recognizer; a lone tap is expired. */
function recognise(strokes, unit) {
  const recognizer = createGestureRecognizer();
  let result = null;
  for (const stroke of strokes) result = recognizer.stroke(stroke, unit) ?? result;
  if (recognizer.pending) result = recognizer.expire(strokes.at(-1).at(-1).t + GESTURE_SETTINGS.doubleGapMs + 1);
  return result;
}

const KINDS = ['appui', 'trait', 'boucle', 'spirale', 'balayage', 'double-appui'];
const VIEWS = [{ width: 1280, height: 900 }, { width: 375, height: 812 }];

// Recorded set: one fixed draw per gesture and view, kept as data (same seed every run).
{
  const rng = seeded(68);
  for (const view of VIEWS) for (const kind of KINDS) {
    const strokes = draw(kind, rng, { ...view, noise: 0.003 });
    const result = recognise(strokes, Math.min(view.width, view.height));
    assert.equal(result?.ok, true, `${kind} ${view.width} px : ${result?.message}`);
    assert.equal(result.gesture, kind);
    assert.equal(result.spell, GESTURE_SPELL[kind]);
  }
}

// Noisy sets: recognition rate per gesture, noise level and view; never a wrong spell.
const rates = {};
{
  const rng = seeded(2026);
  const N = 60;
  for (const noise of [0, 0.004, 0.008]) for (const view of VIEWS) for (const kind of KINDS) {
    let hit = 0, wrong = 0;
    for (let i = 0; i < N; i += 1) {
      const result = recognise(draw(kind, rng, { ...view, noise }), Math.min(view.width, view.height));
      if (result?.ok && result.gesture === kind) hit += 1;
      else if (result?.ok) wrong += 1;
    }
    const key = `${kind}@${noise}`;
    rates[key] = rates[key] ?? { hit: 0, total: 0, wrong: 0 };
    rates[key].hit += hit; rates[key].total += N; rates[key].wrong += wrong;
    assert.equal(wrong, 0, `${kind} bruit ${noise} ${view.width} px : ${wrong} sorts erronés`);
  }
  for (const [key, { hit, total }] of Object.entries(rates)) {
    const noise = Number(key.split('@')[1]);
    assert.ok(hit / total >= (noise <= 0.004 ? 0.95 : 0.8), `${key} : ${hit}/${total}`);
  }
}

// Ambiguous or unknown traces: refused with a message, never cast.
{
  const unit = 900, at = (x, y, t) => ({ x, y, t });
  const circle = (turns, radius, squash = 1, ratio = 1) => Array.from({ length: 121 }, (_, i) => {
    const u = i / 120, r = radius * (1 + (ratio - 1) * u), a = 2 * Math.PI * turns * u;
    return at(600 + r * Math.cos(a), 450 + r * squash * Math.sin(a), 1000 + 8 * i);
  });
  const line = (length, duration) => Array.from({ length: 31 }, (_, i) => at(400 + length * unit * i / 30, 400, 1000 + duration * i / 30));
  const still = (duration, wobble = 0) => Array.from({ length: 31 }, (_, i) => at(500 + wobble * unit * Math.cos(i), 500 + wobble * unit * Math.sin(i * 1.7), 1000 + duration * i / 30));
  const cases = {
    'boucle répétée (deux tours de même rayon)': [circle(2, 120)],
    'entre boucle et spirale (1,4 tour)': [circle(1.4, 120)],
    'boucle ouverte (0,6 tour)': [circle(0.6, 120)],
    'boucle aplatie': [circle(1, 160, 0.15)],
    'arc en C': [circle(0.45, 150)],
    'trait de longueur intermédiaire': [line(0.22, 300)],
    'trait court et lent': [line(0.12, 900)],
    'trait trop courbé': [Array.from({ length: 41 }, (_, i) => at(300 + 6 * i, 400 + 0.12 * (i - 20) ** 2, 1000 + 15 * i))],
    'zigzag': [Array.from({ length: 41 }, (_, i) => at(300 + 8 * i, 400 + (i % 10 < 5 ? 1 : -1) * 4 * (i % 5) * 6, 1000 + 12 * i))],
    'appui intermédiaire (280 ms)': [still(280)],
    'tremblement sans trait': [still(500, 0.045)],
    'appui simple': [still(120)],
    'double appui trop lent': [still(100), still(100).map((p) => ({ ...p, t: p.t + 700 }))],
    'double appui trop éloigné': [still(100), still(100).map((p) => ({ ...p, x: p.x + 0.2 * unit, t: p.t + 250 }))],
    'point non fini': [[at(1, 2, 3), at(NaN, 2, 4)]],
  };
  for (const [name, strokes] of Object.entries(cases)) {
    const result = recognise(strokes, unit);
    assert.equal(result?.ok, false, `${name} : ${JSON.stringify(result)}`);
    assert.ok(result.message.length > 10, name);
  }
  // A late second tap starts a new wait: the first is refused at once, the second waits.
  const recognizer = createGestureRecognizer();
  assert.equal(recognizer.stroke(still(100), unit), null);
  assert.equal(recognizer.stroke(still(100).map((p) => ({ ...p, t: p.t + 700 })), unit).ok, false);
  assert.equal(recognizer.pending, true);
  assert.equal(recognizer.expire(1000 + 700 + 100 + GESTURE_SETTINGS.doubleGapMs - 5), null, 'still within the delay');
  assert.equal(recognizer.expire(1000 + 700 + 100 + GESTURE_SETTINGS.doubleGapMs + 5).ok, false);
  assert.equal(recognizer.pending, false);
  // A stroke after a tap forgets it.
  assert.equal(recognizer.stroke(still(100), unit), null);
  assert.equal(recognizer.stroke(line(0.4, 300).map((p) => ({ ...p, t: p.t + 150 })), unit).spell, 'mur');
  assert.equal(recognizer.pending, false);
  // Measures: a clean circle sweeps one turn, a clean spiral its turns and radius ratio.
  const m = measureStroke(circle(1, 120), unit);
  assert.ok(Math.abs(m.turns - 1) < 0.05 && m.gap < 0.05 && m.roundness > 0.95, JSON.stringify(m));
  const spiral = measureStroke(circle(2, 30, 1, 5), unit);
  assert.ok(spiral.turns > 1.8 && spiral.radialRatio > 2, JSON.stringify(spiral));
  // Fireball charge: 0 at the shortest hold, 1 at chargeMs.
  assert.equal(classifyStroke(still(GESTURE_SETTINGS.holdMs), unit).charge, 0);
  assert.equal(classifyStroke(still(2000), unit).charge, 1);
  assert.throws(() => measureStroke(still(100), 0), RangeError);
}

// ---------------------------------------------------------------------------
// Keyboard equivalents and aims.
// ---------------------------------------------------------------------------
assert.deepEqual(Object.entries(SPELL_KEYS), SPELLS.map((spell, index) => [String(index + 1), spell.id]), 'keys 1 to 6 in the grimoire order');
assert.deepEqual(Object.keys(GESTURE_SPELL).sort(), Object.keys(GESTURE_LABEL).sort());
assert.deepEqual([...new Set(Object.values(GESTURE_SPELL))].sort(), SPELLS.map((spell) => spell.id).sort(), 'one gesture per spell');
assert.deepEqual(toNdc({ x: 640, y: 450 }, { left: 0, top: 0, width: 1280, height: 900 }), { x: 0, y: 0 });
assert.deepEqual(toNdc({ x: 0, y: 0 }, { left: 0, top: 0, width: 1280, height: 900 }), { x: -1, y: 1 });

const arena = getPreset('arene');
const grid = createGridSpec('M', arena.worldHeight, arena.aspect);
const domain = showDomain(grid.worldSize);
const space = createSpellSpace(domain, arena.solids);
// A view from the arena camera: air points on the plane x-y through the target, floor points from the camera rays.
function arenaView() {
  const origin = arena.camera.position, target = arena.camera.target;
  const forward = new Vector3(...target).sub(new Vector3(...origin)).normalize();
  const right = new Vector3().crossVectors(forward, new Vector3(0, 1, 0)).normalize();
  const up = new Vector3().crossVectors(right, forward);
  const tan = Math.tan((arena.camera.fov * Math.PI) / 360), aspect = 1280 / 900;
  const ray = (ndc) => forward.clone().addScaledVector(right, ndc.x * tan * aspect).addScaledVector(up, ndc.y * tan).normalize();
  return {
    origin,
    air: (ndc) => { const d = ray(ndc); const s = (target[2] - origin[2]) / d.z; return [origin[0] + d.x * s, origin[1] + d.y * s, target[2]]; },
    ground: (ndc) => floorHit(origin, ray(ndc).toArray(), domain.min[1], domain.min, domain.max),
  };
}
{
  const view = arenaView();
  // Same spell and same aim from a gesture and from its key at the same viewport position.
  const ndc = { x: 0.1, y: -0.35 };
  for (const [key, id] of Object.entries(SPELL_KEYS)) {
    const fromKey = spellAim(id, ndc, view);
    const fromGesture = spellAim(GESTURE_SPELL[Object.keys(GESTURE_SPELL).find((g) => GESTURE_SPELL[g] === id)], ndc, view);
    assert.deepEqual(fromGesture, fromKey, `touche ${key}`);
    assert.deepEqual(fromKey.origin, [...arena.camera.position]);
    if (GROUND_SPELLS.has(id)) assert.equal(fromKey.point[1], domain.min[1], `${id} au sol`);
    else assert.equal(fromKey.point[2], arena.camera.target[2], `${id} dans le plan de visée`);
  }
  // Above the horizon the floor misses: ground spells fall back to the air point.
  assert.equal(view.ground({ x: 0, y: 0.9 }), null);
  assert.deepEqual(spellAim('mur', { x: 0, y: 0.9 }, view).point, view.air({ x: 0, y: 0.9 }));
  // The wall follows the stroke; the key's wall lies across the view, like a horizontal stroke.
  const wallDirection = (aim) => {
    const wall = compileSpell('mur', aim, space, DT).voices[0].brushes;
    const a = wall[0].a, b = wall.at(-1).b;
    const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
    return [(b[0] - a[0]) / length, (b[2] - a[2]) / length, length];
  };
  for (const [from, to] of [[{ x: -0.3, y: -0.4 }, { x: 0.3, y: -0.4 }], [{ x: -0.2, y: -0.2 }, { x: 0.25, y: -0.55 }], [{ x: 0, y: -0.15 }, { x: 0.02, y: -0.6 }]]) {
    const g0 = view.ground(from), g1 = view.ground(to);
    const stroke = [g1[0] - g0[0], g1[2] - g0[2]], norm = Math.hypot(...stroke);
    const [ux, uz, length] = wallDirection(spellAim('mur', { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, view, { from, to }));
    assert.ok(Math.abs(Math.abs(ux * stroke[0] + uz * stroke[1]) / norm - 1) < 1e-9, 'wall along the stroke');
    assert.ok(Math.abs(length - 2.5) < 1e-9, `wall of 2.5 m in the arena (${length})`);
  }
  const [kx, kz] = wallDirection(spellAim('mur', { x: 0, y: -0.4 }, view));
  assert.ok(Math.abs(Math.abs(kx) - 1) < 1e-9 && Math.abs(kz) < 1e-9, 'key wall across the view (x)');
  // floorHit: a ray going up or leaving the box misses.
  assert.equal(floorHit([0, 1, 0], [0, 1, 0], 0, [-1, 0, -1], [1, 2, 1]), null);
  assert.equal(floorHit([0, 1, 0], [1, -0.1, 0], 0, [-1, 0, -1], [1, 2, 1]), null);
  assert.deepEqual(floorHit([0, 1, 0], [0.5, -1, 0], 0, [-1, 0, -1], [1, 2, 1]), [0.5, 0, 0]);
}

// ---------------------------------------------------------------------------
// The arena recipe: a place for the spells.
// ---------------------------------------------------------------------------
{
  assert.ok(arena.brushes.length <= 2, 'two permanent brushes at most');
  assert.equal(MAX_BRUSHES - arena.brushes.length, 6, 'six slots for the spells');
  assert.ok(arena.brushes.every((brush) => brush.kind === 'fuel' && brush.fuelRate <= 4), 'weak braziers');
  assert.ok(TSL_ONLY_PRESETS.has('arene'), 'TSL only');
  assert.equal(arena.show, undefined); assert.equal(arena.firstPerson, undefined); assert.equal(arena.solidFuel, undefined);
  assert.ok(arena.solids.every((solid) => !solid.combustible), 'nothing burns');
  assert.equal(arena.solids.filter((solid) => solid.shape === 'box' && solid.b[1] >= 1).length, 4, 'four pillars');
  assert.ok(arena.props.some((prop) => prop.solid.a[1] < 0), 'the slab lies under the floor, a mesh only');
  assert.deepEqual(grid.dims, [96, 64, 96]);
  assert.ok(grid.cellCount <= createGridSpec('M', 2.6, [6, 2.5, 2.5]).cellCount, 'no more cells than the corridor');
  assert.ok(PRESETS.at(-1).id === 'arene');
  const deepLink = await readFile(new URL('../electron/deepLink.mjs', import.meta.url), 'utf8');
  assert.match(deepLink, /'couloir', 'arene'\]/, 'deep-link whitelist');
  // Brushes and solids inside the domain; braziers clear of their stands.
  for (const brush of arena.brushes) for (let axis = 0; axis < 3; axis += 1) {
    assert.ok(brush.a[axis] - brush.radius > domain.min[axis] && brush.a[axis] + brush.radius < domain.max[axis], `${brush.id} dans le domaine`);
  }
  // Each spell at the centre gets its full size, away from pillars and braziers.
  const centre = { origin: arena.camera.position, point: [0, 0.5, 0] };
  const full = { mur: 2.5, cercle: 0.6, tourbillon: 0.35 };
  for (const { id } of SPELLS) {
    const spell = compileSpell(id, id === 'etouffement' ? { ...centre, point: [0, 1, 0] } : centre, space, DT);
    assert.equal(spell.slots, spellInfo(id).slots, id);
    if (id === 'mur') { const w = spell.voices[0].brushes; assert.ok(Math.abs(Math.hypot(w.at(-1).b[0] - w[0].a[0], w.at(-1).b[2] - w[0].a[2]) - full.mur) < 1e-9); }
    if (id === 'cercle') assert.ok(Math.abs(Math.hypot(spell.voices[0].brushes[0].a[0], spell.voices[0].brushes[0].a[2])) < 1e-9);
    if (id === 'tourbillon') {
      const book = createSpellBook(space, DT);
      assert.equal(book.cast(id, centre, 0, MAX_BRUSHES - arena.brushes.length).ok, true);
      const lobes = book.sample(10).filter((brush) => brush.kind === 'force');
      assert.ok(lobes.every((lobe) => Math.abs(Math.hypot(lobe.a[0], lobe.a[2]) - full.tourbillon) < 1e-9), 'whirl at full reach');
      assert.ok(lobes[0].b[1] - lobes[0].a[1] > 1.2, 'whirl lobes 1.3 m tall');
    }
    if (id === 'boule') assert.ok(spell.flight.steps > 10, 'the fireball flies into the arena');
  }
  // Six slots: every spell alone fits; two five-slot spells do not; cercle and étouffement share them.
  for (const { id } of SPELLS) assert.equal(createSpellBook(space, DT).cast(id, centre, 0, 6).ok, true, id);
  const book = createSpellBook(space, DT);
  assert.equal(book.cast('tourbillon', centre, 0, 6).ok, true);
  const refused = book.cast('souffle', centre, 0, 6);
  assert.deepEqual([refused.ok, refused.reason], [false, 'places']);
  const pair = createSpellBook(space, DT);
  assert.equal(pair.cast('cercle', centre, 0, 6).ok, true);
  assert.equal(pair.cast('etouffement', { ...centre, point: [0, 1, 0] }, 0, 6).ok, true);
  assert.equal(pair.sample(5).length, 4);
}

// ---------------------------------------------------------------------------
// The grimoire hook's real effect with CPU doubles (no renderer, no device).
// ---------------------------------------------------------------------------
const source = async (name) => (await transformWithOxc(await readFile(new URL(`../src/app/${name}`, import.meta.url), 'utf8'), name)).code;
const code = await source('useGrimoireInput.ts');
const body = parseAst(code).body;
const constants = body.filter((node) => node.type === 'VariableDeclaration').map((node) => code.slice(node.start, node.end)).join('\n');
const hook = body.map((node) => node.declaration ?? node).find((node) => node.id?.name === 'useGrimoireInput');
const effect = hook.body.body.find((node) => node.expression?.callee?.name === 'useEffect').expression.arguments[0];

function surface() {
  const listeners = new Map();
  return {
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: (name, callback) => { assert.equal(listeners.get(name), callback); listeners.delete(name); },
    emit(name, values = {}) {
      const event = { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, clientX: 640, clientY: 450, timeStamp: 0, code: '', key: '',
        target: null, composedPath: () => [], preventDefault() { this.prevented = true; }, ...values };
      listeners.get(name)?.(event);
      return event;
    },
    listeners,
  };
}
function setup({ active = true, firstPerson = null, castSpell = true, shortcutsEnabled = true } = {}) {
  const casts = [], feedback = [], results = [], captures = new Set(), timers = [];
  const attributes = new Map();
  const element = (name) => ({ setAttribute: (key, value) => attributes.set(`${name}.${key}`, value) });
  const line = element('line'), ring = element('ring');
  const overlay = { dataset: {}, querySelector: (selector) => selector === 'polyline' ? line : ring };
  const indicator = { style: { setProperty() {} } };
  const canvas = Object.assign(surface(), {
    focus() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 900 }),
    setPointerCapture: (id) => captures.add(id), hasPointerCapture: (id) => captures.has(id),
    releasePointerCapture: (id) => captures.delete(id),
    parentElement: { querySelector: (selector) => selector === '.grimoire-trace' ? overlay : indicator },
  });
  const view = arenaView();
  const camera = {
    position: { x: arena.camera.position[0], y: arena.camera.position[1], z: arena.camera.position[2] },
  };
  const core = {
    firstPerson, controls: { enabled: true }, camera, tools: [],
    solverForTools: { bounds: { min: { x: domain.min[0], y: domain.min[1], z: domain.min[2] },
      size: { x: domain.max[0] - domain.min[0], y: domain.max[1] - domain.min[1], z: domain.max[2] - domain.min[2] } } },
    pickWorld: (x, y) => view.air({ x, y }),
    setToolInput: (input) => core.tools.push(input),
    castSpell: castSpell ? (id, aim) => {
      casts.push({ id, aim: structuredClone(aim) });
      return { ok: true, id, step: 0, slots: spellInfo(id).slots, steps: 60 };
    } : undefined,
  };
  // Vector3.unproject needs the camera matrices; this double maps an ndc to the arena view's ray instead.
  class TestVector3 extends Vector3 {
    unproject() {
      const ndc = { x: this.x, y: this.y };
      const target = view.ground(ndc) ?? view.air(ndc);
      return this.set(...target);
    }
  }
  const window = surface(), document = Object.assign(surface(), { hidden: false, querySelector: () => null, activeElement: null });
  const castRef = { current: null };
  const context = {
    canvasRef: { current: canvas }, coreRef: { current: core }, active, ready: true, shortcutsEnabled, castRef,
    Vector3: TestVector3, window, document, Element: class {},
    acceptsStudioShortcut: (event) => runInNewContext(`(${acceptsStudioShortcut.toString()})`, { document, Element: class {} })(event),
    createGestureRecognizer, floorHit, spellAim, toNdc, spellInfo, GESTURE_LABEL, GESTURE_SETTINGS, SPELL_KEYS,
    setTimeout: (callback, delay) => { timers.push({ callback, delay }); return timers.length; }, clearTimeout() {},
    performance: { now: () => context.now }, now: 0,
    onFeedback: (message) => feedback.push(message), onCast: (result) => results.push(result),
  };
  const cleanup = runInNewContext(`${constants}\n(${code.slice(effect.start, effect.end)})`, context)();
  return { canvas, core, window, document, casts, feedback, results, captures, timers, attributes, overlay, castRef, context, cleanup };
}
/** Plays a trace through pointer events (one stroke per press). */
function play(studio, strokes) {
  for (const stroke of strokes) {
    const [first, ...rest] = stroke;
    studio.canvas.emit('pointerdown', { clientX: first.x, clientY: first.y, timeStamp: first.t });
    for (const p of rest.slice(0, -1)) studio.canvas.emit('pointermove', { clientX: p.x, clientY: p.y, timeStamp: p.t });
    const last = rest.at(-1) ?? first;
    studio.canvas.emit('pointerup', { clientX: last.x, clientY: last.y, timeStamp: last.t });
  }
}
{
  // Inactive grimoire, first-person recipe or wasm engine (no castSpell): nothing at all.
  for (const options of [{ active: false }, { firstPerson: { radius: 0.25 } }, { castSpell: false }]) {
    const idle = setup(options);
    assert.equal(idle.cleanup, undefined);
    assert.equal(idle.core.controls.enabled, true);
  }
  const studio = setup();
  assert.equal(studio.core.controls.enabled, false, 'no orbit while drawing');
  assert.deepEqual(studio.core.tools, [null], 'no tool held in the grimoire');
  // Each gesture, drawn with the pointer, casts its spell; the trace is drawn in the DOM overlay.
  const rng = seeded(7);
  for (const kind of KINDS) {
    const before = studio.casts.length;
    const strokes = draw(kind, rng, { width: 1280, height: 900, noise: 0.003 });
    play(studio, strokes);
    if (kind === 'double-appui') assert.equal(studio.timers.length > 0, true);
    assert.equal(studio.casts.length, before + 1, `${kind} : ${studio.feedback.at(-1)}`);
    assert.equal(studio.casts.at(-1).id, GESTURE_SPELL[kind]);
    assert.equal(studio.feedback.at(-1), `Sort lancé par ${GESTURE_LABEL[kind]} : ${spellInfo(GESTURE_SPELL[kind]).label} (${spellInfo(GESTURE_SPELL[kind]).slots} ${spellInfo(GESTURE_SPELL[kind]).slots > 1 ? 'places' : 'place'}).`);
    assert.equal(studio.overlay.dataset.state, 'ok');
    assert.ok(studio.attributes.get('line.points').split(' ').length >= 1);
  }
  assert.equal(studio.results.length, KINDS.length, 'the panel hears every cast');
  // The drawn wall lies along the stroke (core aim checked above), a refused trace casts nothing.
  const count = studio.casts.length;
  play(studio, [Array.from({ length: 121 }, (_, i) => ({ x: 640 + 120 * Math.cos(4 * Math.PI * i / 120), y: 450 + 120 * Math.sin(4 * Math.PI * i / 120), t: 5000 + 8 * i }))]);
  assert.equal(studio.casts.length, count);
  assert.equal(studio.overlay.dataset.state, 'refused');
  assert.match(studio.feedback.at(-1), /ambigu/);
  // A lone tap waits, then is refused when the timer expires.
  play(studio, [[{ x: 600, y: 400, t: 9000 }, { x: 600, y: 400, t: 9080 }]]);
  assert.equal(studio.casts.length, count);
  studio.context.now = 9080 + GESTURE_SETTINGS.doubleGapMs + 30;
  studio.timers.at(-1).callback();
  assert.equal(studio.casts.length, count);
  assert.match(studio.feedback.at(-1), /Appui simple/);
  // The trace lingers, then the overlay is cleared.
  const linger = studio.timers.filter((timer) => timer.delay === 700).at(-1);
  linger.callback();
  assert.equal(studio.overlay.dataset.state, 'idle');
  // Keys 1 to 6: the same spells at the keyboard aim; arrows move it from the last aim; 7 and Shift do nothing.
  studio.canvas.emit('pointermove', { pointerId: 2, clientX: 640, clientY: 450 });
  studio.canvas.emit('keydown', { key: 'ArrowDown' });
  studio.canvas.emit('keydown', { key: 'ArrowDown' });
  assert.match(studio.feedback.at(-1), /Visée : 50 % depuis la gauche, 55 % depuis le haut/);
  for (const [key, id] of Object.entries(SPELL_KEYS)) {
    const event = studio.window.emit('keydown', { key, target: studio.canvas });
    assert.equal(event.prevented, true);
    assert.equal(studio.casts.at(-1).id, id);
    assert.deepEqual(studio.casts.at(-1).aim, spellAim(id, { x: 0, y: -0.1 }, arenaView()), `touche ${key} à la visée clavier`);
    assert.match(studio.feedback.at(-1), new RegExp(`à la touche ${key}`));
  }
  const keyed = studio.casts.length;
  studio.window.emit('keydown', { key: '7' });
  studio.window.emit('keydown', { key: '1', shiftKey: true });
  studio.window.emit('keydown', { key: '1', repeat: true });
  assert.equal(studio.casts.length, keyed);
  // The panel's buttons cast at the same aim.
  studio.castRef.current('cercle');
  assert.equal(studio.casts.at(-1).id, 'cercle');
  assert.match(studio.feedback.at(-1), /au bouton/);
  // Hover aims the keys at the pointer.
  studio.canvas.emit('pointermove', { pointerId: 2, clientX: 320, clientY: 675 });
  studio.window.emit('keydown', { key: '3' });
  assert.deepEqual(studio.casts.at(-1).aim, spellAim('cercle', { x: -0.5, y: -0.5 }, arenaView()));
  // A refusal from the core is said, and nothing else happens.
  studio.core.castSpell = (id) => ({ ok: false, id, step: 0, reason: 'recharge', message: 'Cercle de feu se recharge encore 4,9 s.' });
  studio.window.emit('keydown', { key: '3' });
  assert.equal(studio.feedback.at(-1), 'Cercle de feu se recharge encore 4,9 s.');
  // Cleanup removes every listener and the cast ref, and gives the orbit back.
  studio.cleanup();
  assert.equal(studio.canvas.listeners.size, 0);
  assert.equal(studio.window.listeners.size, 0);
  assert.equal(studio.document.listeners.size, 0);
  assert.equal(studio.castRef.current, null);
  assert.equal(studio.core.controls.enabled, true);
  // One-key shortcuts off: the keys still work in the focused scene only.
  const quiet = setup({ shortcutsEnabled: false });
  quiet.window.emit('keydown', { key: '1', target: {} });
  assert.equal(quiet.casts.length, 0);
  quiet.window.emit('keydown', { key: '1', target: quiet.canvas });
  assert.equal(quiet.casts.length, 1);
  quiet.cleanup();
}

// ---------------------------------------------------------------------------
// The studio wiring (sources): dock entry, keys, panel and overlay.
// ---------------------------------------------------------------------------
{
  const [dock, shell, studio, help, tools, bar] = await Promise.all(['ToolDock.tsx', 'AppShell.tsx', 'useFlameStudio.ts', 'KeyboardHelp.tsx', 'useToolInput.ts', 'PresetBar.tsx'].map((file) => readFile(new URL(`../src/app/${file}`, import.meta.url), 'utf8')));
  assert.match(dock, /Grimoire/);
  assert.match(dock, /aria-keyshortcuts="G"/);
  assert.match(shell, /<GrimoirePanel/);
  assert.match(shell, /className="grimoire-trace"/);
  assert.match(studio, /useGrimoireInput\(/);
  assert.match(help, /Grimoire/);
  assert.match(tools, /enabled === false/);
  // Ten recipes: the index reads 10, not 010.
  assert.match(bar, /String\(index \+ 1\)\.padStart\(2, '0'\)/);
}

const report = Object.entries(rates).map(([key, { hit, total }]) => `${key} ${hit}/${total}`).join(', ');
console.log(`[app:gestures] PASS · six gestes, tracés de référence et bruités (${report}), tracés ambigus refusés, touches 1 à 6, crochet du grimoire, recette arène.`);
