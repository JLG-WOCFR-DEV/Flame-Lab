#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkManifest, integrityOptions, sourceFiles, writeManifest } from './lib/integrity.mjs';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifestName = 'MANIFEST.sha256';
async function fixture(run) {
  const root = await mkdtemp(join(tmpdir(), 'flame-integrity-test-'));
  const put = async (path, contents = 'fixture\n') => {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), contents);
  };
  try {
    await put('src/main.ts');
    await put('validation-artifacts/README.md');
    await put('src/output/real-source.ts');
    await writeManifest(root);
    await run(root, put);
  } finally { await rm(root, { recursive: true, force: true }); }
}

await test('source scope is deterministic and works without Git or installed dependencies', () => fixture(async (root, put) => {
  const first = await readFile(join(root, manifestName), 'utf8');
  for (const path of [
    'release-electron/app.bin', 'validation-artifacts/run.json', '.playwright-cli/trace.yml',
    '.impeccable/audit.md', 'output/shot.png', 'dist/index.html', 'node_modules/package/index.js',
    '.git/config', '.vite/cache', '.shader-build/out.wgsl', 'coverage/report.json', 'artifacts/capture.png', 'target/flame/native/debug/flame-bench',
    'crates/flame-shell-gpui/target/debug/.cargo-lock', 'session.log', 'tsconfig.tsbuildinfo', 'docs/.DS_Store',
    'references/upstream/threejs-r185/.source.tmp-test/download',
  ]) await put(path);
  assert.deepEqual((await checkManifest(root)).failures, []);
  await writeManifest(root);
  assert.equal(await readFile(join(root, manifestName), 'utf8'), first);
  assert.match(first, /src\/output\/real-source.ts/);
  assert.match(first, /validation-artifacts\/README.md/);
}));

for (const path of ['src/main.ts', 'validation-artifacts/README.md', 'src/output/real-source.ts']) {
  await test(`changed source is detected: ${path}`, () => fixture(async (root, put) => {
    await put(path, 'changed\n');
    assert.ok((await checkManifest(root)).failures.includes(`hash mismatch: ${path}`));
  }));
}
await test('deleted and unlisted sources both fail', () => fixture(async (root, put) => {
  await rm(join(root, 'src/main.ts'));
  await put('src/new.ts');
  const { failures } = await checkManifest(root);
  assert.ok(failures.includes('missing or outside source scope: src/main.ts'));
  assert.ok(failures.includes('untracked by manifest: src/new.ts'));
}));

await test('Git rejects an untracked source even with a matching digest', () => fixture(async (root) => {
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: root }).status, 0);
  assert.equal(spawnSync('git', ['add', '.'], { cwd: root }).status, 0);
  assert.equal(spawnSync('git', ['rm', '--cached', 'src/main.ts'], { cwd: root }).status, 0);
  assert.deepEqual((await checkManifest(root)).failures, ['not tracked by Git: src/main.ts']);
}));

await test('malformed, empty and duplicate manifests fail', () => fixture(async (root, put) => {
  const original = await readFile(join(root, manifestName), 'utf8');
  for (const invalid of ['', '\n', `X${original.slice(1)}`, original + original.split('\n')[0] + '\n']) {
    await put(manifestName, invalid);
    assert.ok((await checkManifest(root)).failures.length > 0);
  }
  await put(manifestName, original.replaceAll('\n', '\r\n'));
  assert.deepEqual((await checkManifest(root)).failures, []);
}));

await test('unsafe manifest paths are rejected before opening any target', () => fixture(async (root, put) => {
  for (const path of ['../outside', '/etc/passwd', 'C:/secret', 'C:\\secret', '//host/share',
    'src/../main.ts', './src/main.ts', 'src//main.ts', 'src\\main.ts', 'src/tab\tname', 'src/stream:ads']) {
    await put(manifestName, `${'0'.repeat(64)}  ${path}\n`);
    assert.ok((await checkManifest(root)).failures.some((failure) => failure.startsWith('Invalid manifest path:')), path);
  }
  await put('dist/ignored.txt');
  await put(manifestName, `${'0'.repeat(64)}  dist/ignored.txt\n`);
  assert.ok((await checkManifest(root)).failures.includes('missing or outside source scope: dist/ignored.txt'));
}));

