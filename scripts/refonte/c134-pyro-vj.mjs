import assert from 'node:assert/strict';
import test from 'node:test';
import fixture from '../fixtures/pyro-vj/attacks.json' with { type: 'json' };
import { INITIAL_PYRO_VJ, samplePyroVj } from '../../src/app/audio/pyroVj.ts';
import { startStudioPyroVj } from '../../src/app/studioSpectacle.ts';
import { getPreset } from '../../src/core/presets.ts';

const dt = 1 / 60;
const reader = () => {
  let index = 0;
  return (time) => fixture.frames[index]?.at <= time ? fixture.frames[index++] : null;
};

test('C134 · un signal daté donne la liste exacte des commandes par pas simulé', () => {
  const replay = () => {
    const read = reader();
    let state = INITIAL_PYRO_VJ;
    const commands = [];
    for (let step = 0; step < fixture.steps; step++) {
      state = samplePyroVj(state, read(step * dt), dt);
      commands.push(state.command);
    }
    return commands;
  };
  const expected = Array.from({ length: fixture.steps }, (_, step) => {
    const { wind, tool } = fixture.changes.findLast((change) => change.step <= step);
    return { wind, tool };
  });
  assert.deepEqual(replay(), expected);
  assert.deepEqual(replay(), expected);
});

test('C134 · silence, échantillons anciens, perte de signal et énergie bornée', () => {
  let state = INITIAL_PYRO_VJ;
  for (let step = 0; step < 60; step++) {
    state = samplePyroVj(state, { at: step * dt, bass: 0, mid: NaN, treble: -1 }, dt);
    assert.deepEqual(state.command, INITIAL_PYRO_VJ.command);
  }
  const bass = { at: 1, bass: 100, mid: 0, treble: 0 };
  state = samplePyroVj(state, bass, dt);
  assert.deepEqual(state.command, { wind: 2, tool: 'lance' });
  assert.equal(state.frame.bass, 1);
  for (let step = 1; step <= 20; step++) {
    state = samplePyroVj(state, { ...bass, at: step % 2 ? 1 : 0 }, dt);
    assert.equal(state.command.tool, step < 12 ? 'lance' : null);
    assert.equal(state.command.wind, step < 12 ? 2 : 0);
  }
});

test('C134 · le lecteur C124 restaure exactement vent, rafales et outil de session', () => {
  const wind = [-0.3, 0.1, 0.5];
  const gust = { frequency: 12, peak: [0.2, 0.3, 0.4], spread: 10, durationVariation: 7 };
  let installed;
  let liveGust = gust;
  let writes = 0;
  const engine = {
    flow: { wind },
    setSimulationPlayback: (value) => { installed = value; },
    setFlow: (patch) => { engine.flow = { ...engine.flow, ...patch }; writes++; },
    setGust: (value) => { liveGust = value; },
  };
  const playback = startStudioPyroVj(engine, getPreset('bois'), gust, reader());
  assert.equal(installed, playback);
  assert.equal(playback.sample(dt), null);
  assert.equal(writes, 0);
  let aim;
  for (let step = 1; step <= 30; step++) aim = playback.sample(dt);
  assert.equal(aim.tool, 'lance');
  assert.notDeepEqual(engine.flow.wind, wind);
  assert.notDeepEqual(liveGust, gust);
  playback.stop();
  assert.equal(installed, null);
  assert.deepEqual(engine.flow.wind, wind);
  assert.deepEqual(liveGust, gust);
  const count = writes;
  playback.stop();
  assert.equal(playback.sample(dt), null);
  assert.equal(writes, count);
});
