/** C43: inventory emitted static JS imports with V8's module parser. */
import assert from 'node:assert/strict';
import { SourceTextModule } from 'node:vm';
import { readFile, readdir, mkdir, writeFile, cp } from 'node:fs/promises';
import { dirname, join, posix } from 'node:path';
import { gzipSync } from 'node:zlib';

const label = process.argv[2];
assert.ok(['before', 'after'].includes(label), 'Usage: engine-bundle.mjs before|after');
const out = `artifacts/refonte/C43/bundle-${label}`;
await mkdir(out, { recursive: true });
await cp('dist', join(out, 'dist'), { recursive: true });
const inventory = [];
for (const name of await readdir('dist/assets')) {
  if (!/\.(js|wasm)$/.test(name)) continue;
  const file = `assets/${name}`, data = await readFile(join('dist', file));
  const imports = [];
  if (name.endsWith('.js')) {
    const module = new SourceTextModule(data.toString());
    for (const specifier of module.dependencySpecifiers) {
      assert.ok(specifier.startsWith('.'), `Unexpected external import: ${specifier}`);
      imports.push(posix.normalize(posix.join(dirname(file), specifier)));
    }
  }
  inventory.push({ file, bytes: data.length, gzipBytes: gzipSync(data).length, imports });
}
const chunks = new Map(inventory.map(item => [item.file, item]));
function closure(roots) {
  const seen = new Set();
  function visit(file) {
    if (seen.has(file)) return;
    seen.add(file);
    assert.ok(chunks.has(file), `Missing emitted import: ${file}`);
    for (const dependency of chunks.get(file).imports) visit(dependency);
  }
  roots.forEach(visit);
  const files = [...seen].sort();
  return { files, bytes: files.reduce((sum, file) => sum + chunks.get(file).bytes, 0),
    gzipBytes: files.reduce((sum, file) => sum + chunks.get(file).gzipBytes, 0) };
}
const find = name => inventory.find(item => item.file.startsWith(`assets/${name}-`))?.file;
const roots = [find('index'), find('mountStudio')];
assert.ok(roots.every(Boolean));
const startup = closure(roots);
const tslReady = closure([...roots, ...[find('engine-tsl') ?? find('FlameCore')].filter(Boolean)]);
const wasm = inventory.filter(item => /WasmFlameEngine|flame_wasm/.test(item.file));
assert.ok(!tslReady.files.some(file => /WasmFlameEngine|flame_wasm/.test(file)), 'TSL imports the wasm binding');
const report = { label, inventory, startup, tslReady, wasm };
await writeFile(join(out, 'inventory.json'), JSON.stringify(report, null, 2));
if (label === 'after') {
  const before = JSON.parse(await readFile('artifacts/refonte/C43/bundle-before/inventory.json'));
  assert.ok(startup.bytes <= before.startup.bytes, 'Initial entry + mount static graph grew');
  report.comparison = { startupDelta: startup.bytes - before.startup.bytes, tslReadyDelta: tslReady.bytes - before.tslReady.bytes };
  await writeFile(join(out, 'comparison.json'), JSON.stringify(report.comparison, null, 2));
}
console.log(JSON.stringify({ label, startup, tslReady, wasm, comparison: report.comparison }, null, 2));
