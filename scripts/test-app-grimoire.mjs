// C73: the spells as plain buttons — keys and aim, the arena recipe, the spells
// hook with CPU doubles (buttons, keys, target moved by a click, orbit kept), and
// the studio wiring. CPU only: no renderer, no device. All effects are visual.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { transformWithOxc } from 'vite';
import { parseAst } from 'rolldown/parseAst';
import { Vector3 } from 'three';
import { GROUND_SPELLS, SPELL_KEYS, castWhereItFits, floorHit, spellAim, toNdc } from '../src/app/spellAim.ts';
import { SPELLS, compileSpell, createSpellSpace, spellInfo } from '../src/core/spells/grimoire.ts';
import { createSpellBook } from '../src/core/spells/book.ts';
import { showDomain } from '../src/core/show/score.ts';
import { getPreset, PRESETS } from '../src/core/presets.ts';
import { createGridSpec } from '../src/core/sim/gridSpec.ts';
import { MAX_BRUSHES } from '../src/core/sim/emitters.ts';
import { TSL_ONLY_PRESETS } from '../src/core/engine/select.ts';
import { acceptsStudioShortcut } from '../src/app/keyboardShortcuts.ts';

const DT = 1 / 60;
assert.deepEqual(Object.entries(SPELL_KEYS), SPELLS.map((spell, index) => [String(index + 1), spell.id]), 'keys 1 to 6 in the grimoire order');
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
  const ndc = { x: 0.1, y: -0.35 };
  for (const [key, id] of Object.entries(SPELL_KEYS)) {
    const aim = spellAim(id, ndc, view);
    assert.deepEqual(aim.origin, [...arena.camera.position], `touche ${key}`);
    if (GROUND_SPELLS.has(id)) assert.equal(aim.point[1], domain.min[1], `${id} au sol`);
    else assert.equal(aim.point[2], arena.camera.target[2], `${id} dans le plan de visée`);
  }
  // The default target (centre of the view) aims every spell in the arena.
  for (const { id } of SPELLS) assert.ok(spellAim(id, { x: 0, y: 0 }, view), id);
  // Above the horizon the floor misses: ground spells fall back to the air point.
  assert.equal(view.ground({ x: 0, y: 0.9 }), null);
  assert.deepEqual(spellAim('mur', { x: 0, y: 0.9 }, view).point, view.air({ x: 0, y: 0.9 }));
  // The wall lies across the view.
  const wall = compileSpell('mur', spellAim('mur', { x: 0, y: -0.4 }, view), space, DT).voices[0].brushes;
  const a = wall[0].a, b = wall.at(-1).b, length = Math.hypot(b[0] - a[0], b[2] - a[2]);
  assert.ok(Math.abs(Math.abs(b[0] - a[0]) / length - 1) < 1e-9 && Math.abs(length - 2.5) < 1e-9, 'wall of 2.5 m across the view');
  // C214: against a wall or a pillar a ground spell slides towards the middle until it fits; elsewhere one cast is enough.
  const middle = [0, domain.min[1], 0], tried = [];
  const attempt = (id) => (aim) => { tried.push(aim.point); try { compileSpell(id, aim, space, DT); return { ok: true }; } catch { return { ok: false, reason: 'visee' }; } };
  for (const id of GROUND_SPELLS) for (const corner of [[domain.max[0], domain.min[1], 0], [0, domain.min[1], domain.min[2]], [domain.min[0], domain.min[1], domain.max[2]]]) {
    assert.equal(castWhereItFits(id, { origin: arena.camera.position, point: corner }, middle, attempt(id)).ok, true, `${id} contre un bord : ${corner}`);
  }
  assert.equal(castWhereItFits('cercle', { origin: arena.camera.position, point: [domain.max[0], domain.min[1], 0] }, middle, attempt('cercle')).ok, true);
  assert.ok(tried.at(-1)[0] < domain.max[0] && tried.at(-1)[0] > 0.2, `au plus près de la cible : ${tried.at(-1)}`);
  tried.length = 0; castWhereItFits('cercle', { origin: arena.camera.position, point: middle }, middle, attempt('cercle')); assert.equal(tried.length, 1);
  let calls = 0; assert.equal(castWhereItFits('cercle', { origin: middle, point: middle }, middle, () => { calls++; return { ok: false, reason: 'recharge' }; }).ok, false); assert.equal(calls, 1, 'un sort qui recharge n’est pas retenté');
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
  assert.ok(PRESETS.some(({ id }) => id === 'arene'));
  const deepLink = await readFile(new URL('../electron/deepLink.mjs', import.meta.url), 'utf8');
  assert.match(deepLink, /'couloir', 'arene', 'tornade', 'chalumeau', 'explosion', 'jet'\]/, 'deep-link whitelist');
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
  // Six slots: every spell alone fits. C73: a second five-slot spell replaces the first, never a refusal.
  for (const { id } of SPELLS) assert.equal(createSpellBook(space, DT).cast(id, centre, 0, 6).ok, true, id);
  const book = createSpellBook(space, DT);
  assert.equal(book.cast('tourbillon', centre, 0, 6).ok, true);
  const second = book.cast('souffle', centre, 0, 6);
  assert.deepEqual([second.ok, second.replaced], [true, 1]);
  // Any order of the six buttons in the arena: never refused for room.
  const chain = createSpellBook(space, DT);
  let step = 0;
  for (const { id } of [...SPELLS, ...[...SPELLS].reverse()]) {
    step += 600; // past every cooldown
    const result = chain.cast(id, id === 'etouffement' ? { ...centre, point: [0, 1, 0] } : centre, step, 6);
    assert.equal(result.ok, true, id);
    assert.ok(chain.sample(step).length <= 6);
  }
  const pair = createSpellBook(space, DT);
  assert.equal(pair.cast('cercle', centre, 0, 6).ok, true);
  assert.equal(pair.cast('etouffement', { ...centre, point: [0, 1, 0] }, 0, 6).ok, true);
  assert.equal(pair.sample(5).length, 4);
}
// ---------------------------------------------------------------------------
// The spells hook's real effect with CPU doubles (no renderer, no device).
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
function setup({ active = true, firstPerson = null, castSpell = true, shortcutsEnabled = true, refuse = null } = {}) {
  const casts = [], feedback = [], results = [];
  const style = new Map(), attributes = new Set();
  const marker = { style: { setProperty: (key, value) => style.set(key, value) },
    setAttribute: (key) => attributes.add(key), removeAttribute: (key) => attributes.delete(key) };
  const canvas = Object.assign(surface(), {
    focus() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 900 }),
    parentElement: { querySelector: (selector) => selector === '.spell-target' ? marker : null },
  });
  const view = arenaView();
  const camera = { position: { x: arena.camera.position[0], y: arena.camera.position[1], z: arena.camera.position[2] } };
  const core = {
    firstPerson, controls: { enabled: true }, camera, tools: [],
    solverForTools: { bounds: { min: { x: domain.min[0], y: domain.min[1], z: domain.min[2] },
      size: { x: domain.max[0] - domain.min[0], y: domain.max[1] - domain.min[1], z: domain.max[2] - domain.min[2] } } },
    pickWorld: (x, y) => view.air({ x, y }),
    setToolInput: (input) => core.tools.push(input),
    castSpell: castSpell ? (id, aim) => {
      casts.push({ id, aim: structuredClone(aim) });
      return refuse ? { ok: false, id, step: 0, reason: 'recharge', message: refuse } : { ok: true, id, step: 0, slots: spellInfo(id).slots, steps: 60, replaced: 0 };
    } : undefined,
  };
  // Vector3.unproject needs the camera matrices; this double maps an ndc to the arena view's ray instead.
  class TestVector3 extends Vector3 {
    unproject() {
      const ndc = { x: this.x, y: this.y };
      return this.set(...(view.ground(ndc) ?? view.air(ndc)));
    }
  }
  const window = surface(), document = Object.assign(surface(), { hidden: false, querySelector: () => null, activeElement: null });
  const castRef = { current: null };
  const context = {
    canvasRef: { current: canvas }, coreRef: { current: core }, active, ready: true, shortcutsEnabled, castRef,
    Vector3: TestVector3, window, document, Element: class {},
    acceptsStudioShortcut: (event) => runInNewContext(`(${acceptsStudioShortcut.toString()})`, { document, Element: class {} })(event),
    castWhereItFits, floorHit, spellAim, toNdc, spellInfo, SPELL_KEYS,
    onFeedback: (message, refused) => feedback.push([message, refused]), onCast: (result) => results.push(result),
  };
  const cleanup = runInNewContext(`${constants}\n(${code.slice(effect.start, effect.end)})`, context)();
  return { canvas, core, window, document, casts, feedback, results, style, attributes, castRef, cleanup };
}
{
  // Inactive, first person or no castSpell: nothing attached.
  for (const options of [{ active: false }, { firstPerson: {} }, { castSpell: false }]) {
    const off = setup(options);
    assert.equal(off.cleanup, undefined);
    assert.equal(off.canvas.listeners.size, 0);
  }
  const studio = setup();
  const view = arenaView();
  // Orbit stays with the camera controls; the target shows at the centre.
  assert.equal(studio.core.controls.enabled, true, 'dragging still orbits');
  assert.deepEqual(studio.core.tools, [null]);
  assert.ok(studio.attributes.has('data-on'));
  assert.deepEqual([studio.style.get('left'), studio.style.get('top')], ['50%', '50%']);
  // Every button casts its spell at the target.
  for (const { id } of SPELLS) {
    studio.castRef.current(id);
    assert.deepEqual(studio.casts.at(-1), { id, aim: structuredClone(spellAim(id, { x: 0, y: 0 }, view)) }, id);
    assert.deepEqual(studio.feedback.at(-1), [`${spellInfo(id).label} lancé.`, false]);
  }
  assert.equal(studio.results.length, 6);
  // A click moves the target; a drag (orbit) or a long press does not.
  studio.canvas.emit('pointerdown', { clientX: 960, clientY: 675, timeStamp: 0 });
  studio.canvas.emit('pointerup', { clientX: 962, clientY: 676, timeStamp: 120 });
  assert.deepEqual([studio.style.get('left'), studio.style.get('top')].map((value) => Math.round(parseFloat(value))), [75, 75]);
  const moved = toNdc({ x: 962, y: 676 }, { left: 0, top: 0, width: 1280, height: 900 });
  studio.castRef.current('cercle');
  assert.deepEqual(studio.casts.at(-1).aim, structuredClone(spellAim('cercle', moved, view)));
  const before = studio.style.get('left');
  studio.canvas.emit('pointerdown', { clientX: 200, clientY: 200, timeStamp: 1000 });
  studio.canvas.emit('pointerup', { clientX: 400, clientY: 260, timeStamp: 1200 });
  studio.canvas.emit('pointerdown', { clientX: 200, clientY: 200, timeStamp: 2000 });
  studio.canvas.emit('pointerup', { clientX: 200, clientY: 200, timeStamp: 2900 });
  studio.canvas.emit('pointerdown', { clientX: 300, clientY: 300, timeStamp: 3000 });
  studio.canvas.emit('pointercancel');
  studio.canvas.emit('pointerup', { clientX: 300, clientY: 300, timeStamp: 3050 });
  assert.equal(studio.style.get('left'), before, 'drag, long press and cancelled press leave the target');
  // Keys 1 to 6 cast the same spells; the arrows move the target.
  const count = studio.casts.length;
  for (const [key, id] of Object.entries(SPELL_KEYS)) {
    assert.equal(studio.window.emit('keydown', { key, target: studio.canvas }).prevented, true);
    assert.equal(studio.casts.at(-1).id, id);
  }
  assert.equal(studio.casts.length, count + 6);
  assert.equal(studio.window.emit('keydown', { key: '7', target: studio.canvas }).prevented, undefined);
  assert.equal(studio.window.emit('keydown', { key: '1', shiftKey: true, target: studio.canvas }).prevented, undefined);
  assert.equal(studio.canvas.emit('keydown', { key: 'ArrowLeft' }).prevented, true);
  assert.match(studio.feedback.at(-1)[0], /^Cible : /);
  // Cleanup: every listener gone, target hidden, buttons inert.
  studio.cleanup();
  assert.equal(studio.canvas.listeners.size + studio.window.listeners.size, 0);
  assert.equal(studio.attributes.has('data-on'), false);
  assert.equal(studio.castRef.current, null);
  // A refusal (cooldown) is reported as such; shortcuts off: keys only from the scene.
  const refused = setup({ refuse: 'Tourbillon se recharge encore 4,0 s.' });
  refused.castRef.current('tourbillon');
  assert.deepEqual(refused.feedback.at(-1), ['Tourbillon se recharge encore 4,0 s.', true]);
  const quiet = setup({ shortcutsEnabled: false });
  quiet.window.emit('keydown', { key: '1', target: {} });
  assert.equal(quiet.casts.length, 0);
  quiet.window.emit('keydown', { key: '1', target: quiet.canvas });
  assert.equal(quiet.casts.length, 1);
}

