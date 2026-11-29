// C66: the first-person hook's real effect with CPU doubles (no renderer, no device).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { transformWithOxc } from 'vite';
import { parseAst } from 'rolldown/parseAst';
import { Vector3 } from 'three';

const source = async (name) => (await transformWithOxc(await readFile(new URL(`../src/app/${name}`, import.meta.url), 'utf8'), name)).code;
const code = await source('useFirstPersonInput.ts');
const body = parseAst(code).body;
const constants = body.filter((node) => node.type === 'VariableDeclaration').map((node) => code.slice(node.start, node.end)).join('\n');
const hook = body.map((node) => node.declaration ?? node).find((node) => node.id?.name === 'useFirstPersonInput');
const effect = hook.body.body.find((node) => node.expression?.callee?.name === 'useEffect').expression.arguments[0];

function surface() {
  const listeners = new Map();
  return {
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: (name, callback) => { assert.equal(listeners.get(name), callback); listeners.delete(name); },
    emit(name, values = {}) {
      const event = { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, clientX: 400, clientY: 300, code: '', key: '',
        preventDefault() { this.prevented = true; }, ...values };
      listeners.get(name)?.(event);
      return event;
    },
    listeners,
  };
}
const PARAMS = { radius: 0.25, walkSpeed: 1.6, turnRate: 1.6, lookYaw: 1.2, lookPitch: 0.7 };
function setup(tool, firstPerson = PARAMS) {
  const views = [], tools = [], pilots = [], feedback = [], captures = new Set();
  const canvas = Object.assign(surface(), {
    focus() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    setPointerCapture: (id) => captures.add(id), hasPointerCapture: (id) => captures.has(id),
    releasePointerCapture: (id) => captures.delete(id),
  });
  const core = {
    firstPerson, carriedPilot: true,
    controls: { enabled: true },
    camera: { position: { x: 0, y: 1.5, z: 0 }, getWorldDirection: (v) => v.set(1, 0, 0) },
    pickWorld: (x, y) => [1, 1.5 + y, x],
    setToolInput: (input) => tools.push(input && { ...input }),
    setFirstPersonInput: (input) => views.push(input && { ...input }),
    setCarriedPilot(lit) { core.carriedPilot = lit; pilots.push(lit); },
  };
  const window = surface(), document = Object.assign(surface(), { hidden: false });
  const cleanup = runInNewContext(`${constants}\n(${code.slice(effect.start, effect.end)})`, {
    canvasRef: { current: canvas }, coreRef: { current: core }, tool, ready: true, Vector3, window, document,
    onPilotEdit: undefined, onFeedback: (message) => feedback.push(message),
  })();
  return { canvas, core, window, document, views, tools, pilots, feedback, captures, cleanup };
}

