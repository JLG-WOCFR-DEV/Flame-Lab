// Global limits fixed in e13d6af. Ember limits registered before the 8 s comparison.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { PNG } from '../recipes/analysis.mjs';
import { RECIPES, VIEWPORT } from '../recipes/config.mjs';

const root = 'artifacts/refonte/C137';
const read = file => readFileSync(join(root, file));
const json = file => JSON.parse(read(file));
const port = '5337';
process.env.FLAME_HEADED = '0';
process.env.FLAME_LOT = 'C137';

// Work on the signed, background-subtracted red channel. Only centres and
// connected components are restricted to the smoke ROI; neighbours sample the image.
function emberSpots(image, background) {
  const [x0, y0, x1, y1] = RECIPES.bois.smokeRoi;
  const width = x1 - x0, height = y1 - y0;
  const mask = new Uint8Array(width * height);
  const red = (x, y) => {
    const index = 4 * (y * VIEWPORT.width + x);
    return image[index] - background[index];
  };
  const offsets = [[-4,0],[4,0],[0,-4],[0,4],[-3,-3],[3,-3],[-3,3],[3,3]];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const centre = red(x, y);
      const votes = offsets.filter(([dx, dy]) => centre - red(x + dx, y + dy) >= 20).length;
      if (votes >= 6) mask[(y - y0) * width + x - x0] = 1;
    }
  }

  let count = 0, area = 0;
  for (let seed = 0; seed < mask.length; seed++) {
    if (!mask[seed]) continue;
    mask[seed] = 0;
    const pending = [seed];
    let size = 0;
    while (pending.length) {
      const pixel = pending.pop();
      size++;
      const x = pixel % width, y = Math.floor(pixel / width);
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          const neighbour = ny * width + nx;
          if (!mask[neighbour]) continue;
          mask[neighbour] = 0;
          pending.push(neighbour);
        }
      }
    }
    if (size <= 32) {
      count++;
      area += size;
    }
  }
  return { count, area };
}

function meetsEmberLimits(native, tsl) {
  const withinRatio = (value, reference) => value >= reference * 0.5 && value <= reference * 2;
  return tsl.count >= 5 && native.count >= 5 && withinRatio(native.count, tsl.count)
    && withinRatio(native.area, tsl.area);
}

