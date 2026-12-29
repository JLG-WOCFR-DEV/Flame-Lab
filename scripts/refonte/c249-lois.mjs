#!/usr/bin/env node
// C249: our fire against published laws of real fires. Headless Chrome, real GPU. The solver is stepped by hand and its
// fields are read back between steps, never by the app. Nothing is drawn.
// Usage (Portly server first): node scripts/refonte/c249-lois.mjs --port 5311 --preset bois --cases temoin,gaz-0.5,gaz-2,vent-2 [--tier M] [--out dir] [--seconds 8]
// Cases: temoin | gaz-<×> | vent-<m/s²> | air-<% O₂> | pression-<atm> | json:{"combustion":{},"flow":{},"gas":1} (separate by ;)
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { flameHeight, windTilt } from '../../src/core/sim/fireLaws.ts';

const { values } = parseArgs({ options: { port: { type: 'string', default: '5311' }, preset: { type: 'string', default: 'bois' }, cases: { type: 'string', default: 'temoin' }, tier: { type: 'string', default: 'M' }, out: { type: 'string', default: 'artifacts/refonte/C249' }, seconds: { type: 'string', default: '8' }, settle: { type: 'string', default: '4' }, name: { type: 'string' } } });
/** Equivalent diameter (m) of the burning bed of each recipe: 2·√(area/π). */
const DIAMETER = { bois: 0.62, brasier: 1.02, torche: 0.1, fumee: 0.32 };
const G = 9.81, AIR = 1.2, T0 = 293;

const parse = (text) => {
  if (text.startsWith('json:')) return JSON.parse(text.slice(5));
  const [kind, value] = text.split('-');
  return kind === 'gaz' ? { gas: Number(value) } : kind === 'vent' ? { flow: { wind: [Number(value), 0, 0] } } : kind === 'air' ? { flow: { oxygen: Number(value) } } : kind === 'pression' ? { flow: { pressure: Number(value) } } : {};
};
const cases = values.cases.split(values.cases.includes('json:') ? ';' : ',').map((id) => ({ id, ...parse(id) }));
const out = resolve(values.out); await mkdir(out, { recursive: true });
const errors = [];
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const results = [];
try {
  const page = await browser.newPage({ viewport: { width: 480, height: 480 } }); page.setDefaultTimeout(600_000);
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  await page.goto(`http://127.0.0.1:${values.port}/?preset=${values.preset}&tier=${values.tier}`);
  await page.waitForFunction(() => document.querySelector('.studio')?.dataset.phase === 'ready' && Boolean(window.__FLAME_CORE__));
  const base = await page.evaluate((tier) => { const c = window.__FLAME_CORE__; if (c.gridTier !== tier) c.setTier(tier); c.setPaused(true); c.stop(); window.c249 = { flow: { ...c.solver.flow }, combustion: { ...c.solver.combustion } }; return { ...window.c249, tier: c.gridTier, world: c.solver.grid.worldSize, dims: c.solver.grid.dims }; }, values.tier);
  console.log(JSON.stringify({ tier: base.tier, dims: base.dims }));
  for (const test of cases) {
    const raw = await page.evaluate(async ({ test, seconds, settle }) => {
      const c = window.__FLAME_CORE__, s = c.solver, backend = c.renderer.backend, device = backend.device, dt = 1 / 60;
      s.setFlow({ ...window.c249.flow, ...test.flow }); s.setCombustion({ ...window.c249.combustion, ...test.combustion });
      const gas = test.gas ?? 1; s.setBrushes(c.preset.brushes.map((b) => ({ ...b, fuelRate: b.fuelRate * gas }))); s.reset();
      const [nx, ny, nz] = s.grid.dims, h = s.grid.worldSize[1] / ny, release = s.combustion.heatRelease;
      const read = async (source) => {
        const texture = backend.get(source).texture, row = Math.ceil(nx * 8 / 256) * 256;
        const buffer = device.createBuffer({ size: row * ny * nz, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), encoder = device.createCommandEncoder();
        encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: row, rowsPerImage: ny }, [nx, ny, nz]); device.queue.submit([encoder.finish()]);
        await buffer.mapAsync(GPUMapMode.READ); const data = new Float16Array(buffer.getMappedRange().slice(0)); buffer.destroy(); return { data, stride: row / 2 };
      };
      const samples = [], every = 3, steps = Math.round((settle + seconds) * 60);
      for (let n = 1; n <= steps; n += 1) {
        s.step(dt); if (n % 12 === 0) await device.queue.onSubmittedWorkDone();
        if (n <= settle * 60 || n % every) continue;
        const scal = await read(s.scalars), vel = await read(s.velocity), rows = [];
        let react = 0, kilowatts = 0, soot = 0, hot = 0, bad = 0, unburnt = 0;
        for (let y = 0; y < ny; y += 1) {
          let top = 0, weight = 0, cx = 0, edge = 0, flux = 0, heatAxis = 0, speedAxis = 0, axis = 0, u = 0, un = 0;
          for (let z = 0; z < nz; z += 1) for (let x = 0; x < nx; x += 1) {
            const o = (z * ny + y) * scal.stride + x * 4, T = scal.data[o + 1], R = scal.data[o + 3], v = vel.data[o + 1];
            if (!Number.isFinite(T + R + v)) { bad += 1; continue; }
            const density = 1.2 * 293 / (293 + 1000 * T);
            top = Math.max(top, T); react += R; kilowatts += density * 1.005 * 1000 * release * R * h ** 3; soot += scal.data[o + 2]; unburnt += scal.data[o];
            flux += density * 1.005 * 1000 * T * v * h * h; if (T > 0.5) { hot += 1; weight += 1; cx += (x + 0.5) * h; if (x < 3 || x > nx - 4) edge = 1; }
            if (Math.abs(x + 0.5 - nx / 2) < 2 && Math.abs(z + 0.5 - nz / 2) < 2) { heatAxis += T; speedAxis += v; axis += 1; }
            if (x < 6 && z > 5 && z < nz - 5) { u += vel.data[o]; un += 1; }
          }
          rows.push([top, weight, weight ? cx / weight : 0, flux, heatAxis / axis, speedAxis / axis, u / un, edge]);
        }
        samples.push({ t: n * dt, react: react * h ** 3, kilowatts, soot: soot * h ** 3, hot: hot * h ** 3, bad, unburnt: unburnt * h ** 3, rows });
      }
      return { h, ny, nx, samples };
    }, { test, seconds: Number(values.seconds), settle: Number(values.settle) });
    results.push(analyse(test, raw)); console.log(JSON.stringify(results.at(-1).summary));
  }
} finally { await browser.close(); }

