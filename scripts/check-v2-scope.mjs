#!/usr/bin/env node
/** C34 closure: literal imports (including types), import(), Worker URLs,
 * CSS, HTML, npm commands and indirect script helpers; glTF URIs are followed.
 * Build/typecheck independently validate module resolution. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const reportPath = resolve(root, 'docs/refonte/journal/C34-closure.json');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const entries = ['index.html', 'core.html', 'next.html', 'flamme2d.html', 'palette.html'];
const compilerSupport = ['src/vite-env.d.ts', 'src/build-identity.d.ts', 'src/shared/version.ts',
  'scripts/build-provenance/vite-plugin.d.mts', 'scripts/rust/wasm-plugin.d.mts', 'src/core/wasm/binding.d.ts'];
const file = (path) => existsSync(path) && statSync(path).isFile();
function files(directory) {
  return readdirSync(resolve(root, directory), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(`${directory}/${e.name}`) : [`${directory}/${e.name}`]).sort();
}
function resolveLocal(specifier, owner, strict) {
  const spec = specifier.split(/[?#]/)[0];
  const base = resolve(spec.startsWith('/') ? root : dirname(owner), spec.replace(/^\//, ''));
  assert.ok(!relative(root, base).startsWith('..'), `Import hors dépôt : ${owner}: ${spec}`);
  const target = [base, ...['.ts', '.tsx', '.js', '.mjs', '/index.ts', '/index.tsx'].map((e) => base + e)].find(file);
  assert.ok(target || !strict, `Import absent : ${relative(root, owner)} → ${specifier}`);
  return target;
}
function closure(roots, { tooling = false } = {}) {
  const seen = new Set(), publicFiles = new Set(), packages = new Set();
  function publicAsset(path) {
    if (publicFiles.has(path)) return;
    assert.ok(path.startsWith('public/') && file(resolve(root, path)), `Ressource publique absente : ${path}`);
    publicFiles.add(path);
    if (path.endsWith('.gltf')) {
      const asset = JSON.parse(readFileSync(resolve(root, path), 'utf8'));
      for (const entry of [...(asset.buffers ?? []), ...(asset.images ?? [])]) {
        if (entry.uri && !entry.uri.startsWith('data:')) {
          assert.ok(!/^[a-z]+:/i.test(entry.uri), `Asset externe non inventorié : ${entry.uri}`);
          publicAsset(relative(root, resolve(root, dirname(path), entry.uri)));
        }
      }
    }
  }
  function imported(spec, owner) {
    if (/^(?:node:|virtual:|data:|https?:)/.test(spec)) return;
    if (spec.startsWith('.') || spec.startsWith('/')) {
      const target = resolveLocal(spec, owner, !tooling);
      if (target) visit(target);
    } else packages.add(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]);
  }
  function visit(path) {
    path = resolve(root, path);
    if (seen.has(path)) return;
    assert.ok(file(path), `Entrée absente : ${relative(root, path)}`);
    seen.add(path);
    const source = readFileSync(path, 'utf8');
    if (/\.[cm]?[jt]sx?$/.test(path)) {
      for (const m of source.matchAll(/(?:\b(?:import|export)\s+(?:[^;'"`]*?\s+from\s*)?|\bimport\s*\(\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g)) imported(m[1], path);
      for (const m of source.matchAll(/new URL\(\s*['"]([^'"]+)['"]/g)) {
        if (m[1].startsWith('.') && /\.[a-z]+(?:[?#].*)?$/.test(m[1])) {
          const target = resolveLocal(m[1], path, !tooling);
          if (target) visit(target);
        }
      }
    }
    if (path.endsWith('.html')) for (const m of source.matchAll(/(?:src|href)=["']([^"']+)["']/g)) {
      if (/\.(?:ts|tsx|css|js)$/.test(m[1])) imported(m[1], path);
    }
    if (path.endsWith('.css')) for (const m of source.matchAll(/(?:url\(|@import\s+)['"]?([^)'"\s;]+)['"]?\)?/g)) {
      if (m[1].startsWith('.')) imported(m[1], path);
    }
    for (const m of source.matchAll(/["'`](\/[^"'`\s]+)["'`]/g)) {
      if (file(resolve(root, 'public', m[1].slice(1)))) publicAsset(`public${m[1]}`);
      else if (/\.(?:gltf|glb|png|webp|jpg|svg|woff2?)$/.test(m[1]) && !tooling) throw new Error(`Ressource publique absente : ${m[1]}`);
    }
    if (tooling) {
      // Launch commands and readFile fixtures, including template strings.
      // Existing repository paths only; synthetic test fixtures are not roots.
      for (const m of source.matchAll(/\b(?:scripts|src)\/[\w./-]+\.(?:mjs|cjs|ts|tsx|js|css|py)\b/g)) {
        if (file(resolve(root, m[0]))) visit(m[0]);
      }
    }
  }
  for (const path of roots) visit(path);
  if (seen.has(resolve(root, 'src/app/preparationPreview.ts'))) {
    const preview = readFileSync(resolve(root, 'src/app/preparationPreview.ts'), 'utf8');
    assert.ok(preview.includes('effect-library/${atlas}-atlas.webp'), 'Template des aperçus modifié : adapter le parcours');
    const table = preview.match(/export const PREVIEW_ATLAS[^=]*= \{([\s\S]*?)\};/)?.[1];
    assert.ok(table, 'Table des aperçus littérale requise');
    const names = [...table.matchAll(/\w+:\s*'([a-z-]+)'/g)].map((m) => m[1]);
    const scenes = preview.match(/export const PREVIEW_SCENE_ATLAS = \{([\s\S]*?)\};/)?.[1];
    assert.ok(scenes, 'Table des aperçus de scènes littérale requise');
    const sceneNames = [...scenes.matchAll(/atlas:\s*'([a-z-]+)'/g)].map((m) => m[1]);
    for (const name of new Set([...names, ...sceneNames])) publicAsset(`public/effect-library/${name}-atlas.webp`);
  }
  return { files: [...seen].map((p) => relative(root, p)).sort(), public: [...publicFiles].sort(), packages: [...packages].sort() };
}
const runtime = closure(entries);
const commandRoots = new Set();
for (const [name, command] of Object.entries(pkg.scripts)) {
  for (const m of command.matchAll(/npm run ([\w:-]+)/g)) assert.ok(pkg.scripts[m[1]], `${name} appelle un script absent : ${m[1]}`);
  for (const m of command.matchAll(/scripts\/[\w./-]+\.(?:mjs|cjs|js)/g)) commandRoots.add(m[0]);
}
const electron = closure(files('electron'));
// Native checks invoke these TypeScript oracles directly through Node.
const tooling = closure([
  ...commandRoots,
  'vite.config.ts',
  'scripts/refonte/c144e-trace.mjs',
  'scripts/refonte/c145-settings.mjs',
  'scripts/refonte/c145c-trace.mjs',
  // C249: bench run by hand (journal C249); no npm command, their number is capped (ROADMAP, rule 8).
  'scripts/refonte/c249-lois.mjs',
], { tooling: true });
// C40: the native workspace has its own closed inventory; S2 shells stay excluded.
const nativeRoots = ['crates/flame-core', 'crates/flame-bench', 'crates/flame-wasm'];
const native = ['Cargo.toml', 'Cargo.lock', ...nativeRoots.flatMap(files)].sort();
for (const path of native.filter(p => p.endsWith('.rs'))) {
  const source = readFileSync(resolve(root, path), 'utf8');
  for (const match of source.matchAll(/include_(?:str|bytes)!\(\s*"([^"]+)"\s*\)/g)) {
    const target = relative(root, resolve(root, dirname(path), match[1]));
    assert.ok(native.includes(target), `Ressource Rust hors fermeture : ${path} → ${target}`);
  }
}
const report = {
  method: 'flame-core-v2-literal-import-closure-v1', entries, native,
  runtime: runtime.files, compilerSupport, electron: electron.files,
  npmScripts: Object.keys(pkg.scripts).sort(), scriptRoots: [...commandRoots].sort(),
  scripts: tooling.files.filter((p) => p.startsWith('scripts/')),
  public: runtime.public, runtimePackages: runtime.packages,
};
if (process.argv.includes('--write')) writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
else assert.deepEqual(JSON.parse(readFileSync(reportPath, 'utf8')), report, 'Fermeture modifiée : examiner puis régénérer avec --write');
const allowedSource = new Set([...runtime.files, ...tooling.files, ...compilerSupport]);
for (const path of files('src').filter((p) => !p.endsWith('.md'))) assert.ok(allowedSource.has(path), `Module hors fermeture : ${path}`);
for (const path of files('scripts')) assert.ok(report.scripts.includes(path) || compilerSupport.includes(path), `Script hors fermeture : ${path}`);
for (const path of files('public')) assert.ok(runtime.public.includes(path), `Asset hors fermeture : ${path}`);
for (const dependency of Object.keys(pkg.dependencies)) assert.ok(runtime.packages.includes(dependency), `Dépendance runtime inutilisée : ${dependency}`);
assert.ok(!existsSync(resolve(root, 'legacy.html')), 'Entrée legacy encore présente');
console.log(`[scope:check] ${runtime.files.length} fichiers runtime, ${report.scripts.length} scripts, ${runtime.public.length} ressources publiques ; fermeture v2 vérifiée.`);
