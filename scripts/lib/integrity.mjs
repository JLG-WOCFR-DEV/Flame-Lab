import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, lstatSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const MANIFEST_NAME = 'MANIFEST.sha256';

// Root-relative policy, independent of Git availability and personal ignore files.
const SOURCE_OUTPUT_ROOTS = new Set([
  '.git', 'node_modules', 'dist', 'release-electron', '.vite', '.shader-build',
  'coverage', 'artifacts', 'output', 'target', '.playwright-cli', '.impeccable',
]);

function excluded(path, scope) {
  if (path === MANIFEST_NAME) return true;
  if (scope === 'package') return false;
  const parts = path.split('/');
  if (parts.includes('target') || parts.includes('.nsh') || SOURCE_OUTPUT_ROOTS.has(parts[0])) return true;
  if (parts[0] === 'validation-artifacts' && parts.length > 1) {
    return path !== 'validation-artifacts/README.md';
  }
  return parts.at(-1) === '.DS_Store' || path.endsWith('.log') || path.endsWith('.tsbuildinfo')
    || /^references\/upstream\/threejs-r185\/\.source\.tmp-/.test(path);
}

function assertPath(path) {
  if (!path || /[\\:\x00-\x1f\x7f]/.test(path)
    || path.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new Error(`Invalid manifest path: ${JSON.stringify(path)}`);
  }
}

function regularFile(path) {
  const info = lstatSync(path);
  if (!info.isFile() || info.isSymbolicLink()) {
    throw new Error(`Expected a regular file, no symbolic links: ${path}`);
  }
}

export function sourceFiles(root, scope = 'source') {
  if (!['source', 'package'].includes(scope)) throw new Error(`Unknown integrity scope: ${scope}`);
  const rootInfo = lstatSync(root);
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) {
    throw new Error(`Expected a directory, no symbolic links: ${root}`);
  }
  const files = [];
  function walk(directory = '') {
    for (const entry of readdirSync(resolve(root, directory)).sort()) {
      const path = directory ? `${directory}/${entry}` : entry;
      if (excluded(path, scope)) continue;
      assertPath(path);
      const info = lstatSync(resolve(root, path));
      if (info.isSymbolicLink()) throw new Error(`Symbolic link is not supported: ${path}`);
      if (info.isDirectory()) walk(path);
      else if (info.isFile()) files.push(path);
      else throw new Error(`Non-regular entry is not supported: ${path}`);
    }
  }
  walk();
  return files.sort();
}

async function hashFile(path) {
  regularFile(path);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export async function writeManifest(root, scope = 'source') {
  const files = sourceFiles(root, scope);
  if (files.length === 0) throw new Error('Refusing to write an empty manifest.');
  const output = resolve(root, MANIFEST_NAME);
  // A previous manifest must never redirect the write outside this directory.
  try { regularFile(output); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const lines = [];
  for (const path of files) lines.push(`${await hashFile(resolve(root, path))}  ${path}`);
  writeFileSync(output, `${lines.join('\n')}\n`);
  return files.length;
}

export async function checkManifest(root, scope = 'source') {
  const files = new Set(sourceFiles(root, scope));
  const manifest = resolve(root, MANIFEST_NAME);
  regularFile(manifest);
  const lines = readFileSync(manifest, 'utf8').split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  const tracked = scope === 'source' && existsSync(resolve(root, '.git/HEAD'))
    || scope === 'source' && existsSync(resolve(root, '.git')) && lstatSync(resolve(root, '.git')).isFile()
    ? new Set(execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0'))
    : undefined;
  const expected = new Set();
  const failures = [];
  if (lines.length === 0) failures.push('empty manifest');
  for (const [index, line] of lines.entries()) {
    const match = /^([a-f0-9]{64})  (.+)$/.exec(line);
    if (!match) { failures.push(`invalid line ${index + 1}`); continue; }
    const [, hash, path] = match;
    try { assertPath(path); } catch (error) { failures.push(error.message); continue; }
    if (expected.has(path)) { failures.push(`duplicate entry: ${path}`); continue; }
    expected.add(path);
    if (tracked && !tracked.has(path)) failures.push(`not tracked by Git: ${path}`);
    // Only read paths already enumerated inside the scope, without following links.
    if (!files.has(path)) { failures.push(`missing or outside ${scope} scope: ${path}`); continue; }
    if (await hashFile(resolve(root, path)) !== hash) failures.push(`hash mismatch: ${path}`);
  }
  for (const path of files) {
    if (!expected.has(path)) failures.push(`untracked by manifest: ${path}`);
  }
  return { fileCount: files.size, failures };
}

export function integrityOptions(args, projectRoot) {
  if (args.length === 0) return { root: projectRoot, scope: 'source' };
  if (args.length !== 2 || args[0] !== '--package' || !args[1] || args[1].startsWith('--')) {
    throw new Error('Usage: [--package <staging-directory>]. Without arguments, verify project sources.');
  }
  const root = resolve(args[1]);
  if (realpathSync(root) === realpathSync(projectRoot)) {
    throw new Error('Package scope requires a separate staging directory; the source manifest is protected.');
  }
  return { root, scope: 'package' };
}
