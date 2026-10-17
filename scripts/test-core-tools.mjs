// CPU-only tool geometry, envelopes and slot budgets; no GPU/look claim.
import assert from 'node:assert/strict';
import test from 'node:test';
import { TOOLS, TOOL_SESSION_TIMING, createToolBrushes, createToolSession } from '../src/core/tools.ts';
import { MAX_BRUSHES, brushWeight, packBrushes } from '../src/core/sim/emitters.ts';
import { DEFAULT_COMBUSTION, reactCell } from '../src/core/sim/combustion.ts';
import { PRESETS } from '../src/core/presets.ts';

const dt = 1 / 60;
const aim = { point: [0, 0.5, 0], cameraForward: [0, 0, -1], domainHeight: 1.8 };
const input = (tool, patch = {}) => ({ ...aim, tool, active: true, room: MAX_BRUSHES, ...patch });
const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message}: ${actual} vs ${expected}`);
function finite(brushes) {
  assert.ok(brushes.length <= MAX_BRUSHES);
  assert.equal(new Set(brushes.map((brush) => brush.id)).size, brushes.length, 'unique brush ids');
  for (const brush of brushes) {
    for (const value of Object.values(brush)) {
      if (typeof value === 'number') assert.ok(Number.isFinite(value) && value >= 0);
      if (Array.isArray(value)) assert.ok(value.every(Number.isFinite));
    }
  }
  assert.ok(packBrushes(brushes, dt).every(Number.isFinite), 'packed uniforms finite');
}

test('catalogue preserves the five ids/order and the stateless single-slot API', () => {
  assert.deepEqual(TOOLS.slice(0, 5).map(({ id }) => id), ['none', 'lance', 'souffle', 'eau', 'etincelle']);
  assert.deepEqual(TOOLS.slice(5).map(({ id }) => id), ['explosion', 'gaz']);
  assert.equal(new Set(TOOLS.map(({ id }) => id)).size, TOOLS.length);
  for (const { id } of TOOLS) {
    const brushes = createToolBrushes(id, aim);
    assert.equal(brushes.length, id === 'none' ? 0 : 1);
    finite(brushes);
  }
  assert.equal(createToolBrushes('lance', aim)[0].fuelRate, 60);
  assert.equal(createToolBrushes('etincelle', aim)[0].heat, 1.2);
  assert.deepEqual(createToolSession().update(dt, input('none')), []);
});

test('all tools produce finite brushes for different domains and camera directions', () => {
  for (const domainHeight of [1e-4, 0.32, 1.8, 100]) {
    for (const cameraForward of [[0, 0, 0], [0, 1, 0], [0, -1, 0], [3, -4, 5], [1e308, 1e308, -1e308]]) {
      for (const { id } of TOOLS) {
        const state = input(id, { domainHeight, cameraForward });
        finite(createToolBrushes(id, state, MAX_BRUSHES));
        const session = createToolSession();
        finite(session.update(dt, state));
        finite(session.update(0.2, { ...state, active: false }));
        finite(session.update(1, { ...state, active: false }));
        assert.deepEqual(session.update(dt, { ...state, active: false }), []);
      }
    }
  }
});

test('water widens along the complete camera direction, including vertical aim', () => {
  for (const cameraForward of [[0, 0, -3], [0, -2, 0], [3, 4, 0]]) {
    const brushes = createToolBrushes('eau', { ...aim, cameraForward }, MAX_BRUSHES);
    assert.equal(brushes.length, 4);
    const length = Math.hypot(...cameraForward);
    const direction = cameraForward.map((v) => v / length);
    brushes.forEach((brush, index) => {
      assert.equal(brush.kind, 'quench');
      assert.equal(brush.shape, 'capsule');
      for (let axis = 0; axis < 3; axis += 1) {
        close(brush.a[axis], aim.point[axis] + direction[axis] * aim.domainHeight * 0.3 * index / 4, 'cone start');
        close(brush.b[axis], aim.point[axis] + direction[axis] * aim.domainHeight * 0.3 * (index + 1) / 4, 'cone end');
      }
      if (index > 0) assert.ok(brush.radius > brushes[index - 1].radius);
    });
    const behind = aim.point.map((v, i) => v - direction[i] * aim.domainHeight * 0.2);
    assert.ok(brushes.every((brush) => brushWeight(brush, behind) === 0), 'no backwards cone');
  }
});

test('blast lobes balance at the centre and point outwards on a spherical set of probes', () => {
  for (const room of [5, 7]) {
    const brushes = createToolBrushes('explosion', aim, room);
    const hot = brushes.filter((brush) => brush.kind === 'fuel');
    const forces = brushes.filter((brush) => brush.kind === 'force');
    assert.equal(hot.length, 1);
    assert.ok(hot[0].heat > DEFAULT_COMBUSTION.ignitionHeat && hot[0].fuelRate > 0);
    assert.equal(forces.length, room - 1);
    const forceAt = (p) => forces.reduce((sum, brush) => sum.map((v, axis) => v + brush.direction[axis] * brush.strength * brushWeight(brush, p)), [0, 0, 0]);
    forceAt(aim.point).forEach((v) => close(v, 0, 'balanced blast'));
    for (const direction of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [1, 1, 1], [-1, 1, -1]]) {
      const p = aim.point.map((v, axis) => v + direction[axis] / Math.hypot(...direction) * aim.domainHeight * 0.08);
      const force = forceAt(p);
      assert.ok(force.reduce((sum, v, axis) => sum + v * direction[axis], 0) > 0, 'outward radial component');
    }
    assert.deepEqual(forceAt([aim.domainHeight, 0.5, 0]), [0, 0, 0], 'bounded support');
  }
});

test('gas stays cold and the existing CPU heat gate permits visual ignition', () => {
  const [gas] = createToolBrushes('gaz', aim);
  assert.equal(gas.kind, 'fuel');
  assert.equal(gas.heat, 0);
  assert.ok(gas.fuelRate > 0);
  let cell = { fuel: 0, heat: 0, soot: 0, reaction: 0 };
  for (let step = 0; step < 120; step += 1) {
    cell = reactCell({ ...cell, fuel: cell.fuel + gas.fuelRate * dt }, DEFAULT_COMBUSTION, dt);
    assert.equal(cell.reaction, 0);
    assert.equal(cell.heat, 0);
  }
  const [spark] = createToolBrushes('etincelle', aim);
  assert.ok(reactCell({ ...cell, heat: spark.heat }, DEFAULT_COMBUSTION, dt).reaction > 0);
  assert.ok(reactCell({ ...cell, heat: 1 }, DEFAULT_COMBUSTION, dt).reaction > 0, 'contact with hot visual field');
});

test('blast visual puff has a bounded source footprint and reduced dose across recipes', () => {
  for (const preset of PRESETS) {
    const h = preset.worldHeight;
    const [puff] = createToolBrushes('explosion', { ...aim, domainHeight: h }, 1);
    assert.ok(2 * puff.radius + puff.softness <= h * 0.17, 'compact hot source including smooth edge');
    assert.ok(puff.fuelRate <= 22 && puff.fuelRate > 0, 'bounded positive fuel rate');
    assert.ok(puff.heat <= 1.2 && puff.heat > DEFAULT_COMBUSTION.ignitionHeat, 'pilot remains above the visual ignition gate');
    // CPU source support/dose only; the resulting GPU plume height is visual QA.
    const relativeDose = puff.fuelRate * puff.radius ** 3 / (35 * (h * 0.09) ** 3);
    assert.ok(relativeDose < 0.25, 'integrated source proxy below 25% of the saturating puff');
    const blast = createToolBrushes('explosion', { ...aim, domainHeight: h }, 8);
    for (const force of blast.slice(1)) {
      assert.ok(force.strength <= h * 15, 'radial impulse does not fling the hot puff through the domain');
      const reach = Math.hypot(...force.a.map((v, i) => v - aim.point[i])) + force.radius + force.softness / 2;
      assert.ok(2 * reach <= h * 0.35 + 1e-12, 'radial source support stays compact');
    }
  }
});

test('continuous tools ramp up/down and finish release in simulated time', () => {
  for (const tool of ['lance', 'souffle', 'eau', 'gaz']) {
    const session = createToolSession();
    const key = tool === 'lance' || tool === 'gaz' ? 'fuelRate' : 'strength';
    const full = createToolBrushes(tool, aim, 8)[0][key];
    const first = session.update(0.02, input(tool))[0][key];
    const second = session.update(0.02, input(tool))[0][key];
    assert.ok(first > 0 && second > first && second < full);
    session.update(0.1, input(tool));
    close(session.update(dt, input(tool))[0][key], full, 'full level');
    const release = session.update(0.02, input(tool, { active: false }))[0][key];
    assert.ok(release > 0 && release < full);
    session.update(TOOL_SESSION_TIMING.release, input('none'));
    assert.deepEqual(session.update(dt, input('none')), []);
  }
});

test('one-shots last their documented duration and never repeat on hold', () => {
  for (const tool of ['explosion', 'etincelle']) {
    const session = createToolSession();
    const duration = TOOL_SESSION_TIMING[tool];
    assert.ok(session.update(duration / 2, input(tool)).length > 0);
    assert.ok(session.update(duration / 2, input(tool)).length > 0);
    assert.deepEqual(session.update(dt, input(tool)), [], 'finished exactly at lifetime');
    assert.deepEqual(session.update(10, input(tool)), [], 'held pointer does not retrigger');
    session.update(dt, input(tool, { active: false }));
    assert.ok(session.update(dt, input(tool)).length > 0, 'fresh press retriggers');
  }
});

test('released shots keep their captured aim and finish even after tool change', () => {
  const session = createToolSession();
  session.update(dt, input('explosion'));
  const moved = input('none', { point: [3, 4, 5], domainHeight: 3 });
  const hot = session.update(dt, moved).find((brush) => brush.kind === 'fuel');
  assert.deepEqual(hot.a, aim.point);
  session.update(1, moved);
  assert.deepEqual(session.update(dt, moved), []);
  assert.ok(session.update(dt, input('etincelle')).length > 0);
  assert.ok(session.update(dt, input('explosion')).some((brush) => brush.id === 'outil-explosion-chaud'), 'tool-change edge');
});

test('averaged envelopes preserve emitted dose across different time steps', () => {
  function dose(tool, step, heldSeconds, totalSeconds) {
    const session = createToolSession();
    let total = 0;
    const count = Math.round(totalSeconds / step);
    for (let index = 0; index < count; index += 1) {
      const brushes = session.update(step, input(tool, { active: index < Math.round(heldSeconds / step) }));
      total += brushes.filter((brush) => brush.kind === 'fuel').reduce((sum, brush) => sum + brush.fuelRate * step, 0);
    }
    return total;
  }
  close(dose('lance', 0.01, 0.4, 1), dose('lance', 0.02, 0.4, 1), 'ramp dose');
  close(dose('explosion', 0.01, 1, 1), dose('explosion', 0.1, 1, 1), 'shot dose');
  close(dose('explosion', 0.01, 1, 1), dose('explosion', 1, 1, 1), 'partial final interval');
});

test('room caps every output, including rapid switching and simultaneous tails/shots', () => {
  for (const room of [-3, 0, 0.9, 1, 2, 3, 4, 5, 6, 7, 8, 100, NaN, Infinity]) {
    const limit = Number.isFinite(room) ? Math.max(0, Math.min(8, Math.floor(room))) : 0;
    const session = createToolSession();
    for (let step = 0; step < 140; step += 1) {
      const tool = TOOLS[step % TOOLS.length].id;
      const state = input(tool, { room, active: step % 3 !== 0 });
      const brushes = session.update(dt, state);
      assert.ok(brushes.length <= limit, `${tool}: room=${room}`);
      finite(brushes);
      assert.ok(createToolBrushes(tool, state, room).length <= limit);
    }
  }
  for (const preset of PRESETS) {
    for (const { id } of TOOLS) {
      const room = MAX_BRUSHES - preset.brushes.length;
      const brushes = createToolSession().update(dt, input(id, { room, domainHeight: preset.worldHeight }));
      finite([...preset.brushes, ...brushes]);
    }
  }
});

test('room changes immediately and expired shots are never queued', () => {
  const session = createToolSession();
  assert.deepEqual(session.update(0.3, input('explosion', { room: 0 })), []);
  assert.deepEqual(session.update(dt, input('explosion')), []);
  session.update(dt, input('lance'));
  assert.equal(session.update(dt, input('eau', { room: 1 }))[0].kind, 'quench', 'held tool beats old release tail');
  assert.deepEqual(session.update(dt, input('eau', { room: 0 })), []);
  assert.ok(session.update(dt, input('eau', { room: 2 })).length <= 2);
});

test('zero dt pauses edges/envelopes, and sessions have no shared state', () => {
  const session = createToolSession();
  const reference = createToolSession();
  assert.deepEqual(session.update(0, input('explosion')), []);
  assert.deepEqual(session.update(dt, input('explosion')), reference.update(dt, input('explosion')));
  assert.deepEqual(session.update(0, input('none')), []);
  assert.deepEqual(session.update(dt, input('explosion')), reference.update(dt, input('explosion')));
  assert.deepEqual(createToolSession().update(dt, input('none')), []);
});

test('invalid inputs throw before mutation and copied aims resist caller mutation', () => {
  const session = createToolSession();
  const reference = createToolSession();
  for (const badDt of [-1, NaN, Infinity]) assert.throws(() => session.update(badDt, input('explosion')), RangeError);
  for (const patch of [{ domainHeight: 0 }, { domainHeight: -1 }, { domainHeight: Infinity }, { point: [NaN, 0, 0] }, { point: [1e308, 0, 0] }, { cameraForward: [0, Infinity, 0] }]) {
    assert.throws(() => session.update(dt, input('explosion', patch)), RangeError);
    assert.throws(() => createToolBrushes('lance', { ...aim, ...patch }), RangeError);
  }
  assert.deepEqual(session.update(dt, input('explosion')), reference.update(dt, input('explosion')));
  const point = [0, 0.5, 0];
  const forward = [0, 0, -1];
  const copied = createToolSession();
  const brushes = copied.update(dt, input('explosion', { point, cameraForward: forward }));
  point[0] = 100;
  forward[2] = 100;
  brushes[0].a[0] = 200;
  const next = copied.update(dt, input('none'));
  assert.deepEqual(next.find((brush) => brush.kind === 'fuel').a, aim.point);
});