if (process.argv.includes('--oracle')) {
  await import('./c137-oracle.mjs');
} else if (process.argv.includes('--native')) {
  let release, holder;
  while (!release) {
    try { release = await acquireCampaignLock('C137 braises Metal'); }
    catch (error) {
      if (!error.message.startsWith('Campagne GPU déjà active')) throw error;
      if (holder !== error.message) console.log(error.message);
      holder = error.message;
      await delay(5000);
    }
  }
  try {
    for (const [suite, filter] of [['embers', []], ['native_look', ['frozen_reference']]]) {
      const child = spawn(process.execPath, ['scripts/rust/cargo.mjs', 'test', '-p', 'flame-core',
        '--test', suite, ...filter, '--', '--include-ignored', '--test-threads=1'], {
        stdio: 'inherit', env: { ...process.env, FLAME_GPU_LOCK_HELD: '1' },
      });
      const code = await new Promise((resolve, reject) => {
        child.on('error', reject);
        child.on('close', resolve);
      });
      assert.equal(code, 0, suite);
    }
  } finally { release(); }
} else if (process.argv.includes('--capture')) {
  execFileSync('npm', ['run', 'recipes:check', '--', '--out', join(root,'tsl'), '--port', port, '--recipes', 'bois'], {
    stdio: 'inherit', env: { ...process.env, NODE_OPTIONS: [process.env.NODE_OPTIONS, '--import=./scripts/refonte/c136-observe.mjs'].filter(Boolean).join(' ') },
  });
} else if (process.argv.includes('--wasm')) {
  const { captureCampaign, hash } = await import('../recipes/capture.mjs');
  const { chromium } = await import('playwright');
  const pkg = 'target/flame/wasm-pkg';
  const expected = hash(readFileSync(join(pkg,'flame_wasm_bg.wasm')));
  const bodies = [];
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async options => {
    assert.equal(options.headless, true);
    const browser = await launch(options);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async options => {
      const context = await newContext(options);
      context.on('response', response => {
        if (response.headers()['content-type']?.includes('application/wasm')) bodies.push(response.body().then(hash));
      });
      return context;
    };
    return browser;
  };
  let report;
  try {
    report = await captureCampaign({out:join(root,'wasm'),ids:['bois'],rounds:1,port:Number(port),engine:'wasm',times:[0.5]});
  } finally { chromium.launch = launch; }
  assert.deepEqual(await Promise.all(bodies), [expected]);
  const result = { wasm:expected, binding:hash(readFileSync(join(pkg,'flame_wasm.js'))),
    image:report.runs[0].frames[0].sha256, background:report.runs[0].background.sha256 };
  assert.equal(result.binding, 'a46bff2f404edaca7d532df4274ce24d171655d00485fd24344b69755306f216');
  assert.equal(result.image, '9c1b5b2aeeac4e0cfe1464c5ee8cc0aa7c320e9c89fc08d412cacc4a148a6430');
  assert.equal(result.background, '62951a64d5680bbca29a21cde9e00866941971200feeda56a8ff8c50d5460f12');
  writeFileSync(join(root,'wasm-comparison.json'), JSON.stringify(result,null,2)+'\n');
  console.log(result);
} else {
  const capture = json('tsl/capture.json'), run = capture.runs[0];
  const observed = json('tsl/1-bois/c136-observed.json');
  assert.ok(capture.headless && capture.complete && capture.sourceUnchanged);
  assert.equal(run.id, 'bois');
  assert.equal(run.engine, 'tsl');
  assert.equal(run.profile, 'balanced');
  assert.equal(run.framingOffset, 0);
  assert.deepEqual(run.camera, observed.pose);
  assert.equal(observed.engine, run.engine);
  assert.equal(observed.profile, run.profile);
  assert.ok(Math.abs(observed.time - 2) < 1e-7);
  assert.equal(observed.quality.pressureCycles, 1);
  assert.equal(observed.quality.maxSubsteps, 1);

  const base = read('bois-on-0.rgba');
  assert.deepEqual(base, read('bois-off-0.rgba'));
  for (const [t,expected] of [[0,'5fe02a9ec3cb2af72984f596f59d011118298425ce5971d60109b51552d456d7'],
    [2,'32507e96414672f17c45fa919758b1a28b6218d7417ed0878dcaf4579bd39a5c']]) {
    assert.equal(createHash('sha256').update(read(`bois-off-${t}.rgba`)).digest('hex'),expected,'C136 Bois M '+t+' s');
  }
  const background = readTslImage(run.background);
  const results = [];
  for (const [time, manifest] of [[2, 'native.json'], [8, 'native-8.json']]) {
    const [off, on] = json(manifest);
    const frame = run.frames.find(frame => frame.time === time);
    assert.ok(frame && frame.visible && Math.abs(frame.simulationTime - time) < 1e-7);
    assert.equal(frame.steps, time * 60);
    for (const arm of [off, on]) {
      assert.equal(arm.steps, frame.steps);
      assert.deepEqual(arm.camera, run.camera);
      assert.deepEqual(arm.grid.dims, run.grid.dims);
      assert.deepEqual(arm.grid.worldSize, run.grid.worldSize);
      assert.deepEqual(arm.size, [VIEWPORT.width, VIEWPORT.height]);
      for (const [key, value] of Object.entries({...arm.params, ...arm.look})) {
        assert.deepEqual(observed.params[key], value, key);
      }
    }
    assert.equal(on.capacity, 128);
    assert.equal(off.capacity, 0);
    assert.equal(on.dispatches - off.dispatches, 1);
    assert.ok(on.heldParticlePixels > 0);

    const ref = readTslImage(frame);
    const native = read(`bois-on-${time}.rgba`), cut = read(`bois-off-${time}.rgba`);
    for (const pixels of [base, native, cut]) assert.equal(pixels.length, ref.length);
    const pair = new PNG({width: 2 * VIEWPORT.width, height: VIEWPORT.height});
    for (const [index, pixels] of [ref, native].entries()) {
      PNG.bitblt({data: pixels, ...VIEWPORT}, pair, 0, 0, VIEWPORT.width, VIEWPORT.height, index * VIEWPORT.width, 0);
    }
    writeFileSync(join(root, `bois-${time}s.png`), PNG.sync.write(pair));

    const tsl = emberSpots(ref, background), active = emberSpots(native, base), disabled = emberSpots(cut, base);
    const embers = { tsl, active, disabled, activePass: meetsEmberLimits(active, tsl), disabledPass: meetsEmberLimits(disabled, tsl) };
    const activeGlobal = globalMeasures(native, base, ref, background);
    const disabledGlobal = globalMeasures(cut, base, ref, background);
    const [x0, y0, x1, y1] = RECIPES.bois.roi;
    let changedPixels = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = 4 * (y * VIEWPORT.width + x);
      if (!native.subarray(i, i + 3).equals(cut.subarray(i, i + 3))) changedPixels++;
    }
    const result = { time, ...activeGlobal, disabledGlobal, changedPixels, heldParticlePixels: on.heldParticlePixels, embers };
    writeFileSync(join(root, time === 2 ? 'comparison.json' : 'comparison-8.json'), JSON.stringify(result, null, 2) + '\n');
    console.log(result);
    results.push(result);
  }
  for (const {time, globalPass, changedPixels, embers} of results) {
    assert.ok(globalPass && changedPixels > 0, `Mesures globales Bois à ${time} s`);
    assert.ok(embers.activePass, `Braises actives hors tolérance à ${time} s`);
    assert.ok(!embers.disabledPass, `Le témoin coupé doit échouer sur les braises à ${time} s`);
  }
}

function readTslImage(frame) {
  const bytes = read(join('tsl', frame.file));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), frame.sha256, frame.file);
  const image = PNG.sync.read(bytes);
  assert.deepEqual([image.width, image.height], [VIEWPORT.width, VIEWPORT.height]);
  return image.data;
}

function globalMeasures(native, base, ref, background) {
  const [x0,y0,x1,y1] = RECIPES.bois.roi;
  let error=0;
  const sums = [[0,0,0],[0,0,0]];
  for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++) {
    const i=4*(x+y*VIEWPORT.width);
    for(let j=i;j<i+3;j++){
      const n=native[j]-base[j], t=ref[j]-background[j];
      error+=Math.abs(n-t);
      for(const [k,e] of [Math.abs(n),Math.abs(t)].entries()){
        sums[k][0]+=e; sums[k][1]+=x*e; sums[k][2]+=y*e;
      }
    }
  }
  const [[en,nx,ny],[et,tx,ty]]=sums;
  const centroid=[(nx/en-tx/et)/(x1-x0),(ny/en-ty/et)/(y1-y0)];
  const flipped=(y0+y1-1-ny/en-ty/et)/(y1-y0);
  const mae=error/(3*(x1-x0)*(y1-y0)), energyRatio=en/et;
  const limits = { mae: 8, energy: 0.25, placement: 0.1 };
  const globalPass = mae <= limits.mae && Math.abs(energyRatio - 1) <= limits.energy
    && centroid.every(value => Math.abs(value) <= limits.placement) && Math.abs(flipped) > limits.placement;
  return { mae, energyRatio, centroid, flipped, globalPass, limits };
}
