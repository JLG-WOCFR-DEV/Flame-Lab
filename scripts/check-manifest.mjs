#!/usr/bin/env node
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkManifest, integrityOptions } from './lib/integrity.mjs';

try {
  const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const { root, scope } = integrityOptions(process.argv.slice(2), projectRoot);
  const { fileCount, failures } = await checkManifest(root, scope);
  if (failures.length > 0) {
    throw new Error(`${scope}: ${failures.length} failure(s):\n${failures.slice(0, 30).map((failure) => `  - ${failure}`).join('\n')}`
      + (failures.length > 30 ? '\n  … see the manifest for remaining entries.' : '')
      + '\nReview changes before regenerating the manifest. CI must only verify it.');
  }
  console.log(`[integrity:check] ${scope}: ${fileCount} files verified; no missing or extra files in scope.`);
} catch (error) {
  console.error(`[integrity:check] ${error.message}`);
  process.exitCode = 1;
}
