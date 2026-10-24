#!/usr/bin/env node
/** C32: alternate immutable production builds, reusing the C22 capture/detector. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import os from 'node:os';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { withCampaignScope, withPersistentBrowser } from './campaign-scope.mjs';
import { initObserver, capture, analyze } from './first-pixel-campaign.mjs';
import { acquireCampaignLock, competingFlameServers } from './flame-server-guard.mjs';
import { stats, DETECTOR } from './first-pixel-analysis.mjs';
const ROOT = resolve(import.meta.dirname, '../..');
const { values } = parseArgs({ options: {
  variants: { type: 'string', default: 'before,after' }, rounds: { type: 'string', default: '3' },
  presets: { type: 'string', default: 'bois,torche,bougie' }, out: { type: 'string', default: 'artifacts/refonte/C32/campaign' },
  'base-url': { type: 'string', default: 'http://localhost:5232' },
} });
const variants = values.variants.split(','), presets = values.presets.split(','), rounds = Number(values.rounds);
assert.ok(variants.every((v) => /^[a-z][a-z0-9-]*$/.test(v)) && new Set(variants).size === variants.length);
assert.ok(presets.every((p) => ['bois', 'torche', 'bougie'].includes(p)) && new Set(presets).size === presets.length);
assert.ok(Number.isInteger(rounds) && rounds >= 1 && rounds <= 3);
const base = new URL(values['base-url']), out = resolve(ROOT, values.out);
assert.ok(['localhost', '127.0.0.1'].includes(base.hostname) && Number(base.port) >= 5200);
const command = (file, args) => execFileSync(file, args, { cwd: ROOT, encoding: 'utf8', timeout: 30000 }).trim();
const json = (value) => JSON.stringify(value, null, 2) + '\n';
// Portly's temporary job is our shell ancestor, not a competing campaign.
const ancestors = new Set([process.pid]);
let ancestor = process.ppid;
while (ancestor > 1 && !ancestors.has(ancestor)) {
  ancestors.add(ancestor);
  ancestor = Number(command('ps', ['-o', 'ppid=', '-p', String(ancestor)]));
}
async function hashTree(dir, prefix = '') {
  const result = {};
  for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(dir, entry.name), name = prefix + entry.name;
    if (entry.isDirectory()) Object.assign(result, await hashTree(path, name + '/'));
    else result[name] = createHash('sha256').update(await readFile(path)).digest('hex');
  }
  return result;
}
function conditions() {
  const state = JSON.parse(command('portly', ['status', '--json']));
  const servers = [...state.projects.flatMap((p) => p.servers), ...(state.temporaryServers ?? [])];
  return { at: new Date().toISOString(), load: os.loadavg(), freeMemory: os.freemem(),
    servers: servers.filter((s) => s.state === 'running'), thermal: command('pmset', ['-g', 'therm']) };
}
const competitors = (c) => competingFlameServers(c.servers.filter((s) => !ancestors.has(s.pid)),
  { root: ROOT, allowedPorts: [Number(base.port), 5199] });
await withCampaignScope(async (resources) => {
  const release = await resources.acquire('GPU campaign lock', () => acquireCampaignLock('C32 — chargement alterné, règle C22'), (release) => release());
  await mkdir(resolve(out, '..'), { recursive: true });
  await mkdir(out); // Never overwrite captures.
  const initial = conditions();
  assert.deepEqual(competitors(initial), [], 'Autre serveur Flame actif.');
  const served = initial.servers.find((s) => s.port === Number(base.port));
  assert.ok(served?.healthy && served.directory === ROOT && /node scripts\/refonte\/serve-startup\.mjs$/.test(served.command));
  const report = { method: 'c32-alternating-production-c22-v1', startedAt: new Date().toISOString(), variants, presets, rounds,
    commit: command('git', ['rev-parse', 'HEAD']), dirty: command('git', ['status', '--short']), detector: DETECTOR,
    machine: { cpu: os.cpus()[0].model, memory: os.totalmem(), os: os.version(), arch: os.arch(), node: process.version,
      power: command('pmset', ['-g', 'batt']) },
    conditionsBefore: initial, source: await hashTree(join(ROOT, 'src/core')), builds: {}, runs: [] };
  for (const v of variants) report.builds[v] = await hashTree(join(ROOT, 'artifacts/refonte/C32', v, 'dist'));
  const save = () => writeFile(join(out, 'campaign.json'), json(report));
  const check = async () => {
    const current = conditions();
    assert.deepEqual(competitors(current), [], 'Serveur Flame concurrent.');
    return current;
  };
  try {
    for (let round = 1; round <= rounds; round++) for (const preset of presets) {
      // Reverse adjacent variant order each round to expose order/cache effects.
      for (const variant of round % 2 ? variants : [...variants].reverse()) {
        resources.check();
        await check();
        command('portly', ['stop', served.id, '--json']);
        command('portly', ['update-server', served.id, '--command', `C32_VARIANT=${variant} node scripts/refonte/serve-startup.mjs`, '--json']);
        command('portly', ['start', served.id, '--json']);
        let healthy = false;
        for (let i = 0; i < 100; i++) {
          const c = await check();
          if (c.servers.some((s) => s.id === served.id && s.healthy)) { healthy = true; break; }
          await new Promise((done) => setTimeout(done, 100));
        }
        assert.ok(healthy, 'Aperçu Portly non sain.');

        const pair = [];
        await withPersistentBrowser(out, chromium, { channel: 'chrome', headless: false,
            viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'no-preference',
            args: ['--window-position=0,0'], ignoreDefaultArgs: ['--disable-background-timer-throttling',
              '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] }, async (context, resources, profile) => {
          report.browser = context.browser().version();
          const info = await resources.acquire('browser CDP', () => context.browser().newBrowserCDPSession(), (session) => session.detach());
          report.gpu ??= (await info.send('SystemInfo.getInfo')).gpu;
          const pid = (await info.send('SystemInfo.getProcessInfo')).processInfo.find((p) => p.type === 'browser')?.id;
          await resources.release(info);
          await context.addInitScript(initObserver);
          const page = context.pages()[0];
          await page.bringToFront();
          const cdp = await resources.acquire('page CDP', () => context.newCDPSession(page), (session) => session.detach());
          const url = new URL(`/?preset=${preset}&tier=M`, base);
          for (const mode of ['cold', 'warm']) {
          resources.check();
            const id = `${round}-${preset}-${variant}-${mode}`;
            console.log(`[C32] capture ${id}`);
            const raw = await capture(page, cdp, url.href, join(out, id), mode);
            const firstRaf = raw.observer.firstRafMs;
            await writeFile(join(out, id, 'network.json'), json({ firstRafMs: firstRaf,
              untilFirstRaf: raw.entries.filter((e) => e.entryType === 'resource' && e.startTime <= firstRaf),
              allResources: raw.entries.filter((e) => e.entryType === 'resource') }));
            pair.push({ id, variant, preset, round, mode, pid, raw });
          }
          await resources.release(cdp);
        });
        await check();
        assert.deepEqual(await hashTree(join(ROOT, 'artifacts/refonte/C32', variant, 'dist')), report.builds[variant], 'Build servi modifié.');
        for (const { raw, ...run } of pair) {
          run.analysis = await analyze(join(out, run.id), raw);
          report.runs.push(run);
          console.log(`[C32] ${run.id}: ${run.analysis.valid ? 'valide' : run.analysis.reasons.join('; ')} nav=${run.analysis.navigationMs?.toFixed(1)} rAF=${run.analysis.fromFirstRafMs?.toFixed(1)}`);
        }
        await save();
      }
    }
    assert.equal(report.runs.length, variants.length * presets.length * rounds * 2);
    assert.ok(report.runs.every((r) => r.analysis.valid), 'Capture(s) C22 invalide(s).');
    assert.deepEqual(await hashTree(join(ROOT, 'src/core')), report.source, 'Cœur modifié.');
    for (const v of variants) assert.deepEqual(await hashTree(join(ROOT, 'artifacts/refonte/C32', v, 'dist')), report.builds[v]);
    report.conditionsAfter = await check();
    report.endedAt = new Date().toISOString();
    const summary = [];
    for (const variant of variants) for (const preset of presets) for (const mode of ['cold', 'warm']) {
      const runs = report.runs.filter((r) => r.variant === variant && r.preset === preset && r.mode === mode);
      summary.push({ variant, preset, mode, valid: runs.filter((r) => r.analysis.valid).length,
        navigation: stats(runs.map((r) => r.analysis.navigationMs)), firstRaf: stats(runs.map((r) => r.analysis.firstRafMs)),
        fromFirstRaf: stats(runs.map((r) => r.analysis.fromFirstRafMs)), meets: runs.filter((r) => r.analysis.meetsCriterion).length });
    }
    await writeFile(join(out, 'summary.json'), json(summary));
  } catch (error) { report.invalidated = error.message; throw error; }
  finally { await save(); await resources.release(release); }

});
