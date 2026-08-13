#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const upstreamDir = join(rootDir, 'references', 'upstream', 'threejs-r185');

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function gitBlobSha1(buffer) {
  const prefix = Buffer.from(`blob ${buffer.byteLength}\0`, 'utf8');
  return createHash('sha1').update(prefix).update(buffer).digest('hex');
}

async function main() {
  const lock = JSON.parse(await readFile(join(upstreamDir, 'source.lock.json'), 'utf8'));
  const notices = await readFile(join(rootDir, 'THIRD_PARTY_NOTICES.md'), 'utf8');
  const provenance = await readFile(join(upstreamDir, 'PROVENANCE.md'), 'utf8');
  const delta = await readFile(join(upstreamDir, 'UPSTREAM_DELTA.md'), 'utf8');
  const engine = await readFile(join(rootDir, 'src', 'volume', 'VolumeFireEngine.ts'), 'utf8');
  const licensePath = join(upstreamDir, 'LICENSE.threejs');
  const license = await readFile(licensePath);

  const requiredValues = [
    lock.project,
    lock.repository,
    lock.tag,
    lock.commit,
    lock.license,
    ...lock.files.map((file) => file.path),
    ...lock.files.map((file) => file.gitBlobSha1),
    'src/volume/VolumeFireEngine.ts',
    'references/upstream/threejs-r185/LICENSE.threejs',
  ];
  for (const value of requiredValues) {
    assert(notices.includes(value), `THIRD_PARTY_NOTICES.md ne contient pas : ${value}`);
  }

  const licenseLock = lock.files.find((file) => file.path === 'LICENSE');
  assert(licenseLock, 'Entrée LICENSE absente du lock');
  assert(gitBlobSha1(license) === licenseLock.gitBlobSha1, 'La copie locale de la licence Three.js ne correspond pas au Git blob verrouillé');
  assert(notices.includes('Copyright © 2010-2026 three.js authors'), 'Copyright Three.js absent des notices');

  const sourceLock = lock.files.find((file) => file.path === 'examples/webgpu_volume_fire.html');
  assert(sourceLock, 'Entrée source de l’exemple absente du lock');
  for (const document of [notices, provenance, engine]) {
    assert(document.includes(sourceLock.gitBlobSha1), 'Hash de provenance de l’exemple absent');
  }
  assert(/adaptation|dérivé|derived/i.test(notices), 'Les notices doivent déclarer le code dérivé');
  assert(delta.includes('reset sans reconstruction'), 'UPSTREAM_DELTA doit décrire les modifications locales');

  const sourceDir = join(upstreamDir, 'source');
  const manifestPath = join(upstreamDir, 'FETCHED_MANIFEST.json');
  if (await exists(sourceDir) && await exists(manifestPath)) {
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    for (const file of manifest.files ?? []) {
      assert(notices.includes(file.sha256), `SHA-256 fetched absent des notices : ${file.sha256}`);
    }
  } else {
    assert(
      /snapshot HTML upstream complet n’est pas embarqué|source snapshot not embedded/i.test(notices),
      'Les notices doivent expliquer l’absence du snapshot source complet',
    );
  }

  console.log('[notices:check] licence, lock, provenance, code dérivé et statut du snapshot Three.js vérifiés.');
}

main().catch((error) => {
  console.error(`[notices:check] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
