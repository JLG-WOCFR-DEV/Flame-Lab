import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { transformWithOxc } from 'vite';
import { parseAst } from 'rolldown/parseAst';
import { Vector3 } from 'three';

// Execute the actual hook's effect with CPU doubles, no renderer/device.
const { code } = await transformWithOxc(await readFile(new URL('../src/app/useToolInput.ts', import.meta.url), 'utf8'), 'useToolInput.ts');
const hook = parseAst(code).body.map((node) => node.declaration ?? node).find((node) => node.id?.name === 'useToolInput');
const effect = hook.body.body.find((node) => node.expression?.callee?.name === 'useEffect').expression.arguments[0];
function surface() {
  const listeners = new Map();
  return {
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: (name, callback) => { assert.equal(listeners.get(name), callback); listeners.delete(name); },
    emit(name, values = {}) {
      const event = { pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, clientX: 195, clientY: 400,
        stopImmediatePropagation() {}, preventDefault() { this.prevented = true; }, ...values };
      listeners.get(name)?.(event);
      return event;
    },
    listeners,
  };
}
function setup(tool, enabled = true) {
  const inputs = [], metrics = new Set(), captures = new Set();
  const canvas = Object.assign(surface(), {
    focus() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 844 }),
    setPointerCapture: (id) => captures.add(id), hasPointerCapture: (id) => captures.has(id),
    releasePointerCapture: (id) => captures.delete(id),
  });
  const core = {
    controls: { enabled: true, listenToKeyEvents() {}, stopListenToKeyEvents() {} },
    camera: { getWorldDirection: (v) => v.set(0, 0, -1) },
    pickWorld: (x, y) => [x, y, 0],
    setToolInput: (input) => inputs.push(input),
    onMetrics: (callback) => { metrics.add(callback); return () => metrics.delete(callback); },
    isPaused: false,
  };
  const window = surface(), document = surface();
  const cleanup = runInNewContext(`(${code.slice(effect.start, effect.end)})`, {
    canvasRef: { current: canvas }, coreRef: { current: core }, tool, ready: true, enabled, Vector3, window, document,
    URLSearchParams, location: { search: "" },
  })();
  const step = (substeps) => { for (const callback of metrics) callback({ substeps }); };
  return { canvas, core, window, document, inputs, captures, metrics, cleanup, step };
}

// C68: while the grimoire owns the pointer, the tool hook attaches nothing.
{
  const off = setup('eau', false);
  assert.equal(off.cleanup, undefined);
  assert.equal(off.canvas.listeners.size, 0);
  assert.deepEqual(off.inputs, []);
}

const held = setup('eau');
assert.equal(held.core.controls.enabled, true);
assert.equal(held.canvas.emit('pointerdown').prevented, true);
assert.equal(held.inputs.at(-1).active, true);
assert.equal(held.captures.size, 1);
const start = held.inputs.at(-1).point;
held.canvas.emit('pointermove', { clientX: 240 });
assert.notDeepEqual(held.inputs.at(-1).point, start);
const count = held.inputs.length;
held.canvas.emit('pointerdown', { pointerId: 2, isPrimary: false });
held.canvas.emit('pointerup', { pointerId: 2 });
assert.equal(held.inputs.length, count, 'a second finger cannot steal/release the held tool');
held.canvas.emit('pointerup');
assert.equal(held.inputs.at(-1).active, false);
assert.equal(held.captures.size, 0);
held.canvas.emit('pointerdown'); held.window.emit('blur');
assert.equal(held.inputs.at(-1).active, false);
held.cleanup();
assert.equal(held.canvas.listeners.size, 0);

for (const tool of ['explosion', 'etincelle']) {
  const tap = setup(tool);
  tap.canvas.emit('pointerdown'); tap.canvas.emit('pointerup');
  assert.equal(tap.inputs.at(-1).active, true, 'short tap survives until a simulated step');
  tap.step(0); assert.equal(tap.inputs.at(-1).active, true);
  tap.step(1); assert.equal(tap.inputs.at(-1).active, false);
  assert.equal(tap.metrics.size, 0, 'one-shot metrics subscription is released');
  for (const event of ['pointercancel', 'lostpointercapture']) {
    tap.canvas.emit('pointerdown'); tap.canvas.emit(event);
    assert.equal(tap.inputs.at(-1).active, false);
    assert.equal(tap.metrics.size, 0);
  }
  tap.canvas.emit('pointerdown'); tap.document.hidden = true; tap.document.emit('visibilitychange');
  assert.equal(tap.inputs.at(-1).active, false);
  assert.equal(tap.metrics.size, 0);
  tap.canvas.emit('pointerdown'); tap.cleanup();
  assert.equal(tap.inputs.at(-1), null);
  assert.equal(tap.metrics.size, 0);
}
const orbit = setup('none');
assert.equal(orbit.core.controls.enabled, true);
orbit.canvas.emit('pointerdown'); orbit.canvas.emit('pointermove'); orbit.canvas.emit('pointerup');
assert.deepEqual(orbit.inputs, [null], 'OrbitControls owns one/two-finger camera gestures');
orbit.cleanup();
console.log('[app:touch] PASS · held finger/move/up, primary ownership, short shots, cancellation, blur, visibility and teardown (CPU doubles).');
