// C127: generated code (WGSL) of the march materials, read from the engine in headless Chrome.
// The march material that reads the 64³ volume must be the shader of before the lot: with
// --against, its code is compared byte for byte with the one another checkout generates.
//
//   node scripts/refonte/c127-march-shader.mjs --port <Portly> [--against <port>] [--out shader.json]
//
// Bench entry (core.html), recipe Bois, grid M. The ports are those of running Portly servers.
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const sha = (text) => createHash('sha256').update(text).digest('hex');

/** Pure: do two checkouts generate the same code for the march that reads the volume? */
export function sameMarch(head, other) {
  const failures = [];
  for (const stage of ['fragment', 'vertex']) {
    if (typeof head?.volume?.[stage] !== 'string' || head.volume[stage].length === 0) failures.push(`code ${stage} absent`);
    else if (head.volume[stage] !== other?.volume?.[stage]) failures.push(`code ${stage} de la marche du volume différent`);
  }
  if (head?.volume && !/textureSampleLevel/.test(head.volume.fragment ?? '')) failures.push('aucune lecture de texture dans la marche');
  return { ok: failures.length === 0, failures };
}

/** Page side: the code of the mesh's current march material, then of the lattice one where the engine has it. */
async function readShaders() {
  const core = window.__FLAME_CORE__, volume = core.volume, mesh = volume.volumeScene.children[0];
  const code = async () => {
    const { fragmentShader, vertexShader } = await core.renderer.debug.getShaderAsync(volume.volumeScene, core.camera, mesh);
    return { material: mesh.material.name, fragment: fragmentShader, vertex: vertexShader };
  };
  const out = { detailNoise: core.detailNoise ?? null, volume: await code(), lattice: null };
  if (typeof core.setDetailNoise === 'function') {
    core.setDetailNoise('lattice');
    out.lattice = await code();
    core.setDetailNoise(null);
    out.afterRestore = (await code()).fragment === out.volume.fragment;
  }
  return out;
}

async function capture(browser, port) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  try {
    const page = await context.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${port}/core.html?preset=bois&tier=M`);
    await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning, null, { timeout: 240000 });
    const shaders = await page.evaluate(readShaders);
    if (errors.length) throw new Error(errors.join('\n'));
    return shaders;
  } finally { await context.close(); }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({ options: { port: { type: 'string' }, against: { type: 'string' }, out: { type: 'string' } } });
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 5200) throw new Error('Usage : c127-march-shader.mjs --port <Portly> [--against <port>] [--out shader.json]');
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  try {
    const head = await capture(browser, port);
    const summary = (s) => s && { material: s.material, fragmentSha256: sha(s.fragment), fragmentBytes: s.fragment.length, vertexSha256: sha(s.vertex),
      noiseReads: (s.fragment.match(/textureSampleLevel\(\s*\w*[nN]oise\w*/g) ?? []).length };
    const report = { browser: browser.version(), port, detailNoise: head.detailNoise, volume: summary(head.volume), lattice: summary(head.lattice), afterRestore: head.afterRestore ?? null };
    console.log(`marche du volume : ${report.volume.material}, ${report.volume.fragmentBytes} octets, ${report.volume.fragmentSha256.slice(0, 16)}`);
    if (report.lattice) console.log(`marche des treillis : ${report.lattice.material}, ${report.lattice.fragmentBytes} octets, ${report.lattice.fragmentSha256.slice(0, 16)} ; retour au volume identique : ${report.afterRestore}`);
    if (values.against) {
      const other = await capture(browser, Number(values.against));
      report.against = { port: Number(values.against), volume: summary(other.volume), ...sameMarch(head, other) };
      console.log(report.against.ok ? `IDENTIQUE à l'octet au code du port ${values.against} (${report.against.volume.fragmentSha256.slice(0, 16)})` : `DIFFÉRENT : ${report.against.failures.join(' ; ')}`);
      if (!report.against.ok) process.exitCode = 1;
    }
    if (values.out) await writeFile(resolve(values.out), JSON.stringify(report, null, 1) + '\n');
  } finally { await browser.close(); }
}
