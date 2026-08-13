#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const auditPath = resolve(rootDir, 'docs/STATIC_CODE_AUDIT.md');
const audit = await readFile(auditPath, 'utf8');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const entries = [...audit.matchAll(/^\| `([^`]+)` \| `([a-f0-9]{64})` \|$/gm)];
assert(entries.length >= 10, `Expected at least 10 source hash entries, found ${entries.length}`);

for (const [, relativePath, expected] of entries) {
  const content = await readFile(resolve(rootDir, relativePath));
  const actual = createHash('sha256').update(content).digest('hex');
  assert(actual === expected, `Static audit drift for ${relativePath}: expected ${expected}, got ${actual}`);
}

const requiredObservations = Array.from({ length: 14 }, (_, index) => `AUD-${String(index + 1).padStart(3, '0')}`);
for (const id of requiredObservations) {
  assert(audit.includes(id), `Static audit missing observation ${id}`);
}

console.log(`[audit:check] ${entries.length} source hashes and ${requiredObservations.length} observations verified.`);
