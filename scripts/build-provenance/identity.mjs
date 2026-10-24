import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { relative, resolve } from 'node:path';
import { version as viteVersion } from 'vite';

export const BUILD_MANIFEST_FILE = 'flame-lab-build.json';
export const BUILD_MANIFEST_METHOD = 'flame-lab-build-manifest-v1';
export const BUILD_IDENTITY_METHOD = 'flame-lab-build-identity-v1';
export const BUILD_ATTESTATION_METHOD = 'flame-lab-local-build-attestation-v1';
export const RUNTIME_FINGERPRINT_TARGETS = Object.freeze([
  'electron', 'index.html', 'legacy.html', 'core.html', 'next.html', 'package-lock.json', 'package.json', 'src',
  'tsconfig.json', 'vite.config.ts', 'public', 'scripts/build-provenance', 'scripts/shader-text-imports.mjs',
]);
const MAX_FILES = 20_000;
const MAX_TOTAL_BYTES = 1024 ** 3;
const MAX_MANIFEST_BYTES = 8 * 1024 ** 2;
const SHA256 = /^[a-f0-9]{64}$/;

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => (
      `${JSON.stringify(key)}:${canonicalJson(value[key])}`
    )).join(',')}}`;
  }
  assert.ok(value !== undefined, 'Valeur indéfinie dans l’identité de build.');
  return JSON.stringify(value);
}

export function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

async function fingerprintFiles(rootDir, targets, excluded = []) {
  const paths = [];
  let totalBytes = 0;
  async function visit(path) {
    const info = await lstat(resolve(rootDir, path));
    assert.ok(!info.isSymbolicLink(), `Lien symbolique non attestable : ${path}`);
    if (info.isDirectory()) {
      for (const entry of (await readdir(resolve(rootDir, path))).sort()) {
        await visit(path ? `${path}/${entry}` : entry);
      }
      return;
    }
    if (excluded.includes(path)) return;
    assert.ok(info.isFile(), `Entrée de build non régulière : ${path}`);
    totalBytes += info.size;
    assert.ok(paths.length < MAX_FILES && totalBytes <= MAX_TOTAL_BYTES,
      'Empreinte de build au-delà des bornes de coût.');
    paths.push(path);
  }
  for (const target of targets) await visit(target);
  const files = [];
  for (const path of paths.sort()) {
    const bytes = await readFile(resolve(rootDir, path));
    files.push({ path, bytes: bytes.byteLength, sha256: sha256(bytes) });
  }
  return {
    algorithm: 'sha256',
    value: sha256(canonicalJson(files)),
    fileCount: files.length,
    files,
  };
}

export async function fingerprintRuntimeSource(rootDir) {
  const { files, ...fingerprint } = await fingerprintFiles(rootDir, RUNTIME_FINGERPRINT_TARGETS);
  void files;
  return { ...fingerprint, method: 'runtime-source-files-sha256-v2', targets: [...RUNTIME_FINGERPRINT_TARGETS] };
}

export function fingerprintBuildOutputs(outDir) {
  return fingerprintFiles(outDir, [''], [BUILD_MANIFEST_FILE]);
}

/** Only public, explicitly supported build options enter the manifest. */
export function buildRecipe(config) {
  const unknownFlags = Object.keys(config.env).filter((key) => (
    key.startsWith('VITE_') && key !== 'VITE_INTERACTIVE_MATERIALS'
  ));
  assert.equal(unknownFlags.length, 0,
    'Flag VITE non déclaré dans le contrat de provenance ; ajouter une règle explicite sans exposer de secret.');
  assert.ok(!config.build.ssr && !config.build.lib && !config.build.watch,
    'La provenance de campagne exige un build client fini, sans SSR/lib/watch.');
  return {
    mode: config.mode,
    base: config.base,
    production: config.isProduction,
    target: config.build.target,
    minify: config.build.minify,
    sourcemap: config.build.sourcemap,
    cssCodeSplit: config.build.cssCodeSplit,
    entries: (typeof config.build.rollupOptions.input === 'string'
      ? [config.build.rollupOptions.input]
      : Object.values(config.build.rollupOptions.input ?? { index: 'index.html' }))
      .map((entry) => {
        const path = relative(config.root, resolve(config.root, entry)).replaceAll('\\', '/');
        assert.ok(path && !path.startsWith('..') && !path.startsWith('/'),
          'Entrée de build hors de la racine Vite.');
        return path;
      }).sort(),
    flags: { interactiveMaterialsEnabled: config.env.VITE_INTERACTIVE_MATERIALS !== '0' },
    tools: { node: process.version, vite: viteVersion },
  };
}

export function createBuildIdentity(source, recipe, buildNonce = randomUUID()) {
  const recipeSha256 = sha256(canonicalJson(recipe));
  assert.match(source.value, SHA256, 'SHA sources invalide.');
  assert.match(buildNonce, /^[a-f0-9-]{36}$/, 'Nonce de build invalide.');
  return {
    method: BUILD_IDENTITY_METHOD,
    sourceSha256: source.value,
    recipeSha256,
    buildNonce,
    buildId: sha256(canonicalJson([BUILD_IDENTITY_METHOD, source.value, recipeSha256, buildNonce])),
  };
}

export function assertRendererBuildIdentity(expected, actual) {
  assert.ok(actual && typeof actual === 'object', 'Identité du renderer absente : rebuild requis.');
  assert.equal(canonicalJson(actual), canonicalJson(expected),
    'Identité du renderer différente du build vérifié.');
}

export async function createBuildManifest(rootDir, outDir, source, recipe, identity) {
  const current = await fingerprintRuntimeSource(rootDir);
  assert.equal(current.value, source.value, 'Sources modifiées pendant le build : résultat refusé.');
  const outputs = await fingerprintBuildOutputs(outDir);
  for (const entry of recipe.entries.filter((path) => path.endsWith('.html'))) {
    assert.ok(outputs.files.some((file) => file.path === entry), `Build sans ${entry}.`);
  }
  return {
    method: BUILD_MANIFEST_METHOD,
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    identity,
    source,
    recipe,
    outputs,
  };
}

export async function verifyBuildManifest(rootDir, outDir, expectedRecipe) {
  const path = resolve(outDir, BUILD_MANIFEST_FILE);
  const size = await lstat(path).catch(() => null);
  assert.ok(size?.isFile() && !size.isSymbolicLink() && size.size <= MAX_MANIFEST_BYTES,
    'Manifeste de build absent ou invalide : lancer npm run desktop:build.');
  const manifest = JSON.parse(await readFile(path, 'utf8'));
  assert.equal(manifest.method, BUILD_MANIFEST_METHOD, 'Méthode de manifeste inconnue.');
  assert.equal(manifest.schemaVersion, 1, 'Version de manifeste inconnue.');
  assert.equal(canonicalJson(manifest.recipe), canonicalJson(expectedRecipe),
    'Options de build différentes (mode/base/flags/outils) : rebuild requis.');
  const source = await fingerprintRuntimeSource(rootDir);
  assert.equal(canonicalJson(manifest.source), canonicalJson(source),
    'Sources différentes du build : rebuild requis.');
  assertRendererBuildIdentity(
    createBuildIdentity(source, expectedRecipe, manifest.identity?.buildNonce), manifest.identity,
  );
  const outputs = await fingerprintBuildOutputs(outDir);
  assert.equal(canonicalJson(manifest.outputs), canonicalJson(outputs),
    'Fichiers dist différents du manifeste : rebuild requis.');
  return manifest;
}

export function attestBuild(manifest, renderer) {
  assertRendererBuildIdentity(manifest.identity, renderer);
  return {
    method: BUILD_ATTESTATION_METHOD,
    identity: manifest.identity,
    recipe: manifest.recipe,
    outputsSha256: manifest.outputs.value,
    outputFileCount: manifest.outputs.fileCount,
    renderer,
    verifiedAt: new Date().toISOString(),
  };
}

/** Consistency check for archived reports, not a signature or a new runtime measurement. */
export function assertReportBuildProvenance(source) {
  const build = source?.build;
  assert.equal(build?.method, BUILD_ATTESTATION_METHOD,
    'Rapport sans provenance de build RV1 ; les rapports v1 restent historiques.');
  assertRendererBuildIdentity(
    createBuildIdentity(source.runtime, build.recipe, build.identity?.buildNonce), build.identity,
  );
  assertRendererBuildIdentity(build.identity, build.renderer);
  assert.match(build.outputsSha256, SHA256, 'SHA sorties absent ou invalide.');
  assert.ok(Number.isSafeInteger(build.outputFileCount) && build.outputFileCount > 0,
    'Compte de fichiers build invalide.');
  return `${build.identity.buildId}:${build.outputsSha256}`;
}

export function resolvedOutputDirectory(config) {
  const outDir = resolve(config.root, config.build.outDir);
  const path = relative(config.root, outDir);
  assert.ok(path && !path.startsWith('..') && !path.startsWith('/'),
    'La provenance exige un outDir enfant du projet.');
  return outDir;
}
