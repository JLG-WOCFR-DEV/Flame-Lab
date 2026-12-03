// Instrument the existing CPU suite without modifying the production TS module.
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const quality = new URL('../../../src/core/quality.ts', import.meta.url).href;
const names = ['advance', 'resetQualityTiming', 'rearmQualityRetries', 'withOctaveCeiling'];
const segments = [];
let previous;
let current;
let nested = false;

globalThis.captureQuality = (operation, implementation, state, ...args) => {
  if (nested) return implementation(state, ...args);
  nested = true;
  try {
    const next = implementation(state, ...args);
    const policy = operation === 'advance' ? args[1] : null;
    if (previous !== state) {
      current = {
        source: new Error().stack.split('\n').filter(line => line.includes('test-core-quality.mjs')).slice(0, 3)
          .map(line => line.trim().replaceAll(fileURLToPath(new URL('../../../', import.meta.url)), '')),
        initial: state,
        operations: [],
        decisions: [],
        frames: 0,
      };
      segments.push(current);
    }
    const value = Number.isFinite(args[0]) ? args[0] : null;
    const run = current.operations.at(-1);
    if (run?.[0] === operation && Object.is(run[1], value) && run[3] === policy) run[2]++;
    else current.operations.push([operation, value, 1, policy]);
    if (operation === 'advance' && next.lastChangeMs !== state.lastChangeMs) {
      const probe = next.lastDirection > 0 && (
        (state.failed && Object.keys(state.failed).every(key => next[key] === state.failed[key]))
        || (state.octaveFailures >= 3 && next.detailOctaves > state.detailOctaves));
      const { raySteps, renderScale, pressureCycles, maxSubsteps, detailOctaves, suggestedTier } = next;
      current.decisions.push([current.frames, next.lastDirection < 0 ? 'lower' : probe ? 'probe' : 'raise',
        { raySteps, renderScale, pressureCycles, maxSubsteps, detailOctaves }, suggestedTier]);
    }
    current.frames++;
    previous = next;
    return next;
  } finally {
    nested = false;
  }
};

registerHooks({
  load(url, context, next) {
    if (url !== quality) return next(url, context);
    let source = readFileSync(new URL(url), 'utf8');
    for (const name of names) {
      const exported = name === 'advance' ? '' : 'export ';
      source = source.replace(`${exported}function ${name}(`, `function traced_${name}(`);
      source += `\n${exported}function ${name}(state, ...args) {
        return globalThis.captureQuality('${name}', traced_${name}, state, ...args);
      }\n`;
    }
    return { format: 'module-typescript', source, shortCircuit: true };
  },
});

const log = console.log;
console.log = (...args) => console.error(...args);
try {
  await import('../../../scripts/test-core-quality.mjs');
} finally {
  console.log = log;
}
process.stdout.write(JSON.stringify(segments) + '\n');