function analyse(test, { h, ny, nx, samples }) {
  const D = DIAMETER[values.preset] ?? 0.5, mean = (list) => list.reduce((s, v) => s + v, 0) / Math.max(1, list.length);
  const row = (y, k) => mean(samples.map((s) => s.rows[y][k]));
  // Visible height: the level the glowing gas (over 500 K above the air, the Draper point) reaches half of the time.
  const share = Array.from({ length: ny }, (_, y) => mean(samples.map((s) => (s.rows[y][0] > 0.5 ? 1 : 0))));
  const level = (p) => { let y = ny - 1; while (y > 0 && share[y] < p) y -= 1; return (y + 1) * h; };
  const height = level(0.5), reach = level(0.05), sure = level(0.95);
  const kilowatts = mean(samples.map((s) => s.kilowatts)), convective = Math.max(...Array.from({ length: ny - 8 }, (_, y) => row(y, 3)));
  const Q = Math.max(kilowatts, convective / 0.7);
  // Tilt from the vertical: from the middle of the bed to the middle of the glowing gas, of which the box may cut the end.
  let glow = 0, gx = 0, gy = 0; for (const { rows } of samples) rows.forEach((r, y) => { glow += r[1]; gx += r[1] * (r[2] - nx * h / 2); gy += r[1] * (y + 0.5) * h; });
  const leaning = Math.atan2(gx, gy) * 180 / Math.PI;
  // Axis: speed and temperature with height, and McCaffrey's buoyancy relation V / √(2 g z ΔT/T0), 0.9 in a real fire.
  const at = (z) => { const y = Math.min(ny - 1, Math.round(z / h - 0.5)); const T = row(y, 4) * 1000, V = row(y, 5); return { z: +z.toFixed(2), rise: Math.round(T), speed: +V.toFixed(2), relation: +(V / Math.sqrt(2 * G * z * Math.max(1, T) / T0)).toFixed(2) }; };
  // Beat: strongest line above 0.8 Hz (the slow breath of C221 lies below) of the glow in the upper half of the flame.
  const from = Math.round(height * 0.45 / h), to = Math.max(from + 2, Math.min(ny, Math.round(height * 1.1 / h)));
  const signal = samples.map((s) => s.rows.slice(from, to).reduce((a, r) => a + r[1], 0)), average = mean(signal); let beat = 0, power = 0, total = 0, seen = 0;
  for (let f = 0.8; f <= 6; f += 0.05) { let a = 0, b = 0; signal.forEach((v, i) => { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (signal.length - 1)); a += (v - average) * w * Math.cos(2 * Math.PI * f * samples[i].t); b += (v - average) * w * Math.sin(2 * Math.PI * f * samples[i].t); }); const e = a * a + b * b; total += e; seen += e * f; if (e > power) { power = e; beat = f; } }
  // Speed at which the shapes of the flame rise (what a film shows): best delay between two levels.
  const low = Math.round(height * 0.4 / h), high = Math.round(height * 0.75 / h), trace = (y) => { const v = samples.map((s) => mean(s.rows.slice(y - 1, y + 2).map((r) => r[1]))), m = mean(v); return v.map((x) => x - m); };
  const A = trace(low), B = trace(high); let best = -1, lag = 0; const score = [];
  for (let k = 0; k <= 16; k += 1) { let ab = 0, aa = 0, bb = 0; for (let i = 0; i + k < A.length; i += 1) { ab += A[i] * B[i + k]; aa += A[i] ** 2; bb += B[i + k] ** 2; } score[k] = ab / Math.sqrt(aa * bb + 1e-12); if (score[k] > best) { best = score[k]; lag = k; } }
  if (lag > 0 && lag < 16) { const [p, q, r] = [score[lag - 1], score[lag], score[lag + 1]]; lag += 0.5 * (p - r) / (p - 2 * q + r); }
  const shapes = lag > 0 ? (high - low) * h / (lag * 0.05) : 0;
  // Free wind: at the windward side, above the fire. Burning rate of the real bed (kg/s/m²): petrol, NISTIR 6546; wood at 15 MJ/kg.
  const wind = mean(samples.map((s) => mean(s.rows.slice(Math.round(ny * 0.6), Math.round(ny * 0.9)).map((r) => r[6]))));
  const area = Math.PI * D * D / 4, burn = values.preset === 'brasier' ? 0.055 : Q / 15000 / area, tilt = windTilt(wind, burn, D);
  const law = { heskestad: flameHeight(Q, D), mccaffrey: 0.2 * Q ** 0.4, thomas: 42 * D * (burn / (AIR * Math.sqrt(G * D))) ** 0.61, puffing: 1.5 / Math.sqrt(D), tilt };
  const zs = [0.05, 0.1, 0.15, 0.2, 0.3].map((k) => k * Q ** 0.4).filter((z) => z < ny * h * 0.92);
  const profile = zs.map((z) => { const s = z / Q ** 0.4, T = s < 0.08 ? 806 : s < 0.2 ? (1.9 / 0.9) ** 2 / (2 * G) * T0 / s : (1.1 / 0.9) ** 2 / (2 * G) * T0 * s ** (-5 / 3); return { ...at(z), realRise: Math.round(T), realSpeed: +(s < 0.08 ? 6.8 * Math.sqrt(z) : s < 0.2 ? 1.9 * Q ** 0.2 : 1.1 * Q ** 0.2 * s ** (-1 / 3)).toFixed(2) }; });
  const round = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(2) : v]));
  const summary = { cas: test.id, ...round({ kW: kilowatts, convectif: convective, Q, hauteur: height, pointe: reach, toujours: sure, plafond: ny * h, battement: beat, formes: shapes, accord: best, vent: wind, penche: leaning }), lois: round(law), suie: +mean(samples.map((s) => s.soot)).toFixed(4), brillant: +mean(samples.map((s) => s.hot)).toFixed(4), nonBrule: +mean(samples.map((s) => s.unburnt)).toFixed(4), profil: profile, fou: samples.reduce((s, v) => s + v.bad, 0) };
  return { summary, share, test };
}
await writeFile(join(out, `${values.name ?? values.preset + '-' + values.tier}.json`), JSON.stringify({ date: new Date().toISOString(), preset: values.preset, tier: values.tier, errors, results }, null, 1));
if (errors.length) { console.log('ERREURS', errors.slice(0, 5)); process.exitCode = 1; }
