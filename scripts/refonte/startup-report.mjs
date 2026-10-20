#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const root = resolve(import.meta.dirname, '../../artifacts/refonte/C32');
const reports = [];
for (const variant of process.argv.slice(2).length ? process.argv.slice(2) : ['before', 'after']) {
  const build = JSON.parse(await readFile(resolve(root, variant, 'bundle.json'), 'utf8'));
  const chunks = new Map(build.inventory.map((c) => [c.file, c]));
  const entry = build.inventory.find((c) => c.facade === 'index.html');
  const mount = build.inventory.find((c) => c.modules?.some((m) => m.id === 'src/app/mountStudio.tsx'));
  const closure = new Set();
  function visit(file) { if (closure.has(file)) return; closure.add(file); for (const f of chunks.get(file)?.imports ?? []) visit(f); }
  visit(entry.file); visit(mount.file);
  const modules = [...closure].flatMap((f) => chunks.get(f)?.modules ?? []).map((m) => m.id);
  const categories = { audio: modules.filter((m) => /src\/audio\/|src\/app\/audio\/studioAudio\.ts/.test(m)),
    glb: modules.filter((m) => /GLTFLoader|src\/app\/scenes\/(decor|chimney)\.ts/.test(m)),
    expert: modules.filter((m) => /\/ExpertDrawer\.tsx/.test(m)), photo: modules.filter((m) => /captureStill/.test(m)),
    legacy: modules.filter((m) => /^src\/(volume|simulation|components|hooks|liquids)\//.test(m)),
    interactions: modules.filter((m) => /^src\/interactions\//.test(m)) };
  const html = await readFile(resolve(root, variant, 'dist/index.html'), 'utf8');
  const preload = [...html.matchAll(/rel="modulepreload"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
  const summary = { variant, entry, mount: { file: mount.file, bytes: mount.bytes, gzipBytes: mount.gzipBytes },
    startup: { files: [...closure], bytes: [...closure].reduce((n, f) => n + (chunks.get(f)?.bytes ?? 0), 0),
      gzipBytes: [...closure].reduce((n, f) => n + (chunks.get(f)?.gzipBytes ?? 0), 0), modules, categories },
    htmlModulepreload: preload, dynamicPreload: 'Vite preloads mountStudio and its static imports at import(); optional imports have their own dependency lists.' };
  if (variant !== 'before') {
    for (const key of ['audio', 'glb', 'expert', 'photo', 'interactions']) assert.deepEqual(categories[key], [], `${variant}: ${key} still in startup closure`);
    assert.deepEqual(categories.legacy, ['src/volume/blackbody.ts'], 'Only the existing core LUT may be shared with legacy.');
  }
  reports.push(summary);
  const lines = ['| Morceau JS/CSS | Brut (octets) | Gzip (octets, zlib défaut) |', '| --- | ---: | ---: |',
    ...build.inventory.map((c) => `| ${c.file} | ${c.bytes} | ${c.gzipBytes} |`)];
  await writeFile(resolve(root, variant, 'sizes.md'), lines.join('\n') + '\n');
  await writeFile(resolve(root, variant, 'startup.json'), JSON.stringify(summary, null, 2) + '\n');
}
console.log(reports.map((r) => ({ variant: r.variant, entry: r.entry.bytes, mount: r.mount.bytes,
  startup: r.startup.bytes, gzip: r.startup.gzipBytes, categories: r.startup.categories })));
