/** C43 production wasm startup, using the unmodified C22 capture and detector. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { capture, analyze, initObserver } from '../refonte/first-pixel-campaign.mjs';
import { DETECTOR } from '../refonte/first-pixel-analysis.mjs';
import { acquireCampaignLock, competingFlameServers } from '../refonte/flame-server-guard.mjs';

const root = resolve('.');
const out = `artifacts/refonte/C43/first-pixel-${Date.now()}`;
const presets = ['bois', 'bougie', 'torche', 'brasier', 'lance', 'fumee'];
const rounds = Number(process.env.C43_ROUNDS ?? 3);
assert.ok(Number.isInteger(rounds) && rounds >= 1 && rounds <= 3);
const status = () => JSON.parse(execFileSync('portly', ['status', '--json'], { encoding: 'utf8' }));
const ancestors = new Set();
for (let pid = process.pid; pid > 1 && !ancestors.has(pid);) {
  ancestors.add(pid);
  pid = Number(execFileSync('ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8' }).trim());
}
function inspectServers() {
  const snapshot = status();
  const servers = [...snapshot.projects.flatMap(project => project.servers), ...snapshot.temporaryServers];
  const own = servers.find(server => server.port === 5343 && server.state === 'running');
  assert.ok(own?.healthy && own.directory === root && own.command === 'node scripts/rust/studio-serve.mjs --preview', 'Dedicated production preview required');
  assert.deepEqual(competingFlameServers(servers.filter(server => !ancestors.has(server.pid)), { root, allowedPorts: [5343, 5199] }), []);
  return servers.filter(server => server.state === 'running');
}
async function hashes(directory) {
  const result = {};
  async function walk(path) {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      const file = join(path, entry.name);
      if (entry.isDirectory()) await walk(file);
      else result[file] = createHash('sha256').update(await readFile(file)).digest('hex');
    }
  }
  await walk(directory);
  return result;
}
let release;
while (!release) {
  try { release = await acquireCampaignLock('C43 first simulated wasm pixel'); }
  catch (error) { console.log(error.message); await new Promise(resolve => setTimeout(resolve, 5000)); }
}
await mkdir(out, { recursive: true });
const report = { method: 'C22 unchanged CDP detector, studio wasm production', startedAt: new Date().toISOString(),
  machine: { cpu: os.cpus()[0].model, os: os.version(), shared: true }, rounds, presets, detector: DETECTOR,
  build: await hashes('dist'), source: await hashes('src/core'), servers: inspectServers(), runs: [] };
const save = () => writeFile(join(out, 'campaign.json'), JSON.stringify(report, null, 2));
try {
  for (let round = 1; round <= rounds; round++) for (const preset of presets) {
    inspectServers();
    const profile = await mkdtemp(join(out, '.profile-'));
    let context;
    const pair = [];
    try {
      context = await chromium.launchPersistentContext(profile, { channel: 'chrome', headless: false,
        viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'no-preference',
        args: ['--window-position=0,0'],
        ignoreDefaultArgs: ['--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
      report.browser = context.browser().version();
      await context.addInitScript(initObserver);
      const page = context.pages()[0];
      await page.bringToFront();
      const cdp = await context.newCDPSession(page);
      const url = `http://127.0.0.1:5343/?engine=wasm&preset=${preset}&tier=M`;
      for (const mode of ['cold', 'warm']) {
        const id = `${round}-${preset}-${mode}`;
        console.log(`C43 C22 capture ${id}`);
        const raw = await capture(page, cdp, url, join(out, id), mode);
        assert.equal(await page.evaluate(() => Boolean(window.__FLAME_CORE__?.native) && !window.__FLAME_CORE__?.renderer), true,
          'The production instance must own the Rust binding and no Three renderer');
        pair.push({ id, round, preset, mode, raw });
      }
      await cdp.detach();
    } finally {
      await context?.close();
      await rm(profile, { recursive: true, force: true });
    }
    inspectServers();
    for (const { raw, ...run } of pair) {
      run.analysis = await analyze(join(out, run.id), raw);
      report.runs.push(run);
      console.log(`${run.id}: valid=${run.analysis.valid}, <2s=${run.analysis.meetsCriterion}, rAF=${run.analysis.fromFirstRafMs}, ${run.analysis.reasons.join('; ')}`);
    }
    await save();
  }
  assert.deepEqual(await hashes('dist'), report.build, 'Build changed during measurements');
  assert.deepEqual(await hashes('src/core'), report.source, 'Core changed during measurements');
  report.endedAt = new Date().toISOString();
  report.valid = report.runs.length === rounds * presets.length * 2 && report.runs.every(run => run.analysis.valid);
  report.meetsCriterion = report.valid && report.runs.every(run => run.analysis.meetsCriterion);
  await save();
  assert.ok(report.valid, `Invalid C22 captures: ${out}`);
  assert.ok(report.meetsCriterion, `C22 threshold not reached for all captures: ${out}`);
} catch (error) {
  report.failure = error.message;
  await save();
  throw error;
} finally { release(); }
console.log(out);
