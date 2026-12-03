import { PRESETS } from '../../src/core/presets.ts';
import { CARRIED, createCarriedSession, createFirstPersonSpace, moveEye, viewBasis } from '../../src/core/tools.ts';
import { createGridSpec } from '../../src/core/sim/gridSpec.ts';

const preset = PRESETS.find(p => p.id === 'couloir');
const grid = createGridSpec('M', preset.worldHeight, preset.aspect);
const [x, y, z] = grid.worldSize;
const space = createFirstPersonSpace({ min: [-x / 2, 0, -z / 2], max: [x / 2, y, z / 2] }, preset.solids, preset.firstPerson);
const session = createCarriedSession(space);
const eye = [...preset.camera.position];
const forward = [], right = [], up = [];
const trace = [];
const dt = 1 / 60;
for (let frame = 0; frame < 90; frame++) {
  const yaw = frame < 30 ? frame * dt * 0.3 : 29 * dt * 0.3;
  viewBasis(yaw, Math.atan(-0.05), forward, right, up);
  if (frame < 30) moveEye(space, eye, dt * preset.firstPerson.walkSpeed * Math.cos(yaw), dt * preset.firstPerson.walkSpeed * Math.sin(yaw));
  const pose = { position: [...eye], target: eye.map((v, i) => v + forward[i]), fov: preset.camera.fov };
  const brushes = session.update(dt, { eye, forward, right, up, trigger: frame >= 15 && frame < 60, pilot: frame < 80, room: 2 });
  trace.push({ frame, command: { type: 'camera', pose } }, { frame, command: { type: 'brushes', brushes: structuredClone(brushes) } });
}
console.log(JSON.stringify({ preset, carried: CARRIED, trace }));
