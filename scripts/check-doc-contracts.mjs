#!/usr/bin/env node
import assert from 'node:assert/strict';
import { access, readFile, readdir } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const text = (path) => readFile(resolve(root, path), 'utf8');
const json = async (path) => JSON.parse(await text(path));
const exists = async (path) => { try { await access(path); return true; } catch { return false; } };
function requirePhrases(content, phrases, label) {
  for (const phrase of phrases) assert.ok(content.includes(phrase), `${label}: phrase absente « ${phrase} »`);
}
async function markdown(directory) {
  const out = [];
  for (const e of await readdir(resolve(root, directory), { withFileTypes: true })) {
    const path = `${directory}/${e.name}`;
    if (e.isDirectory()) out.push(...await markdown(path));
    else if (path.endsWith('.md')) out.push(path);
  }
  return out;
}
const pkg = await json('package.json');
const status = await json('project-status.json');
assert.equal(pkg.version, '0.7.0-alpha.1');
assert.equal(status.version, pkg.version);
assert.equal(status.schemaVersion, 21, 'Schema project-status conservé');
assert.equal(status.defaultBackend, 'FlameCoreV2');
assert.deepEqual(Object.keys(status.backends), ['FlameCoreV2']);
assert.equal(status.backends.FlameCoreV2.entry, 'index.html');
assert.equal(status.backends.FlameCoreV2.bench, 'core.html');
assert.equal(status.backends.FlameCoreV2.shareAlias, 'next.html');
assert.equal(status.backends.FlameCoreV2.planar2dEntry, 'flamme2d.html');
assert.equal(status.backends.FlameCoreV2.perFrameReadback, false);
assert.equal(status.backends.FlameCoreV2.effects, 'visual');
assert.equal(status.legacyArchive.tag, 'legacy-final');
assert.equal(status.formats.coreSceneDocumentSchema, 2);
assert.equal(Number((await text('src/core/persistence/sceneDocument.ts')).match(/SCENE_DOCUMENT_VERSION = (\d+) as const/)?.[1]), status.formats.coreSceneDocumentSchema);
assert.equal(status.formats.buildManifestSchema, 1);
assert.match(await text('scripts/build-provenance/identity.mjs'), /schemaVersion: 1/);
for (const path of ['README.md', 'START_HERE.md', 'AGENTS.md']) {
  requirePhrases(await text(path), [pkg.version, 'legacy-final', 'visuels', 'Portly'], path);
}
requirePhrases(await text('AGENTS.md'), ['TypeScript strict', 'Quatre storage textures', 'Aucun readback GPU',
  'Aucune ressource GPU dans un state React', 'un seul renderer/device', 'dispose()` idempotent',
  'initialisation annulable', 'validate:project', '5199'], 'AGENTS');
requirePhrases(await text('README.md'), ['core:check', 'app:check', 'desktop:check', 'typecheck', 'validate:project', 'scope:check'], 'README');
requirePhrases(await text('CHANGELOG.md'), ['C34', 'legacy-final'], 'CHANGELOG');
const docs = ['README.md', 'START_HERE.md', 'AGENTS.md', 'CHANGELOG.md', 'THIRD_PARTY_NOTICES.md',
  'CONTRIBUTING.md', 'SECURITY.md', 'docs/README.md', ...await markdown('docs/refonte'),
  ...await markdown('src/core'), ...await markdown('src/app')];
let checked = 0;
const missingEvidence = [];
for (const path of docs) {
  const content = await text(path);
  for (const m of content.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    const raw = m[1].trim().split(/\s+/)[0];
    if (!raw || raw.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(raw)) continue;
    const link = decodeURIComponent(raw.split('#')[0]);
    const target = resolve(root, dirname(path), link);
    const rel = relative(root, target);
    assert.ok(!rel.startsWith('..'), `${path}: lien hors dépôt ${link}`);
    if (/^(artifacts|output)\//.test(rel) && !await exists(target)) {
      missingEvidence.push(`${path}: ${link}`); continue;
    }
    assert.ok(await exists(target), `${path}: lien local absent ${link}`);
    checked++;
  }
}
if (missingEvidence.length) {
  console.warn(`[docs:check] ${missingEvidence.length} preuves locales ignorées absentes (aucune qualification déduite) :`);
  for (const entry of missingEvidence) console.warn(`  - ${entry}`);
}
console.log(`[docs:check] ${docs.length} documents v2, version ${pkg.version}, schémas état 21/scène ${status.formats.coreSceneDocumentSchema}/build 1 et ${checked} liens vérifiés.`);
