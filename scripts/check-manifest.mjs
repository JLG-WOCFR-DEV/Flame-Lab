#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = resolve(root, 'MANIFEST.sha256');
const ignoredDirectories = new Set([
  'node_modules',
  'dist',
  '.git',
  '.vite',
  '.shader-build',
  'coverage',
  'artifacts',
]);
const ignoredFiles = new Set(['MANIFEST.sha256', '.DS_Store']);

function walk(directory) {
  const files = [];
  for (const entry of readdirSync(directory).sort()) {
    if (ignoredDirectories.has(entry) || entry.startsWith('.source.tmp-')) continue;
    const absolute = resolve(directory, entry);
    const stat = statSync(absolute);
    if (stat.isDirectory()) files.push(...walk(absolute));
    else {
      const path = relative(root, absolute).replaceAll('\\', '/');
      if (!ignoredFiles.has(path) && !path.endsWith('.log') && !path.endsWith('.tsbuildinfo')) {
        files.push(path);
      }
    }
  }
  return files;
}

if (!existsSync(manifestPath)) {
  console.error('[integrity:check] MANIFEST.sha256 is missing.');
  process.exit(1);
}

const lines = readFileSync(manifestPath, 'utf8').trim().split('\n').filter(Boolean);
const expectedPaths = new Set();
const failures = [];

for (const line of lines) {
  const match = /^([a-f0-9]{64})  (.+)$/.exec(line);
  if (!match) {
    failures.push(`invalid line: ${line}`);
    continue;
  }
  const [, expected, relativePath] = match;
  if (expectedPaths.has(relativePath)) failures.push(`duplicate entry: ${relativePath}`);
  expectedPaths.add(relativePath);
  const absolute = resolve(root, relativePath);
  if (!existsSync(absolute)) {
    failures.push(`missing file: ${relativePath}`);
    continue;
  }
  const actual = createHash('sha256').update(readFileSync(absolute)).digest('hex');
  if (actual !== expected) failures.push(`hash mismatch: ${relativePath}`);
}

const actualPaths = new Set(walk(root));
for (const path of actualPaths) {
  if (!expectedPaths.has(path)) failures.push(`untracked by manifest: ${path}`);
}
for (const path of expectedPaths) {
  if (!actualPaths.has(path)) failures.push(`manifest entry outside current file set: ${path}`);
}

if (failures.length > 0) {
  console.error('[integrity:check] Failures:');
  for (const failure of failures) console.error(`  - ${failure}`);
  console.error('[integrity:check] Run npm run integrity:write after reviewing changes.');
  process.exit(1);
}

console.log(`[integrity:check] ${lines.length} files verified; no extra tracked files.`);
