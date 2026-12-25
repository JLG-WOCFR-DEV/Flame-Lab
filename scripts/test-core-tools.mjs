// CPU-only tool geometry, envelopes and slot budgets; no GPU/look claim.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { TOOLS, TOOL_SESSION_TIMING, createToolBrushes, createToolEar, createToolSession } from '../src/core/tools.ts';
import { BRUSH_VEC4_COUNT, MAX_BRUSHES, brushWeight, packBrushes } from '../src/core/sim/emitters.ts';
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

test('tool radius scales every brush of the selected effect, including shot lobes', () => {
  for (const {id} of TOOLS.filter(tool => tool.id !== 'none')) {
    const base = createToolSession().update(dt, input(id));
    const wide = createToolSession().update(dt, input(id, { radiusScale: 1.5 }));
    assert.deepEqual(wide.map(b => b.radius), base.map(b => b.radius * 1.5));
  }
  assert.throws(() => createToolBrushes('eau', {...aim, radiusScale: NaN}), /Rayon/);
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

test('a watering can drenches the aimed patch regardless of camera direction and empties on hold', () => {
  for (const cameraForward of [[0,0,-1],[0,-1,0],[1,0,0]]) {
    const [brush] = createToolBrushes('eau', {...aim,cameraForward}, MAX_BRUSHES);
    assert.deepEqual(brush.a,aim.point);
    assert.ok(brush.b[1]>brush.a[1] && brush.b[0]===brush.a[0] && brush.b[2]===brush.a[2]);
    assert.equal(brushWeight(brush,aim.point),1);
  }
  const session = createToolSession();
  for(let i=0;i<240;i++) session.update(1/60,input('eau'));
  assert.equal(session.update(dt,input('eau')).length,0);
  session.update(dt,input('none'));
  assert.ok(session.update(dt,input('eau')).length);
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

test('borrowed tool buffers reuse all eight brush/vector slots across switching and release', () => {
  const session = createToolSession();
  const state = input('explosion');
  const out = session.updateReused(dt, state);
  const slots = [...out];
  const vectors = slots.map((brush) => [brush.a, brush.b, brush.direction]);
  assert.equal(slots.length, 7);
  // The next shot plus a held jet fills the eighth slot.
  state.tool = 'lance';
  session.updateReused(dt, state);
  slots.push(out[7]);
  vectors.push([out[7].a, out[7].b, out[7].direction]);
  for (let step = 0; step < 1000; step++) {
    state.tool = TOOLS[step % TOOLS.length].id;
    state.active = step % 11 < 7;
    state.room = step % 9;
    assert.equal(session.updateReused(dt, state), out);
    for (let i = 0; i < out.length; i++) {
      assert.equal(out[i], slots[i], 'same output slot');
      assert.equal(out[i].a, vectors[i][0]);
      assert.equal(out[i].b, vectors[i][1]);
      assert.equal(out[i].direction, vectors[i][2]);
    }
  }
  const before = structuredClone(out);
  assert.throws(() => session.updateReused(-1, state), RangeError);
  assert.deepEqual(out, before, 'invalid input does not invalidate the borrowed view');
  assert.notEqual(createToolSession().updateReused(dt, input('lance')), out, 'instance-owned buffers');
  assert.equal(session.updateReused(0, state), out);
  assert.equal(out.length, 0);
  state.active = false;
  assert.equal(session.updateReused(1, state), out);
  assert.equal(session.updateReused(dt, state).length, 0, 'no stale release slots');
});

test('packed tool uniforms match the trace with the C98 watering can', () => {
  // Reference from the pre-C16 HEAD: 7560 updates,
  // all slot budgets, shots, held tools, tails, zero/variable dt and aims.
  const hash = createHash('sha256');
  const packed = new Float32Array(MAX_BRUSHES * BRUSH_VEC4_COUNT * 4);
  for (let room = 0; room <= 8; room++) {
    const session = createToolSession();
    for (let step = 0; step < 840; step++) {
      const state = input(TOOLS[Math.floor(step / 5) % TOOLS.length].id, {
        active: step % 11 < 7, point: [step / 1000, 0.5, -step / 2000],
        cameraForward: step % 3 ? [3, -4, 5] : [0, 0, 0], domainHeight: step % 2 ? 1.8 : 0.16, room,
      });
      const brushes = session.updateReused([0, dt, 0.01, 0.2, 1][step % 5], state);
      assert.equal(packBrushes(brushes, dt, packed), packed);
      hash.update(new Uint8Array(packed.buffer));
    }
  }
  // Hash the Float32 uniforms consumed by the kernels, rather than JSON of
  // intermediate doubles (Math.hypot may round differently across engines).
  assert.equal(hash.digest('hex'), '00e235588d54f39f4ac23ad8eed9eb14b94f57fe7991193a5ff2a5fff92e187e');
  packed.fill(123);
  assert.equal(packBrushes([], dt, packed), packed);
  assert.ok(packed.every((v) => v === 0), 'all inactive slots are cleared');
  assert.throws(() => packBrushes([], dt, new Float32Array(4)), RangeError);
  const sample = createToolBrushes('lance', aim);
  assert.notEqual(packBrushes(sample, dt), packBrushes(sample, dt), 'default API remains detached');
});

// --- C66 first-person view and carried flamethrower (CPU only, no look claim) ---

const {
  CARRIED, CARRIED_TOOL, carriedAim, carriedNozzle, createCarriedSession, createFirstPersonSpace, eyeClearance, moveEye,
  pointClearance, viewBasis,
} = await import('../src/core/tools.ts');
const { createGridSpec } = await import('../src/core/sim/gridSpec.ts');
const { getPreset } = await import('../src/core/presets.ts');

const couloir = getPreset('couloir');
function couloirSpace(tier = 'M') {
  const grid = createGridSpec(tier, couloir.worldHeight, couloir.aspect);
  const [w, h, d] = grid.worldSize;
  return createFirstPersonSpace({ min: [-w / 2, 0, -d / 2], max: [w / 2, h, d / 2] }, couloir.solids, couloir.firstPerson);
}
function frameOf(eye, yaw, pitch) {
  const forward = [0, 0, 0], right = [0, 0, 0], up = [0, 0, 0];
  viewBasis(yaw, pitch, forward, right, up);
  return { eye: [...eye], forward, right, up };
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
function segmentDistance(p, a, b) {
  const ab = sub(b, a), ap = sub(p, a);
  const t = Math.max(0, Math.min(1, dot(ap, ab) / Math.max(1e-12, dot(ab, ab))));
  return Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t);
}
const carriedInput = (frame, patch = {}) => ({ ...frame, trigger: true, pilot: true, room: MAX_BRUSHES, ...patch });

test('C66 couloir: first-person recipe, no permanent brush, eye clear of every solid on every tier', () => {
  assert.equal(CARRIED_TOOL.id, 'porte');
  assert.ok(!TOOLS.some(({ id }) => id === 'porte'), 'the carried tool stays out of the orbit catalogue');
  assert.equal(couloir.brushes.length, 0);
  assert.ok(couloir.solids.length > 0 && couloir.solids.every((solid) => !solid.combustible), 'non-combustible solids');
  assert.deepEqual(couloir.boundary, { topOpen: 0, sidesOpen: 1 });
  for (const preset of PRESETS) if (preset.id !== 'couloir') assert.equal(preset.firstPerson, undefined, preset.id);
  for (const tier of ['S', 'M', 'L', 'XL']) {
    const space = couloirSpace(tier);
    assert.ok(eyeClearance(space, couloir.camera.position) >= couloir.firstPerson.radius, `${tier}: start eye clear`);
  }
  const grid = createGridSpec('M', couloir.worldHeight, couloir.aspect);
  assert.deepEqual(grid.dims, [144, 64, 64]);
  assert.ok(grid.cellSize > 0.04 && grid.cellSize < 0.05, `cell ${grid.cellSize}`);
});

test('C66 nozzle is a fixed point of the camera frame and the jet follows the aim', () => {
  const space = couloirSpace();
  const session = createCarriedSession(space);
  for (const [yaw, pitch] of [[0, 0], [0.7, 0.2], [-1.3, -0.4], [Math.PI, 0.5], [2.2, -0.6]]) {
    const frame = frameOf([-1.8, 1.5, 0.1], yaw, pitch);
    const nozzle = carriedNozzle([0, 0, 0], frame);
    const offset = sub(nozzle, frame.eye);
    close(dot(offset, frame.right), CARRIED.nozzle[0], 'right');
    close(dot(offset, frame.up), CARRIED.nozzle[1], 'up');
    close(dot(offset, frame.forward), CARRIED.nozzle[2], 'forward');
    assert.ok(CARRIED.nozzle[0] > 0 && CARRIED.nozzle[1] < 0, 'lower right of the view');
    close(Math.hypot(...offset), Math.hypot(...CARRIED.nozzle), 'constant distance to the eye');
    const brushes = session.update(dt, carriedInput(frame));
    const jet = brushes.find((brush) => brush.kind === 'fuel');
    assert.ok(jet && jet.shape === 'capsule');
    const aim = carriedAim([0, 0, 0], frame, nozzle);
    const axis = sub(jet.b, nozzle);
    close(Math.hypot(...axis), CARRIED.jetLength, 'emission length');
    close(dot(axis, aim) / CARRIED.jetLength, 1, 'capsule aligned on the aim');
    close(dot(jet.direction, aim), 1, 'velocity along the aim');
    // The aim crosses the view axis at the convergence distance.
    const target = frame.eye.map((v, i) => v + CARRIED.convergence * frame.forward[i]);
    const t = dot(sub(target, nozzle), aim);
    assert.ok(Math.hypot(...sub(target, nozzle.map((v, i) => v + aim[i] * t))) < 1e-9, 'aim through the crosshair');
    const pilot = brushes.find((brush) => brush.kind === 'heat');
    assert.deepEqual(pilot.a, nozzle, 'pilot at the nozzle tip');
  }
  assert.equal(session.state.blocked, false);
});

test('C66 swept capsule is continuous from one step to the next', () => {
  // Walking at 1.6 m/s: the previous far end stays inside the new capsule up to
  // 120°/s, and inside its smooth support (radius + softness / 2) up to 180°/s.
  for (const [degrees, reach] of [[120, CARRIED.jetRadius], [180, CARRIED.jetRadius + CARRIED.jetSoftness / 2]]) {
  const session = createCarriedSession(couloirSpace());
  let previous = null;
  for (let step = 0; step < 90; step += 1) {
    const yaw = -0.4 + degrees * Math.PI / 180 * step * dt;
    const frame = frameOf([-2 + 1.6 * step * dt, 1.5, 0.1 * Math.sin(step / 9)], yaw, 0.15 * Math.sin(step / 13));
    const nozzle = carriedNozzle([0, 0, 0], frame);
    const jet = session.update(dt, carriedInput(frame)).find((brush) => brush.kind === 'fuel');
    if (previous) {
      assert.deepEqual(jet.a, previous.nozzle, 'capsule starts at the previous nozzle');
      assert.ok(segmentDistance(previous.b, jet.a, jet.b) <= reach, `${degrees}°/s: far end covered at step ${step}`);
    } else assert.deepEqual(jet.a, nozzle, 'first step starts at the nozzle');
    previous = { nozzle, b: [...jet.b] };
  }
  }
  const session = createCarriedSession(couloirSpace());
  session.update(dt, carriedInput(frameOf([-2, 1.5, 0], 0, 0)));
  // A teleport longer than maxSweep restarts the capsule at the nozzle.
  const far = frameOf([2.2, 1.5, 0.2], 0, 0);
  const jet = session.update(dt, carriedInput(far)).find((brush) => brush.kind === 'fuel');
  assert.deepEqual(jet.a, carriedNozzle([0, 0, 0], far));
});

test('C66 camera stays in the domain and never enters a corridor solid', () => {
  const space = couloirSpace();
  const r = couloir.firstPerson.radius;
  const eye = [-1.6, 1.5, -0.2];
  // Into the side wall: stops a radius away from the post-free wall face (z = 1.2), within one move.
  for (let i = 0; i < 200; i += 1) moveEye(space, eye, 0, 0.05);
  assert.ok(eye[2] <= 1.2 - r + 1e-9 && eye[2] > 1.2 - r - 0.05 - 1e-9, `wall stop z=${eye[2]}`);
  assert.ok(eyeClearance(space, eye) >= r - 1e-9);
  // Along +x at z = 0.7 (clear of the posts): the partition (x = 0.44 face) stops the eye.
  eye[0] = -1.5; eye[2] = 0.7;
  for (let i = 0; i < 200; i += 1) moveEye(space, eye, 0.05, 0);
  assert.ok(eye[0] <= 0.44 - r + 1e-9 && eye[0] > 0.44 - r - 0.05 - 1e-9, `partition stop x=${eye[0]}`);
  // Through the doorway (z ∈ [−0.7, 0.3]) the eye reaches the far half.
  eye[0] = -1.2; eye[2] = -0.2;
  for (let i = 0; i < 100; i += 1) moveEye(space, eye, 0.05, 0);
  assert.ok(eye[0] > 1.5, `doorway passage x=${eye[0]}`);
  // An open end of the domain still bounds the eye.
  for (let i = 0; i < 200; i += 1) moveEye(space, eye, 0.05, 0);
  assert.ok(eye[0] <= space.max[0] - r + 1e-9);
  // One big jump cannot tunnel through the partition.
  const jumper = [-0.6, 1.5, 0.7];
  moveEye(space, jumper, 3, 0);
  assert.ok(jumper[0] < 0.44 - r + 1e-9, `no tunnelling x=${jumper[0]}`);
  // Random walk: the body is always clear and the height never changes.
  let seed = 7;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const walker = [...couloir.camera.position];
  for (let i = 0; i < 4000; i += 1) {
    const angle = random() * 2 * Math.PI, length = random() * 0.12;
    moveEye(space, walker, Math.cos(angle) * length, Math.sin(angle) * length);
    assert.ok(eyeClearance(space, walker) >= r - 1e-9, `step ${i}: body clear`);
    assert.equal(walker[1], couloir.camera.position[1]);
  }
  assert.throws(() => moveEye(space, walker, NaN, 0), RangeError);
});

test('C66 trigger ramps over 0.3 s, the tank empties and refills, dry falls back to the pilot', () => {
  const frame = frameOf([-2, 1.5, 0], 0, 0);
  const session = createCarriedSession(couloirSpace());
  const rate = () => session.state.fuelRate;
  session.update(dt, carriedInput(frame));
  const first = rate();
  close(first, CARRIED.fuelRate * (dt / CARRIED.ramp) / 2, 'first step: mean of the linear ramp');
  for (let t = dt; t < 0.15 - 1e-9; t += dt) session.update(dt, carriedInput(frame));
  assert.ok(Math.abs(rate() / CARRIED.fuelRate - 0.5) < 0.06, `half rate at 0.15 s (${rate()})`);
  for (let t = 0.15; t < 0.3 + 1e-9; t += dt) session.update(dt, carriedInput(frame));
  close(rate(), CARRIED.fuelRate, 'full rate after 0.3 s');
  // Release over 0.1 s.
  const releases = [];
  for (let i = 0; i < 8; i += 1) { session.update(dt, carriedInput(frame, { trigger: false })); releases.push(rate()); }
  assert.ok(releases[0] > 0 && releases[0] < CARRIED.fuelRate && releases.at(-1) === 0, 'release tail ends');
  assert.ok(session.update(dt, carriedInput(frame, { trigger: false })).every((brush) => brush.kind === 'heat'), 'pilot only at rest');
  // Hold until dry: about tankSeconds of full jet.
  session.reset();
  let held = 0;
  while (!session.state.dry && held < 30) { session.update(dt, carriedInput(frame)); held += dt; }
  assert.ok(Math.abs(held - (CARRIED.tankSeconds + CARRIED.ramp / 2)) < 0.05, `tank lasts ${held} s`);
  assert.ok(held >= 10, 'a full tank holds a 10 s jet');
  for (let i = 0; i < 12; i += 1) session.update(dt, carriedInput(frame));
  const dry = session.update(dt, carriedInput(frame));
  assert.equal(session.state.tank, 0);
  assert.deepEqual(dry.map((brush) => brush.kind), ['heat'], 'empty tank: pilot alone while held');
  // Released, the tank refills; the jet resumes from `resume`.
  let wait = 0;
  while (session.state.dry) { session.update(dt, carriedInput(frame, { trigger: false })); wait += dt; }
  assert.ok(Math.abs(wait - CARRIED.resume * CARRIED.refillSeconds) < 2 * dt, `dry for ${wait} s`);
  assert.ok(session.update(dt, carriedInput(frame)).some((brush) => brush.kind === 'fuel'), 'jet again');
  session.reset();
  assert.equal(session.state.tank, 1);
  assert.equal(session.state.level, 0);
});

test('C66 without the pilot no heat is injected; the jet itself is always cold', () => {
  const frame = frameOf([-2, 1.5, 0], 0.3, 0.1);
  const session = createCarriedSession(couloirSpace());
  for (let i = 0; i < 60; i += 1) {
    const brushes = session.update(dt, carriedInput(frame, { pilot: false }));
    assert.ok(brushes.every((brush) => brush.kind === 'fuel' && brush.heat === 0), 'cold gas only');
    finite(brushes);
  }
  const lit = session.update(dt, carriedInput(frame));
  assert.equal(lit.length, 2);
  assert.ok(lit.length <= 2, 'two slots at most');
  assert.equal(lit[0].kind, 'heat');
  assert.ok(lit[0].heat > DEFAULT_COMBUSTION.ignitionHeat && lit[1].heat === 0, 'only the pilot is hot');
  finite(lit);
  // Room: one slot keeps the pilot, none keeps nothing.
  assert.deepEqual(session.update(dt, carriedInput(frame, { room: 1 })).map((b) => b.kind), ['heat']);
  assert.deepEqual(session.update(dt, carriedInput(frame, { room: 0 })), []);
  assert.deepEqual(session.update(0, carriedInput(frame)), [], 'dt = 0 pauses');
  assert.throws(() => session.update(dt, carriedInput({ ...frame, eye: [NaN, 0, 0] })), RangeError);
});

test('C66 nozzle against a wall: no jet, no pilot', () => {
  const space = couloirSpace();
  const session = createCarriedSession(space);
  // Eye a radius from the side wall, looking at it: the nozzle tip is inside the wall.
  const frame = frameOf([-1.6 + 0.6, 1.5, 1.2 - couloir.firstPerson.radius], Math.PI / 2, 0);
  const nozzle = carriedNozzle([0, 0, 0], frame);
  assert.ok(pointClearance(space, nozzle) < CARRIED.clearance);
  assert.deepEqual(session.update(dt, carriedInput(frame)), []);
  assert.equal(session.state.blocked, true);
  // From 1.4 m, the CPU light stays on the jet's side of the wall.
  const facing = frameOf([-1.6, 1.5, -0.2], Math.PI / 2, 0);
  session.update(dt, carriedInput(facing));
  assert.ok(session.state.light[2] < 1.2 - CARRIED.lightMargin + 0.1 + 1e-9, `light z=${session.state.light[2]}`);
  // Down the corridor, nothing in the way: the full reach.
  const along = frameOf([-2.4, 1.5, -0.2], 0, 0);
  session.update(dt, carriedInput(along));
  close(Math.hypot(...sub(session.state.light, session.state.nozzle)), CARRIED.lightReach, 'free light reach');
});

test('C66 a carried step reuses its slots and its output (no allocation per step)', () => {
  const session = createCarriedSession(couloirSpace());
  const frame = frameOf([-2, 1.5, 0], 0, 0);
  const first = session.update(dt, carriedInput(frame));
  const slots = [...first];
  for (let i = 0; i < 240; i += 1) {
    const yaw = Math.sin(i / 20);
    viewBasis(yaw, 0, frame.forward, frame.right, frame.up);
    const next = session.update(dt, carriedInput(frame));
    assert.equal(next, first, 'same borrowed array');
    assert.equal(next.length, 2);
    next.forEach((brush, index) => assert.equal(brush, slots[index], 'same slot objects'));
    assert.equal(next[1], session.jet);
  }
  assert.equal(session.state, session.state);
});

test('C66 FlameCore: the nozzle follows the camera, two slots, stable buffers (CPU harness, no GPU)', async () => {
  const THREE = await import('three/webgpu');
  const { FlameCore } = await import('../src/core/FlameCore.ts');
  const space = couloirSpace();
  const sent = [];
  const solver = { setBrushes: (brushes) => sent.push(brushes), simulationTime: 0 };
  const core = Object.assign(Object.create(FlameCore.prototype), {
    preset: couloir, solver, camera: new THREE.PerspectiveCamera(), controls: { target: new THREE.Vector3() },
    toolBrushes: [], stepBrushes: [], transientBrushes: [], toolSession: (await import('../src/core/tools.ts')).createToolSession(),
    toolStepInput: { tool: 'none', active: false, point: [0, 0, 0], cameraForward: [0, 0, -1], domainHeight: 1, room: 0 },
    showSession: null, showStep: 0, carriedPilotLit: true,
    carriedInput: { eye: [0, 0, 0], forward: [0, 0, 0], right: [0, 0, 0], up: [0, 0, 0], trigger: false, pilot: false, room: 0 },
    nozzleProp: new THREE.Group(), propNozzle: [0, 0, 0], propAim: [1, 0, 0], lookPoint: new THREE.Vector3(),
    view: { space, eye: [...couloir.camera.position], heading: 0, pitch: 0, forward: [1, 0, 0], right: [0, 0, 1], up: [0, 1, 0],
      input: { yaw: 0, pitch: 0, move: 0, turn: 0, tilt: 0 } },
    carried: createCarriedSession(space),
    metrics: { activity: { fire: 0, jet: 0 } },
  });
  core.setToolInput({ tool: 'porte', active: true, point: [0, 1, 0], cameraForward: [1, 0, 0] });
  core.setFirstPersonInput({ yaw: 0.3, pitch: -0.1, move: 1, turn: 0.5, tilt: 0 });
  let combined, clear = 0;
  for (let i = 0; i < 120; i += 1) {
    core.advanceView(dt);
    core.advanceTools(dt);
    const last = sent.at(-1);
    if (i === 0) combined = last;
    assert.equal(last, combined, 'same combined brush array every step');
    if (core.carried.state.blocked) { assert.equal(last.length, 0, 'nozzle in a wall: nothing'); continue; }
    clear += 1;
    assert.deepEqual(last.map((brush) => brush.kind), ['heat', 'fuel']);
    // The nozzle sits at its fixed camera-frame offset from the rendered camera.
    const p = core.camera.position, e = core.camera.matrixWorld.elements;
    const right = [e[0], e[1], e[2]], up = [e[4], e[5], e[6]], forward = [-e[8], -e[9], -e[10]];
    const offset = sub(last[0].a, [p.x, p.y, p.z]);
    close(dot(offset, right), CARRIED.nozzle[0], 'nozzle right of the camera');
    close(dot(offset, up), CARRIED.nozzle[1], 'nozzle below the camera');
    close(dot(offset, forward), CARRIED.nozzle[2], 'nozzle ahead of the camera');
    assert.ok(eyeClearance(space, core.view.eye) >= couloir.firstPerson.radius - 1e-9, 'eye clear');
    assert.equal(core.metrics.activity.jet, 0);
  }
  assert.ok(clear > 40, `${clear} unblocked steps`);
  core.setFirstPersonInput({ yaw: 0, pitch: 0, move: 0, turn: 0, tilt: 0 });
  core.setCameraPose({ position: [-2.4, 1.5, -0.2], target: [-1.4, 1.5, -0.2], fov: 70 });
  for (let i = 0; i < 30; i += 1) core.advanceTools(dt);
  assert.equal(core.carried.state.blocked, false);
  core.activity();
  assert.equal(core.metrics.activity.jet, 1, 'audio follows the carried jet');
  const pose = core.getCameraPose();
  assert.ok(Math.hypot(...sub(pose.target, pose.position)) - 1 < 1e-9, 'pose target one metre ahead');
  // Pilot out: the next steps inject no heat at all.
  core.setCarriedPilot(false);
  core.advanceTools(dt);
  assert.ok(sent.at(-1).every((brush) => brush.kind === 'fuel' && brush.heat === 0));
  // Another tool: the carried tool is put away (release tail, then nothing).
  core.setToolInput({ tool: 'eau', active: false, point: [0, 1, 0], cameraForward: [1, 0, 0] });
  for (let i = 0; i < 12; i += 1) core.advanceTools(dt);
  assert.equal(sent.at(-1).length, 0);
  // Reset restores a full tank.
  core.resetSimulation = FlameCore.prototype.resetSimulation;
  core.solver.reset = () => {};
  core.running = true;
  core.resetSimulation();
  assert.equal(core.carried.state.tank, 1);
});

async function spectacleHarness(engine) {
  const { startStudioSpectacle } = await import('../src/app/studioSpectacle.ts');
  const Core = engine === 'tsl' ? (await import('../src/core/FlameCore.ts')).FlameCore
    : (await import('../src/core/approx/ApproxFlameEngine.ts')).ApproxFlameEngine;
  const preset = PRESETS.find(({ id }) => id === 'brasier');
  const other = { ...preset.brushes[0], id: 'sort-independant' };
  const solver = {
    simulationTime: 0, flow: { wind: [0, 0, 0] },
    setFlow({ wind }) { this.flow.wind = wind; }, setBrushes(brushes) { this.brushes = [...brushes]; },
    setWetBed() {}, reset() {}, clearNow() {},
  };
  const core = Object.assign(Object.create(Core.prototype), {
    preset, solver, _flow: { wind: [0, 0, 0] }, simulationTime: 0,
    paused: true, running: true, playback: null,
    toolBrushes: [], stepBrushes: [], transientBrushes: [], sessionBrushes: [], toolSession: createToolSession(),
    toolStepInput: input('none'), toolRadiusScales: { souffle: 1.5 },
    spellBook: { sample: () => [other], reset() {} }, spellStep: 0,
    metrics: { activity: { fire: 0, jet: 0 }, fx: { sparks: 0, trail: 0, steam: 0, breath: 0, pour: 0 } }, toolEar: createToolEar(),
    clearParticles() {}, renderFrame() {},
  });
  const aim = (tool, active) => ({ tool, active, point: [-0.23, 0.02, 0], cameraForward: [0, -0.5, -1] });
  const step = () => {
    core.advanceTools(dt);
    solver.simulationTime += dt;
    core.simulationTime += dt;
  };
  const play = (tool, duration = 1) => startStudioSpectacle(core, preset, {
    duration, cues: [{ at: 0, label: 'Essai', wind: 0, aim: tool ? aim(tool, true) : undefined }],
  }, undefined, () => {}, () => {});
  return { core, aim, step, play, combined: () => engine === 'tsl' ? solver.brushes : core.stepBrushes };
}

for (const engine of ['tsl', 'approx']) {
  test(`C124 ${engine}: stopper en pause retire l’eau du rendu et des entrées au même instant`, async () => {
    const { core, step, play, combined } = await spectacleHarness(engine);
    const show = play('eau');
    for (let i = 0; i < 30; i++) step();
    assert.ok(core.toolBrushes.some(({ id }) => id === 'outil-eau'));
    assert.ok(core.metrics.fx.pour > 0.99, 'C216: the water of a show is heard too');
    const wet = core.wetFuel;
    assert.ok(wet.steam.length > 0);
    const state = { bed: [...wet.bed], puffs: [...wet.steam], time: core.simulationTime };
    show.stop();
    assert.deepEqual(core.toolBrushes.map(({ id }) => id), ['sort-independant']);
    assert.deepEqual(combined().map(({ id }) => id), ['nappe', 'sort-independant']);
    assert.equal(core.wetFuel, wet);
    assert.deepEqual({ bed: [...wet.bed], puffs: [...wet.steam], time: core.simulationTime }, state);
    show.stop();
    play('souffle');
    step();
    assert.ok(core.toolBrushes.some(({ id }) => id === 'outil-souffle'));
    core.resetSimulation();
    assert.equal(core.playback, null);
    assert.ok(!core.toolBrushes.some(({ id }) => id === 'outil-souffle'));
    assert.ok(!combined().some(({ id }) => id === 'outil-souffle'));
  });

  test(`C124 ${engine}: le relâchement manuel ne redémarre pas à la restitution`, async () => {
    const { core, aim, step, play, combined } = await spectacleHarness(engine);
    for (const [tool, brush] of [['souffle', 'outil-souffle'], ['etincelle', 'outil-etincelle']]) {
      core.setToolInput(aim(tool, true));
      step();
      assert.ok(core.toolBrushes.some(({ id }) => id === brush));
      core.setToolInput(aim(tool, false));
      play(null, 3 * dt);
      for (let i = 0; i < 4; i++) step();
      assert.equal(core.playback, null);
      assert.deepEqual(core.toolBrushes.map(({ id }) => id), ['sort-independant']);
      assert.deepEqual(combined().map(({ id }) => id), ['nappe', 'sort-independant']);
      assert.equal(core.toolRadiusScales.souffle, 1.5);
    }
  });

  test(`C124 ${engine}: un souffle encore tenu au lancement reprend après le spectacle`, async () => {
    const { core, aim, step, play } = await spectacleHarness(engine);
    core.setToolInput(aim('souffle', true));
    step();
    assert.ok(core.toolBrushes.some(({ id }) => id === 'outil-souffle'));
    play(null, 3 * dt);
    step();
    assert.ok(!core.toolBrushes.some(({ id }) => id === 'outil-souffle'), 'the show owns the tools while it plays');
    for (let i = 0; i < 4; i++) step();
    assert.equal(core.playback, null);
    assert.equal(core.toolInput.active, true, 'the held input is kept');
    assert.ok(core.toolBrushes.some(({ id }) => id === 'outil-souffle'), 'the held breath resumes');
  });
}
