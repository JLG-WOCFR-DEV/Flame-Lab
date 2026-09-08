#!/usr/bin/env node
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { integrityOptions, writeManifest } from './lib/integrity.mjs';

try {
  const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const { root, scope } = integrityOptions(process.argv.slice(2), projectRoot);
  const count = await writeManifest(root, scope);
  console.log(`[integrity:write] ${scope}: ${count} files recorded in ${root}/MANIFEST.sha256.`);
} catch (error) {
  console.error(`[integrity:write] ${error.message}`);
  process.exitCode = 1;
}
