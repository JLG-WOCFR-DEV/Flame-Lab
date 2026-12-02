// Records Math.hypot(x, y, z) from V8 as raw float64 bits for the Rust port
// (crates/flame-core/tests/scene_v1_corpus.rs, js_hypot_matches_v8).
import { readFileSync, writeFileSync } from 'node:fs';

const view = new DataView(new ArrayBuffer(8));
const hex = (x) => { view.setFloat64(0, x); return view.getBigUint64(0).toString(16).padStart(16, '0'); };
let seed = 0x1c143;
const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
const cases = [
  [3.0151134457776357e-7, 3.0151134457776357e-7, 9.045340337332907e-7],
  [1.3018891098082386e-7, 9.11322376865767e-7, 3.905667329424716e-7],
  [0, 0, 0], [-0, 0, 1e-6], [1, 1, 1], [50, 0, 0], [3, 4, 12],
];
for (let i = 0; i < 4000; i++) {
  const scale = 10 ** (-9 + 12 * random());
  cases.push([0, 1, 2].map(() => (random() * 2 - 1) * scale * (random() < 0.1 ? 1e-3 : 1)));
}
const out = cases.map((v) => [...v.map(hex), hex(Math.hypot(...v))]);
const file = new URL('./c143-hypot.json', import.meta.url);
const text = JSON.stringify(out) + '\n';
if (process.argv.includes('--write')) {
  writeFileSync(file, text);
  console.log(`[C143] ${out.length} normes Math.hypot enregistrées.`);
} else {
  // Same generator, same engine: a mismatch means Node's Math.hypot or the record changed.
  if (readFileSync(file, 'utf8') !== text) throw new Error('[C143] c143-hypot.json ne correspond plus à Math.hypot de ce Node ; régénérer avec --write après examen.');
  console.log(`[C143] ${out.length} normes Math.hypot conformes à l’enregistrement.`);
}
