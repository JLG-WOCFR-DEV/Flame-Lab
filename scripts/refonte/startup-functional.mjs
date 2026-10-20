#!/usr/bin/env node
/** Execute the original app scripts with a C32 cwd, preserving historical artefacts. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { acquireCampaignLock } from './flame-server-guard.mjs';
const root = resolve(import.meta.dirname, '../..');
const directory = resolve(root, 'artifacts/refonte/C32/checks');
const url = process.env.APP_URL ?? 'http://localhost:5232/';
const pkg = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
const release = await acquireCampaignLock('C32 — non-régression fonctionnelle');
await mkdir(directory, { recursive: true });
const expected = await readFile(resolve(root, 'artifacts/refonte/C32/after/dist/index.html'), 'utf8');
assert.equal(await (await fetch(url)).text(), expected, 'L’aperçu doit servir le build final C32.');
const results = [];
try {
  for (const name of ['app:browser', 'app:studio']) {
    // Same script and flags as package.json; only make its path absolute.
    const command = pkg.scripts[name].replace(/scripts\/[\w/-]+\.mjs/g, (path) => JSON.stringify(resolve(root, path)));
    console.log(`[C32] ${name}: ${command}`);
    let log = '';
    const child = spawn(command, { shell: true, cwd: directory,
      env: { ...process.env, APP_URL: url, APP_ARTIFACT_DIR: resolve(directory, 'browser') }, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => { log += data; process.stdout.write(data); });
    const code = await new Promise((done, reject) => { child.once('error', reject); child.once('exit', done); });
    await writeFile(resolve(directory, name.replace(':', '-') + '.log'), log);
    results.push({ name, command, cwd: directory, code });
    assert.equal(code, 0, `${name} failed`);
  }
} finally { await writeFile(resolve(directory, 'results.json'), JSON.stringify(results, null, 2) + '\n'); release(); }
