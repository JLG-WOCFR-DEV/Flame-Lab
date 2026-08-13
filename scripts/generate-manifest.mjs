#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = resolve(root, 'MANIFEST.sha256');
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
        files.push(absolute);
      }
    }
  }
  return files;
}

const lines = walk(root)
  .map((file) => {
    const hash = createHash('sha256').update(readFileSync(file)).digest('hex');
    const path = relative(root, file).replaceAll('\\', '/');
    return `${hash}  ${path}`;
  })
  .sort();

writeFileSync(output, `${lines.join('\n')}\n`);
console.log(`[integrity:write] ${lines.length} files recorded in MANIFEST.sha256.`);
