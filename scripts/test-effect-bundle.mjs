import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseAst } from 'rolldown/parseAst';

const dist = resolve(process.argv[2] ?? 'dist');
const chunks = new Map();
for (const name of await readdir(resolve(dist, 'assets'))) {
  if (!name.endsWith('.js')) continue;
  const path = resolve(dist, 'assets', name);
  const code = await readFile(path, 'utf8');
  const imports = parseAst(code).body.flatMap((node) => (
    ['ImportDeclaration', 'ExportAllDeclaration', 'ExportNamedDeclaration'].includes(node.type) && node.source
      ? [resolve(dirname(path), node.source.value)] : []
  ));
  chunks.set(path, { code, imports });
}
const anchors = ['DecorLoadError', 'ObstacleWorkerError', 'StillCaptureError', 'ScenePersistenceError', 'Opération annulée.'];
const effectChunks = [...chunks].filter(([, chunk]) => anchors.some((anchor) => chunk.code.includes(anchor))).map(([path]) => path);
assert.ok(effectChunks.length >= 3, 'Expected separate decor, Worker, photo and Effect runtime chunks');
for (const anchor of anchors) assert.ok([...chunks.values()].some((chunk) => chunk.code.includes(anchor)), `Missing ${anchor}`);
for (const entry of ['index.html', 'core.html', 'legacy.html']) {
  const html = await readFile(resolve(dist, entry), 'utf8');
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((match) => (
    resolve(dist, match[1].startsWith('/') ? `.${match[1]}` : match[1])
  ));
  assert.ok(scripts.length > 0);
  const visited = new Set();
  const visit = (path) => {
    if (visited.has(path)) return;
    visited.add(path);
    for (const dependency of chunks.get(path)?.imports ?? []) visit(dependency);
  };
  scripts.forEach(visit);
  assert.deepEqual(effectChunks.filter((path) => visited.has(path)), [], `${entry} eagerly loads Effect`);
}
const worker = [...chunks].find(([path]) => /\/obstacle\.worker-[^/]+\.js$/.test(path));
assert.ok(worker && !anchors.some((anchor) => worker[1].code.includes(anchor)), 'The CPU Worker must not contain Effect');
console.log('[effect:bundle:check] Effect/decor/Worker/photo/persistence stay outside static entry graphs; voxelisation Worker stays independent.');
