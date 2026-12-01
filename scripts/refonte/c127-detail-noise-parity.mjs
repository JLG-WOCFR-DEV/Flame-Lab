// C127: the detail noise the GPU computes against its CPU mirrors, at coordinates up to 2¹⁹ of either
// sign. Headless Chrome on the real GPU, bench entry (core.html), frame loop stopped: one explicit
// readback per draw, never inside a frame (src/core-app/detailNoiseProbe.ts). Bench only.
//
// Why: in single precision one unit in the last place of a coordinate reaches 1/64, a texel of the
// noise volume, at 2¹⁷. The noise coordinate grows with the rendered time (rise and wind): about an
// hour of session for the recipes that scroll fastest. The kernel first delivered lost the volume's
// half texel there; the check keeps that kernel as a control that MUST be refused.
//
// The verdict is a pure function (c127-detail-noise-verdict.mjs, tested on CPU with corrupted readbacks).
// What was read back is saved (raw.json) so that the verdict can be replayed without a GPU.
//
//   node scripts/refonte/c127-detail-noise-parity.mjs --port <Portly> --out <dossier>
//   node scripts/refonte/c127-detail-noise-parity.mjs --from <dossier> [--corruptions]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import * as verdict from './c127-detail-noise-verdict.mjs';

const { judgeDetailNoise, sweepCoordinates } = verdict;
const BOUNDS = Object.fromEntries(Object.entries(verdict).filter(([, value]) => typeof value === 'number'));

/** Corrupted copies of a readback that the verdict must refuse (bench: on what the GPU returned). */
export const CORRUPTIONS = {
  'le noyau d’origine à la place du noyau livré': (r) => ({ ...r, lattice: r.legacy }),
  'canaux rouge et bleu échangés': (r) => ({ ...r, lattice: r.lattice.map((_, i) => r.lattice[i - (i % 3) + 2 - (i % 3)]) }),
  'bruit décalé d’un sixième de niveau': (r) => ({ ...r, lattice: r.lattice.map((v) => v + 10 / 255) }),
  'une valeur non finie': (r) => ({ ...r, lattice: r.lattice.map((v, i) => i === 7 ? NaN : v) }),
  'balayage amputé de ses grandes coordonnées': (r) => {
    const keep = [...Array(r.coordinates.length / 3).keys()].filter((i) => Math.max(...r.coordinates.slice(3 * i, 3 * i + 3).map(Math.abs)) < verdict.LARGE);
    const pick = (list) => keep.flatMap((i) => list.slice(3 * i, 3 * i + 3));
    return { coordinates: pick(r.coordinates), lattice: pick(r.lattice), volume: pick(r.volume), legacy: pick(r.legacy) };
  },
  'témoin remplacé par le noyau livré (balayage insensible)': (r) => ({ ...r, legacy: r.lattice }),
  'lecture du volume fausse près de l’origine': (r) => ({ ...r, volume: r.volume.map((v, i) => i < 300 ? v + 0.05 : v) }),
};

async function main() {
  const { values } = parseArgs({ options: { port: { type: 'string' }, out: { type: 'string' }, from: { type: 'string' }, corruptions: { type: 'boolean', default: false } } });
  let raw, dir;
  if (values.from) {
    dir = resolve(values.from);
    raw = JSON.parse(await readFile(join(dir, 'raw.json'), 'utf8'));
  } else {
    const port = Number(values.port);
    assert.ok(Number.isInteger(port) && port >= 5200 && values.out, 'Usage : c127-detail-noise-parity.mjs --port <Portly> --out <dossier> | --from <dossier> [--corruptions]');
    dir = resolve(values.out);
    await mkdir(dir, { recursive: true });
    const { chromium } = await import('playwright');
    const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-size=1280,900'] });
    try {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
      const page = await context.newPage(), errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      await page.goto(`http://127.0.0.1:${port}/core.html?preset=bois&tier=M`);
      await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning, null, { timeout: 240000 });
      const coordinates = sweepCoordinates();
      const readback = await page.evaluate(async (list) => {
        const core = window.__FLAME_CORE__;
        core.stop();
        const { probeDetailNoise } = await import('/src/core-app/detailNoiseProbe.ts');
        const out = await probeDetailNoise(core, list);
        return { ...out, adapter: core.renderer.backend.device?.adapterInfo?.description ?? null, detailNoise: core.detailNoise, deviceLost: Boolean(core.deviceLost) };
      }, coordinates);
      assert.deepEqual(errors, []);
      raw = { method: 'flame-core-c127-detail-noise-gpu-v1', commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
        dirty: execFileSync('git', ['status', '--porcelain', 'src', 'scripts'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean),
        browser: browser.version(), host: os.cpus()[0].model, adapter: readback.adapter, load: os.loadavg(), capturedAt: new Date().toISOString(),
        coordinates, lattice: readback.lattice, volume: readback.volume, legacy: readback.legacy };
      await writeFile(join(dir, 'raw.json'), JSON.stringify(raw) + '\n');
    } finally { await browser.close(); }
  }
  const result = judgeDetailNoise(raw);
  const corruptions = values.corruptions ? Object.fromEntries(Object.entries(CORRUPTIONS).map(([name, corrupt]) => {
    const judged = judgeDetailNoise(corrupt(raw));
    return [name, { refused: !judged.ok, failures: judged.failures }];
  })) : null;
  await writeFile(join(dir, values.corruptions ? 'verdict-corruptions.json' : 'verdict.json'), JSON.stringify({ commit: raw.commit, browser: raw.browser, adapter: raw.adapter, bounds: BOUNDS, ...result, corruptions }, null, 1) + '\n');
  console.log('| Coordonnées jusqu’à | Nombre | Treillis ↔ bruit du volume | Treillis ↔ miroir | Lecture du volume ↔ miroir | Noyau d’origine ↔ bruit du volume |');
  console.log('| ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const b of result.bands) console.log(`| ${b.magnitude} | ${b.count} | ${b.latticeVsVolumeNoise} | ${b.latticeVsMirror} | ${b.volumeVsMirror} | ${b.legacyVsVolumeNoise} |`);
  console.log(result.ok ? `Noyau des treillis CONFORME sur ${result.coordinates} coordonnées (écarts sur 255).` : `REFUSÉ :\n- ${result.failures.join('\n- ')}`);
  if (corruptions) for (const [name, c] of Object.entries(corruptions)) console.log(`${c.refused ? 'refusé' : 'ACCEPTÉ À TORT'} : ${name}${c.refused ? ` (${c.failures[0]})` : ''}`);
  if (!result.ok || (corruptions && Object.values(corruptions).some((c) => !c.refused))) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
