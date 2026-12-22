/**
 * C205: cost and image of the 2D solver (src/planar2d), against another commit, in one headless page.
 *   node scripts/refonte/c205-planar.mjs [--base HEAD] [--steps 180] [--rounds 5] [--cases Bougie,Torche] [--passes]
 * Both versions are bundled, then run on the same GPUDevice with the same fixed clock. The final HDR
 * image and velocity view are read back (here only) and compared; cost is the wall time of batches
 * submitted then awaited, in ABBA order. --passes adds the per-pass GPU timestamps of the working copy.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { build } from 'vite';

const argument = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const root = resolve(import.meta.dirname, '../..');
const base = argument('base', 'HEAD'), steps = +argument('steps', 180), rounds = +argument('rounds', 5);
const cases = argument('cases', 'Bougie,Torche,Fumée,Déflecteur').split(','), size = +argument('size', 768);
const entry = `export { FlameMacSolver } from './src/planar2d/simulation/FlameMacSolver.ts';
export * as presets from './src/planar2d/components/planarControlPresets.ts';`;

async function bundle(directory) {
  const id = join(directory, 'c205-entry.js');
  const result = await build({
    root: directory, configFile: false, logLevel: 'error',
    plugins: [{ name: 'c205-entry', enforce: 'pre', resolveId: (source) => source.endsWith('c205-entry') ? id : null, load: (source) => source === id ? entry : null }],
    build: { write: false, minify: false, lib: { entry: 'c205-entry', formats: ['es'], fileName: 'c205' } },
  });
  return [result].flat()[0].output.find((item) => item.type === 'chunk').code;
}

const old = mkdtempSync(join(tmpdir(), 'c205-'));
let browser;
try {
  execFileSync('/bin/sh', ['-c', 'git archive "$1" src package.json tsconfig.json | tar -x -C "$2"', 'sh', base, old], { cwd: root });
  symlinkSync(join(root, 'node_modules'), join(old, 'node_modules'));
  const [before, after] = await Promise.all([bundle(old), bundle(root)]);
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage();
  const errors = []; page.on('pageerror', (error) => errors.push(error.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.route('http://localhost/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/before.js' || path === '/after.js') return route.fulfill({ contentType: 'text/javascript', body: path === '/before.js' ? before : after });
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>C205</title>' });
  });
  await page.goto('http://localhost/');
  const result = await page.evaluate(async ({ steps, rounds, cases, size, wantPasses }) => {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    const limits = adapter.limits, timed = adapter.features.has('timestamp-query');
    const device = await adapter.requestDevice({
      requiredFeatures: timed ? ['timestamp-query'] : [],
      requiredLimits: { maxStorageTexturesPerShaderStage: Math.min(8, limits.maxStorageTexturesPerShaderStage) },
    });
    const failures = []; device.addEventListener('uncapturederror', (event) => failures.push(event.error.message));
    const versions = { before: await import('/before.js'), after: await import('/after.js') };
    const controls = (module, name) => ({ ...module.presets.PLANAR_PRESETS[name] });
    const background = [0.01, 0.012, 0.016], half = (h) => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; return e === 31 ? NaN : e ? s * 2 ** (e - 15) * (1 + f / 1024) : s * 2 ** -14 * (f / 1024); };
    const read = async (solver) => {
      const bytesPerRow = Math.ceil(size * 8 / 256) * 256, buffer = device.createBuffer({ size: bytesPerRow * size, usage: 9 });
      const encoder = device.createCommandEncoder(); encoder.copyTextureToBuffer({ texture: solver.outputTexture }, { buffer, bytesPerRow }, [size, size]); device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(1); const data = new Uint16Array(buffer.getMappedRange().slice(0)); buffer.destroy(); return data;
    };
    const compare = (a, b) => { let changed = 0, worst = 0, sum = 0, light = 0; for (let i = 0; i < a.length; i += 1) { if (i % 4 === 3) continue; const x = half(a[i]), y = half(b[i]); light += x; if (a[i] !== b[i]) { changed += 1; const d = Math.abs(x - y); sum += d; if (!(d <= worst)) worst = d; } } return { changed, worst, relative: sum / Math.max(light, 1e-9), light: light / a.length }; };
    const out = {};
    for (const name of cases) {
      const c = Object.fromEntries(Object.entries(versions).map(([key, module]) => [key, controls(module, name)]));
      const solvers = {}; for (const [key, module] of Object.entries(versions)) solvers[key] = await module.FlameMacSolver.create(device, size, size, c[key], background);
      const clock = { before: 0, after: 0 };
      // Same mix of sub-steps as the page: 1, 2 or 3 per displayed frame.
      const advance = (key, count, perFrame) => { let info; for (let done = 0; done < count; done += perFrame) { info = solvers[key].runFrame(perFrame, 1 / 60, (clock[key] += perFrame / 60) - (perFrame - 1) / 60, c[key], background); } return info; };
      const shape = {};
      for (const key of ['before', 'after']) { shape[key] = advance(key, steps, 1); advance(key, steps, 3); await device.queue.onSubmittedWorkDone(); }
      const image = compare(await read(solvers.before), await read(solvers.after)), grid = {};
      for (const key of ['before', 'after']) { solvers[key].compose({ ...c[key], debugView: 'velocity' }, clock[key], background); grid[key] = await read(solvers[key]); }
      const velocity = compare(grid.before, grid.after), ms = { 1: { before: [], after: [] }, 2: { before: [], after: [] } };
      for (let round = 0; round < rounds; round += 1) for (const perFrame of [1, 2]) for (const key of round % 2 ? ['after', 'before'] : ['before', 'after']) {
        await device.queue.onSubmittedWorkDone(); const t = performance.now(); advance(key, 60, perFrame); await device.queue.onSubmittedWorkDone(); ms[perFrame][key].push((performance.now() - t) / 60);
      }
      const median = (list) => list.length ? list.toSorted((a, b) => a - b)[list.length >> 1] : 0;
      out[name] = { image, velocity, dispatches: { before: shape.before.dispatches, after: shape.after.dispatches }, msPerStep: Object.fromEntries([1, 2].map((n) => [`${n} pas par image`, { before: median(ms[n].before), after: median(ms[n].after), min: [Math.min(...ms[n].before), Math.min(...ms[n].after)] }])) };
      if (wantPasses && timed) {
        const set = device.createQuerySet({ type: 'timestamp', count: 512 }), resolveBuffer = device.createBuffer({ size: 4096, usage: 0x204 }), readBuffer = device.createBuffer({ size: 4096, usage: 9 }), totals = {};
        const create = device.createCommandEncoder.bind(device);
        for (let sample = 0; sample < 40; sample += 1) {
          const labels = [];
          device.createCommandEncoder = (d) => { const encoder = create(d), begin = encoder.beginComputePass.bind(encoder), finish = encoder.finish.bind(encoder);
            // One timed pass per dispatch, named by its debug group, in place of the solver's single pass.
            encoder.beginComputePass = () => { let pass = null, name = '?'; return { pushDebugGroup: (value) => { name = value; }, popDebugGroup() {}, end() {},
              setPipeline(pipeline) { const i = labels.length; labels.push(name); pass = begin({ timestampWrites: { querySet: set, beginningOfPassWriteIndex: i * 2, endOfPassWriteIndex: i * 2 + 1 } }); pass.setPipeline(pipeline); },
              setBindGroup: (...a) => pass.setBindGroup(...a), dispatchWorkgroups: (...a) => { pass.dispatchWorkgroups(...a); pass.end(); } }; };
            encoder.finish = () => { encoder.resolveQuerySet(set, 0, labels.length * 2, resolveBuffer, 0); encoder.copyBufferToBuffer(resolveBuffer, 0, readBuffer, 0, 4096); return finish(); }; return encoder; };
          advance('after', 1, 1); device.createCommandEncoder = create;
          await readBuffer.mapAsync(1); const t = new BigUint64Array(readBuffer.getMappedRange().slice(0)); readBuffer.unmap();
          labels.forEach((label, i) => { const group = label.replace('flame/', '').replace(/\/l(evel-)?\d+$/, (m) => /l(evel-)?0$/.test(m) ? '/l0' : '/autres'); totals[group] = (totals[group] ?? 0) + Number(t[i * 2 + 1] - t[i * 2]) / 1e6 / 40; });
        }
        out[name].passes = totals; set.destroy(); resolveBuffer.destroy(); readBuffer.destroy();
      }
      for (const solver of Object.values(solvers)) solver.dispose();
    }
    return { out, failures, adapter: adapter.info?.architecture };
  }, { steps, rounds, cases, size, wantPasses: process.argv.includes('--passes') });
  const f = (n) => n.toFixed(3);
  for (const [name, r] of Object.entries(result.out)) {
    console.log(`${name} : ${r.dispatches.before} → ${r.dispatches.after} calculs par pas ; image : ${r.image.changed} valeurs changées, écart max ${r.image.worst.toExponential(2)}, relatif ${(r.image.relative * 100).toFixed(4)} % (lumière ${f(r.image.light)}) ; vitesse : ${r.velocity.changed}, écart max ${r.velocity.worst.toExponential(2)}, relatif ${(r.velocity.relative * 100).toFixed(4)} %`);
    for (const [label, m] of Object.entries(r.msPerStep)) console.log(`  ${label} : ${f(m.before)} → ${f(m.after)} ms par pas (${((m.after / m.before - 1) * 100).toFixed(1)} %) ; minimum ${m.min.map(f).join(' → ')}`);
    if (r.passes) console.log('  ' + Object.entries(r.passes).toSorted((a, b) => b[1] - a[1]).slice(0, 18).map(([k, v]) => `${k} ${f(v)}`).join(' · '));
  }
  if (result.failures.length || errors.length) { console.error('ERREURS', result.failures.slice(0, 3), errors.slice(0, 3)); process.exitCode = 1; }
} finally { await browser?.close(); rmSync(old, { recursive: true, force: true }); }