for (const kind of ['file', 'directory', 'cycle', 'manifest']) {
  await test(`symbolic ${kind} links fail without following them`, () => fixture(async (root) => {
    const path = kind === 'manifest' ? manifestName : kind === 'file' ? 'src/main.ts' : 'linked';
    await rm(join(root, path), { force: true });
    const target = kind === 'file' || kind === 'manifest' ? join(root, 'validation-artifacts/README.md')
      : kind === 'directory' ? join(root, 'validation-artifacts') : root;
    await symlink(target,
      join(root, path), kind === 'file' || kind === 'manifest' ? 'file' : 'junction');
    await assert.rejects(checkManifest(root), /symbolic link/i);
    await assert.rejects(writeManifest(root), /symbolic link/i);
  }));
}

await test('a symlink in a parent directory cannot hide behind a valid manifest entry', () => fixture(async (root) => {
  await rm(join(root, 'src/output'), { recursive: true });
  await symlink(join(root, 'validation-artifacts'), join(root, 'src/output'), 'junction');
  await assert.rejects(checkManifest(root), /symbolic link/i);
}));

await test('empty packages and unknown scopes are refused', async () => {
  const root = await mkdtemp(join(tmpdir(), 'flame-empty-package-'));
  try {
    await assert.rejects(writeManifest(root, 'package'), /empty manifest/);
    assert.throws(() => sourceFiles(root, 'typo'), /Unknown integrity scope/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

await test('package scope covers every regular file, including nested manifests and ignored source outputs', () => fixture(async (root, put) => {
  for (const path of ['dist/index.html', 'dist/flame-lab-build.json', 'dist/MANIFEST.sha256',
    'release-electron/app.zip', 'validation-artifacts/run.json', '.hidden', 'build.log']) await put(path);
  await writeManifest(root, 'package');
  assert.deepEqual((await checkManifest(root, 'package')).failures, []);
  await put('release-electron/app.zip', 'corrupted');
  await rm(join(root, 'validation-artifacts/run.json'));
  await put('dist/unexpected.js');
  const { failures } = await checkManifest(root, 'package');
  assert.ok(failures.includes('hash mismatch: release-electron/app.zip'));
  assert.ok(failures.includes('missing or outside package scope: validation-artifacts/run.json'));
  assert.ok(failures.includes('untracked by manifest: dist/unexpected.js'));
}));

await test('CLI uses its source root, requires an explicit package directory, and preserves source manifest', () => fixture(async (root) => {
  for (const path of ['scripts/generate-manifest.mjs', 'scripts/check-manifest.mjs', 'scripts/lib/integrity.mjs']) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await copyFile(join(projectRoot, path), join(root, path));
  }
  const cli = (script, args = []) => spawnSync(process.execPath, [join(root, 'scripts', script), ...args],
    { cwd: tmpdir(), encoding: 'utf8' });
  assert.equal(cli('generate-manifest.mjs').status, 0);
  assert.equal(cli('check-manifest.mjs').status, 0);
  const original = await readFile(join(root, manifestName), 'utf8');
  for (const args of [['--package'], ['--unknown'], ['--package', root], ['--package', root, 'extra']]) {
    assert.equal(cli('generate-manifest.mjs', args).status, 1);
  }
  const alias = join(root, 'artifacts/parent-alias');
  await mkdir(dirname(alias), { recursive: true });
  await symlink(dirname(root), alias, 'junction');
  const aliased = cli('generate-manifest.mjs', ['--package', join(alias, basename(root))]);
  assert.equal(aliased.status, 1);
  assert.match(aliased.stderr, /source manifest is protected/);
  assert.equal(await readFile(join(root, manifestName), 'utf8'), original);
  const staging = join(root, 'artifacts/delivery');
  await mkdir(staging, { recursive: true });
  await writeFile(join(staging, 'app.zip'), 'fixture');
  assert.equal(cli('generate-manifest.mjs', ['--package', staging]).status, 0);
  assert.equal(cli('check-manifest.mjs', ['--package', staging]).status, 0);
  await writeFile(join(staging, 'app.zip'), 'changed');
  assert.equal(cli('check-manifest.mjs', ['--package', staging]).status, 1);
  assert.equal(cli('check-manifest.mjs').status, 0);
  assert.throws(() => integrityOptions(['--package', projectRoot], projectRoot), /source manifest is protected/);
}));