{
  // Orbit recipes: the hook does nothing at all.
  const orbit = setup('porte', null);
  assert.equal(orbit.cleanup, undefined);
  assert.equal(orbit.views.length + orbit.tools.length, 0);
  assert.equal(orbit.core.controls.enabled, true);
}
{
  const carried = setup('porte');
  assert.equal(carried.core.controls.enabled, false, 'no orbit in the first-person view');
  assert.equal(carried.tools.at(-1).tool, 'porte');
  assert.equal(carried.tools.at(-1).active, false, 'the carried tool is held, trigger released');
  // Pointer to the right and up: look right and up, proportionally to the offset.
  carried.canvas.emit('pointermove', { clientX: 600, clientY: 150 });
  assert.ok(Math.abs(carried.views.at(-1).yaw - 0.5 * PARAMS.lookYaw) < 1e-12, 'yaw offset');
  assert.ok(Math.abs(carried.views.at(-1).pitch - 0.5 * PARAMS.lookPitch) < 1e-12, 'pitch offset');
  // Keys: forward (ZQSD/WASD codes and arrows), turn and tilt; release stops them.
  carried.canvas.emit('keydown', { code: 'KeyW' });
  assert.equal(carried.views.at(-1).move, 1);
  carried.canvas.emit('keydown', { code: 'ArrowLeft' });
  assert.equal(carried.views.at(-1).turn, -1);
  carried.canvas.emit('keydown', { code: 'ArrowDown' });
  assert.equal(carried.views.at(-1).move, 0, 'forward and back cancel');
  carried.canvas.emit('keyup', { code: 'KeyW' });
  assert.equal(carried.views.at(-1).move, -1);
  carried.canvas.emit('keydown', { code: 'PageUp' });
  assert.equal(carried.views.at(-1).tilt, 1);
  // Space holds the trigger, aimed at the centre of the view.
  assert.equal(carried.canvas.emit('keydown', { code: 'Space' }).prevented, true);
  assert.equal(JSON.stringify(carried.tools.at(-1)), JSON.stringify({ tool: 'porte', active: true, point: [1, 1.5, 0], cameraForward: [1, 0, 0] }));
  carried.canvas.emit('keyup', { code: 'Space' });
  assert.equal(carried.tools.at(-1).active, false);
  // Primary button holds it too, with capture; a second pointer cannot release it.
  carried.canvas.emit('pointerdown');
  assert.equal(carried.tools.at(-1).active, true);
  assert.equal(carried.captures.size, 1);
  const count = carried.tools.length;
  carried.canvas.emit('pointerup', { pointerId: 2 });
  assert.equal(carried.tools.length, count);
  carried.canvas.emit('pointerup');
  assert.equal(carried.tools.at(-1).active, false);
  assert.equal(carried.captures.size, 0);
  // V puts the pilot out and lights it again.
  carried.canvas.emit('keydown', { code: 'KeyV' });
  carried.canvas.emit('keydown', { code: 'KeyV' });
  assert.deepEqual(carried.pilots, [false, true]);
  assert.match(carried.feedback.join(' '), /Veilleuse éteinte.*Veilleuse allumée/);
  // Losing focus stops walking, turning and the trigger.
  carried.canvas.emit('keydown', { code: 'KeyW' });
  carried.canvas.emit('keydown', { code: 'Space' });
  carried.canvas.listeners.get('blur')();
  assert.deepEqual([carried.views.at(-1).move, carried.views.at(-1).turn, carried.views.at(-1).tilt], [0, 0, 0]);
  assert.equal(carried.tools.at(-1).active, false);
  carried.cleanup();
  assert.equal(carried.views.at(-1), null, 'teardown stops the view input');
  assert.equal(carried.tools.at(-1), null, 'teardown puts the tool away');
  assert.equal(carried.canvas.listeners.size + carried.window.listeners.size + carried.document.listeners.size, 0);
}
{
  // Look-only tool: the pointer orients, nothing fires; V is ignored.
  const look = setup('none');
  assert.equal(look.tools.at(-1), null);
  look.canvas.emit('pointerdown', { clientX: 200 });
  assert.ok(look.views.at(-1).yaw < 0, 'look left');
  assert.equal(look.captures.size, 0);
  look.canvas.emit('keydown', { code: 'Space' });
  look.canvas.emit('keydown', { code: 'KeyV' });
  assert.ok(look.tools.every((input) => input === null));
  assert.deepEqual(look.pilots, []);
  look.cleanup();
}
{
  // The orbit hook stands aside in first-person recipes.
  const orbitCode = await source('useToolInput.ts');
  const orbitHook = parseAst(orbitCode).body.map((node) => node.declaration ?? node).find((node) => node.id?.name === 'useToolInput');
  const orbitEffect = orbitHook.body.body.find((node) => node.expression?.callee?.name === 'useEffect').expression.arguments[0];
  const calls = [];
  const core = { firstPerson: PARAMS, controls: { enabled: false }, setToolInput: () => calls.push('tool') };
  const result = runInNewContext(`(${orbitCode.slice(orbitEffect.start, orbitEffect.end)})`, {
    canvasRef: { current: surface() }, coreRef: { current: core }, tool: 'lance', ready: true, Vector3, window: surface(), document: surface(),
  })();
  assert.equal(result, undefined);
  assert.deepEqual(calls, []);
  assert.equal(core.controls.enabled, false);
}
console.log('[app:carried] PASS · first-person look offsets, walk/turn/tilt keys, trigger by Space and pointer, pilot toggle, blur, teardown, orbit hook aside (CPU doubles).');
