import { PRESETS } from '../../src/core/presets.ts';
import { createGridSpec } from '../../src/core/sim/gridSpec.ts';
import { showDomain } from '../../src/core/show/score.ts';
import { createSpellSpace, SPELLS } from '../../src/core/spells/grimoire.ts';
import { createSpellBook } from '../../src/core/spells/book.ts';

const recipe = PRESETS.find(({ id }) => id === 'arene');
const domain = showDomain(createGridSpec('M', recipe.worldHeight, recipe.aspect).worldSize);
const space = createSpellSpace(domain, recipe.solids);
const dt = 1 / 60;
const aim = { origin: [0.2, 1.1, 1.7], point: [0.1, 0.45, 0] };
const ids = SPELLS.map(({ id }) => id);
const scenario = (ids, interval) => {
  const book = createSpellBook(space, dt);
  const casts = ids.map((id, i) => ({ frame: i * interval, command: { type: 'castSpell', id, aim } }));
  const replacements = [];
  const samples = [];
  for (let frame = 0; frame <= casts.at(-1).frame + 400; frame++) {
    for (const { command } of casts.filter(cast => cast.frame === frame)) {
      const result = book.cast(command.id, command.aim, frame, 8 - recipe.brushes.length);
      if (!result.ok) throw new Error(result.message);
      replacements.push(result.replaced);
    }
    samples.push({ frame, brushes: structuredClone(book.sample(frame)) });
  }
  return { casts, replacements, samples };
};
const scenarios = [...ids.map(id => scenario([id], 0)), scenario(ids, 12)];
if (process.argv.includes('--permute')) {
  const [a, b] = scenarios.at(-1).casts;
  [a.command.id, b.command.id] = [b.command.id, a.command.id];
}
console.log(JSON.stringify(scenarios));