// ---------------------------------------------------------------------------
// The studio wiring (sources): dock entry, six buttons, target, compact recipes.
// ---------------------------------------------------------------------------
{
  const [dock, shell, studio, help, tools, bar, panel, input] = await Promise.all(['ToolDock.tsx', 'AppShell.tsx', 'useFlameStudio.ts', 'KeyboardHelp.tsx', 'useToolInput.ts', 'PresetBar.tsx', 'GrimoirePanel.tsx', 'useGrimoireInput.ts']
    .map((file) => readFile(new URL(`../src/app/${file}`, import.meta.url), 'utf8')));
  assert.match(dock, /<span>Sorts<\/span>/);
  assert.match(dock, /aria-keyshortcuts="G"/);
  assert.match(shell, /<GrimoirePanel/);
  assert.match(shell, /className="spell-target"/);
  assert.doesNotMatch(shell, /grimoire-trace/);
  assert.match(studio, /useGrimoireInput\(/);
  assert.match(help, /Sorts/);
  assert.match(tools, /enabled === false/);
  // Buttons only: no gesture, no slot count shown.
  for (const text of [panel, input]) assert.doesNotMatch(text, /Places libres|tracez|createGestureRecognizer|places?\b.*sur/i);
  assert.doesNotMatch(shell + help, /tracez|boucle|spirale|double appui/i);
  assert.match(panel, /SPELLS\.map/);
  // Recipes and scenes behind one button.
  assert.match(bar, /className="recipes-trigger surface"/);
  assert.match(bar, /hidden=\{!open\}/);
  assert.match(bar, /aria-expanded=\{open\}/);
}

console.log('[app:grimoire] PASS · six boutons de sorts, touches 1 à 6, cible déplacée d’un clic, orbite conservée, remplacement sans refus de place, recette arène, sélecteur de recettes réduit.');
