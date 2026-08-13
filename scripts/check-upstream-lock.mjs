#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(scriptDir, '..');
const upstreamDir = join(rootDir, 'references', 'upstream', 'threejs-r185');
const lockPath = join(upstreamDir, 'source.lock.json');
const sourceDir = join(upstreamDir, 'source');
const manifestPath = join(upstreamDir, 'FETCHED_MANIFEST.json');
const requireFetched = process.argv.includes('--require-fetched');

function sha1GitBlob(buffer) {
  const prefix = Buffer.from(`blob ${buffer.byteLength}\0`, 'utf8');
  return createHash('sha1').update(prefix).update(buffer).digest('hex');
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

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

async function main() {
  const lock = JSON.parse(await readFile(lockPath, 'utf8'));
  assert(lock.schemaVersion === 1, 'Version du source lock non supportée');
  assert(lock.tag === 'r185', 'Tag Three.js attendu : r185');
  assert(lock.commit === '2431a09f46f34c560bc8e44b33be0e567723d5b9', 'Commit Three.js inattendu');
  assert(Array.isArray(lock.files) && lock.files.length === 2, 'Deux fichiers upstream doivent être verrouillés');

  const licenseEntry = lock.files.find((entry) => entry.path === 'LICENSE');
  const exampleEntry = lock.files.find((entry) => entry.path === 'examples/webgpu_volume_fire.html');
  assert(licenseEntry && exampleEntry, 'Entrées source/licence incomplètes');

  const localLicense = await readFile(join(upstreamDir, 'LICENSE.threejs'));
  assert(sha1GitBlob(localLicense) === licenseEntry.gitBlobSha1, 'Licence locale Three.js non conforme au lock');

  const engine = await readFile(join(rootDir, 'src', 'volume', 'VolumeFireEngine.ts'), 'utf8');
  assert(engine.includes(exampleEntry.gitBlobSha1), 'Le moteur dérivé ne porte pas le hash source verrouillé');

  const sourcePresent = await exists(sourceDir);
  const manifestPresent = await exists(manifestPath);
  if (!sourcePresent || !manifestPresent) {
    if (requireFetched) {
      throw new Error('Le lock et la licence sont valides, mais le snapshot upstream complet est absent. Exécuter npm run upstream:fetch:three-fire avec accès réseau.');
    }
    console.log('[upstream:check] lock, licence et header dérivé valides ; snapshot source complet absent mais optionnel pour ce paquet.');
    return;
  }

  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  assert(manifest.commit === lock.commit, 'Commit du manifeste différent du lock');
  assert(Array.isArray(manifest.files), 'Fichiers du manifeste absents');

  for (const entry of lock.files) {
    const manifestEntry = manifest.files.find((file) => file.sourcePath === entry.path);
    assert(manifestEntry, `Entrée de manifeste absente : ${entry.path}`);
    const buffer = await readFile(join(sourceDir, entry.localName));
    const actualBlob = sha1GitBlob(buffer);
    const actualSha256 = sha256(buffer);
    assert(actualBlob === entry.gitBlobSha1, `${entry.path}: Git blob différent`);
    assert(actualBlob === manifestEntry.gitBlobSha1, `${entry.path}: blob manifeste différent`);
    assert(actualSha256 === manifestEntry.sha256, `${entry.path}: SHA-256 différent`);
    assert(buffer.byteLength === manifestEntry.byteLength, `${entry.path}: taille différente`);
  }

  console.log(`[upstream:check] ${lock.files.length} fichiers upstream verrouillés vérifiés hors ligne.`);
}

main().catch((error) => {
  console.error(`[upstream:check] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
