import { mkdirSync, writeFileSync } from 'node:fs';
import { ApproxFlameEngine } from '../../../../src/core/approx/ApproxFlameEngine.ts';

const noop = () => {};
const canvas = {
  width: 640, height: 480, style: {}, getContext: () => null,
  ownerDocument: { addEventListener: noop, removeEventListener: noop },
  addEventListener: noop, removeEventListener: noop,
  getRootNode: () => ({ addEventListener: noop, removeEventListener: noop }),
};
const seed = 0x5eed1234;
const ids = ['bougie', 'bois', 'torche', 'brasier', 'lance', 'fumee', 'cabane', 'festival', 'couloir', 'arene'];
const recipes = {};
const fixtures = {};
const fields = {
  puff: ['X', 'Y', 'Z', 'Vx', 'Vy', 'Vz', 'Age', 'MaxAge', 'Heat', 'Soot', 'Reaction', 'Radius'],
  ember: ['X', 'Y', 'Z', 'Vx', 'Vy', 'Vz', 'Age', 'MaxAge'],
};
function snapshot(engine) {
  const words = [];
  const bits = new DataView(new ArrayBuffer(4));
  const push = value => words.push(value);
  bits.setFloat32(0, engine.simulationTime);
  [bits.getUint32(0), engine.rngState, engine.puffCursor, engine.emberCursor].forEach(push);
  for (const [pool, names] of Object.entries(fields)) {
    engine[pool + 'Active'].forEach((active, i) => {
      push(active);
      if (!active) return;
      for (const name of names) {
        bits.setFloat32(0, engine[pool + name][i]);
        push(bits.getUint32(0));
      }
    });
  }
  return words;
}
for (const id of ids) {
  const engine = await ApproxFlameEngine.create({ canvas, preset: id });
  engine.resetSimulation();
  engine.rngState = seed;
  const select = (source, keys) => Object.fromEntries(keys.split(' ').map(key => [key, source[key]]));
  recipes[id] = {
    height: engine.preset.worldHeight,
    embers: Boolean(engine.preset.embers?.rate),
    brushes: engine.preset.brushes.map(b => ({
      ...select(b, 'enabled kind shape a b radius softness direction speed heat flicker'),
      ...(b.id === 'nappe' && { fuel_bed: true }),
    })),
    flow: select(engine.flow, 'drag wind turbulence turbulenceScale buoyancy sootWeight'),
    combustion: select(engine.combustion, 'linearCooling radiativeCooling sootYield sootDissipation'),
    render: select(engine.renderParams, 'sootExtinction smokeAlbedo fireGlow heatFloor exposure blueStrength kelvinBase kelvinPerHeat'),
  };
  if (engine.showSession) {
    // Capture the real score session output. Deduplicate identical ordered brush sets.
    const sets = [], frames = [], indices = new Map();
    for (let i = 0; i <= engine.showSession.totalSteps; i++) {
      const brushes = engine.showSession.sample(i).map(b => select(b, 'enabled kind shape a b radius softness direction speed heat flicker'));
      const key = JSON.stringify(brushes);
      if (!indices.has(key)) {
        indices.set(key, sets.length);
        sets.push(brushes);
      }
      frames.push(indices.get(key));
    }
    recipes[id].show = { sets, frames };
  }
  if (['bois', 'torche', 'brasier'].includes(id)) {
    const samples = {};
    for (let i = 1; i <= 300; i++) {
      engine.stepSimulation();
      if ([1, 10, 60, 300].includes(i)) samples[i] = snapshot(engine);
    }
    engine.setPaused(true);
    engine.running = true;
    engine.lastTime = 0;
    globalThis.requestAnimationFrame = () => 0;
    engine.onFrame(1000 / 60);
    samples.pause = snapshot(engine);
    engine.resetSimulation();
    samples.reset = snapshot(engine);
    engine.setPreset(id === 'bois' ? 'torche' : 'bois');
    samples.switch = snapshot(engine);
    engine.setPaused(false);
    engine.onFrame(2 * 1000 / 60);
    samples.resume = snapshot(engine);
    fixtures[id] = samples;
  }
  engine.dispose();
}
writeFileSync(new URL('../../../../crates/flame-core/assets/approx-recipes.json', import.meta.url), JSON.stringify(recipes) + '\n');
const output = new URL('./fixture/', import.meta.url);
mkdirSync(output, { recursive: true });
for (const [recipe, samples] of Object.entries(fixtures)) {
  for (const [label, words] of Object.entries(samples)) {
    const bytes = Buffer.alloc(words.length * 4);
    words.forEach((word, i) => bytes.writeUInt32LE(word, i * 4));
    writeFileSync(new URL(`${recipe}-${label}.bin`, output), bytes);
    console.log(`${recipe} ${label}: ${words.length} mots`);
  }
}
// Bundle the fixture for Cargo, whose build closure is restricted to the crate.
const sequence = ['1', '10', '60', '300', 'pause', 'reset', 'switch', 'resume'];
const bundled = Buffer.from(JSON.stringify(
  ['bois', 'torche', 'brasier'].map(id => sequence.map(label => fixtures[id][label])),
));
writeFileSync(new URL('../../../../crates/flame-core/assets/approx-fixture.json', import.meta.url), bundled);
