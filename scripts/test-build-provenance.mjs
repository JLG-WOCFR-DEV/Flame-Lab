#!/usr/bin/env node
import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { build, resolveConfig } from 'vite';
import {
  BUILD_MANIFEST_FILE, assertRendererBuildIdentity, assertReportBuildProvenance,
  attestBuild, buildRecipe, createBuildIdentity, fingerprintBuildOutputs,
  verifyBuildManifest,
} from './build-provenance/identity.mjs';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fixtureRoot = await mkdtemp(join(tmpdir(), 'flame-lab-provenance-test-'));
try {
  for (const directory of ['src', 'electron', 'public', 'scripts/build-provenance']) {
    await mkdir(join(fixtureRoot, directory), { recursive: true });
    await writeFile(join(fixtureRoot, directory, 'fixture.txt'), 'fixture\n');
  }
  for (const name of ['package.json', 'package-lock.json', 'tsconfig.json']) {
    await writeFile(join(fixtureRoot, name), '{}');
  }
  await writeFile(join(fixtureRoot, 'vite.config.ts'), '// fixture config identity\n');
  await writeFile(join(fixtureRoot, 'scripts/shader-text-imports.mjs'), '// fixture shader loader\n');
  for (const entry of ['index.html', 'legacy.html', 'core.html', 'next.html']) {
    await writeFile(join(fixtureRoot, entry), '<script type="module" src="/src/main.js"></script>');
  }
  await writeFile(join(fixtureRoot, 'src/main.js'),
    'import identity from "virtual:flame-lab-build-identity"; globalThis.fixture = identity;');
  const options = {
    configFile: join(projectRoot, 'vite.config.ts'),
    root: fixtureRoot,
    base: './',
    logLevel: 'silent',
    build: { modulePreload: { polyfill: false } },
  };
  await build(options);
  assert.equal(
    await access(join(fixtureRoot, 'dist/flame-lab-build.json')).then(() => true, () => false),
    true,
    'Le build doit produire une identité vérifiable, pas seulement des sources hashées après coup.',
  );
  const outDir = join(fixtureRoot, 'dist');
  const recipe = buildRecipe(await resolveConfig(options, 'build', 'production', 'production'));
  const verify = () => verifyBuildManifest(fixtureRoot, outDir, recipe);
  const manifest = await verify();
  assert.deepEqual(recipe.entries, ['core.html', 'index.html', 'legacy.html', 'next.html']);
  for (const entry of [...recipe.entries, 'scripts/shader-text-imports.mjs']) {
    assert.ok(manifest.source.targets.includes(entry));
    if (entry.endsWith('.html')) assert.ok(manifest.outputs.files.some((file) => file.path === entry));
    const path = join(fixtureRoot, entry);
    const original = await readFile(path, 'utf8');
    await writeFile(path, original + '\n<!-- changed entry -->');
    await assert.rejects(verify, /Sources différentes du build/);
    await writeFile(path, original);
  }
  const manifestPath = join(outDir, BUILD_MANIFEST_FILE);
  const originalManifest = await readFile(manifestPath, 'utf8');
  const mainChunk = manifest.outputs.files.find((file) => file.path.endsWith('.js'));
  assert.ok(mainChunk);
  const mainPath = join(outDir, mainChunk.path);
  const originalChunk = await readFile(mainPath, 'utf8');
  const sandbox = {};
  runInNewContext(originalChunk, sandbox);
  assertRendererBuildIdentity(manifest.identity, sandbox.fixture);
  assert.throws(() => assertRendererBuildIdentity(manifest.identity, null), /renderer absente/);
  assert.throws(() => assertRendererBuildIdentity(manifest.identity, {
    ...manifest.identity, buildId: 'f'.repeat(64),
  }), /renderer différente/);

  // The real writer/verifier seam: same emitted bytes, changed source, no rebuild.
  const sourcePath = join(fixtureRoot, 'src/main.js');
  const originalSource = await readFile(sourcePath, 'utf8');
  await writeFile(sourcePath, `${originalSource}\n// user edit without rebuild`);
  await assert.rejects(verify, /Sources différentes du build/);
  await writeFile(sourcePath, originalSource);
  await verify();

  await writeFile(mainPath, `${originalChunk}\n// altered dist`);
  await assert.rejects(verify, /Fichiers dist différents/);
  await writeFile(mainPath, originalChunk);
  await writeFile(join(outDir, 'unexpected.js'), '// extra output');
  await assert.rejects(verify, /Fichiers dist différents/);
  await rm(join(outDir, 'unexpected.js'));

  for (const [key, value] of [
    ['entries', ['index.html']], ['base', '/'], ['mode', 'development'], ['tools', { node: 'other', vite: 'other' }],
    ['flags', { interactiveMaterialsEnabled: !recipe.flags.interactiveMaterialsEnabled }],
  ]) {
    await assert.rejects(() => verifyBuildManifest(fixtureRoot, outDir, {
      ...recipe, [key]: value,
    }), /Options de build différentes/);
  }
  for (const mutate of [
    (value) => { value.schemaVersion = 99; },
    (value) => { value.identity.buildId = 'f'.repeat(64); },
    (value) => { value.outputs.files[0].path = '../escape.js'; },
    (value) => { value.outputs.files.push(value.outputs.files[0]); },
  ]) {
    const corrupt = structuredClone(manifest);
    mutate(corrupt);
    await writeFile(manifestPath, JSON.stringify(corrupt));
    await assert.rejects(verify);
  }
  await writeFile(manifestPath, originalManifest);
  assert.deepEqual(await fingerprintBuildOutputs(outDir), manifest.outputs,
    'Le manifeste est exclu de son propre hash.');
  await rm(manifestPath);
  await assert.rejects(verify, /Manifeste de build absent/);
  await writeFile(manifestPath, originalManifest);
  await symlink(sourcePath, join(outDir, 'linked.js'));
  await assert.rejects(verify, /Lien symbolique non attestable/);
  await rm(join(outDir, 'linked.js'));

  const source = { runtime: manifest.source, build: attestBuild(manifest, sandbox.fixture) };
  assert.equal(typeof assertReportBuildProvenance(source), 'string');
  assert.throws(() => assertReportBuildProvenance({ runtime: manifest.source }), /sans provenance/);
  assert.throws(() => assertReportBuildProvenance({
    ...source, build: { ...source.build, renderer: null },
  }), /renderer absente/);
  const otherIdentity = createBuildIdentity(manifest.source, manifest.recipe);
  assert.notEqual(otherIdentity.buildId, manifest.identity.buildId,
    'Un ancien renderer ne doit pas attester un second build aux mêmes entrées.');

  // Resolve the real Vite environment, rather than only editing the manifest fixture.
  const previousFlag = process.env.VITE_INTERACTIVE_MATERIALS;
  try {
    process.env.VITE_INTERACTIVE_MATERIALS = '0';
    await build(options);
    const disabledRecipe = buildRecipe(await resolveConfig(options, 'build', 'production', 'production'));
    assert.equal(disabledRecipe.flags.interactiveMaterialsEnabled, false);
    await verifyBuildManifest(fixtureRoot, outDir, disabledRecipe);
    process.env.VITE_INTERACTIVE_MATERIALS = '1';
    const enabledRecipe = buildRecipe(await resolveConfig(options, 'build', 'production', 'production'));
    await assert.rejects(() => verifyBuildManifest(fixtureRoot, outDir, enabledRecipe), /Options de build différentes/);
  } finally {
    if (previousFlag === undefined) delete process.env.VITE_INTERACTIVE_MATERIALS;
    else process.env.VITE_INTERACTIVE_MATERIALS = previousFlag;
  }

  // Real Vite failure during compilation must not create a usable success manifest.
  await assert.rejects(() => build({
    ...options,
    plugins: [{
      name: 'provenance-test-mutate-source-during-build',
      async transform(code, id) {
        if (id.endsWith('/src/main.js')) await writeFile(sourcePath, `${code}\n// concurrent edit`);
        return null;
      },
    }],
  }), /Sources modifiées pendant le build/);
  await assert.rejects(verify);
  await writeFile(sourcePath, originalSource);
  await build(options);
  const rebuilt = await verify();
  assert.notEqual(rebuilt.identity.buildId, manifest.identity.buildId);
  assert.throws(() => assertRendererBuildIdentity(rebuilt.identity, sandbox.fixture), /renderer différente/);
  console.log('[build-provenance:behavior] vrai build Vite, source périmée, options, corruption, sortie ajoutée, manifeste absent, symlink, renderer absent/périmé et mutation pendant compilation vérifiés.');
} finally {
  await rm(fixtureRoot, { recursive: true, force: true });
}
