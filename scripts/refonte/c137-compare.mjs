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
  const [off, on] = json('native.json');
  const capture = json('tsl/capture.json'), run = capture.runs[0];
  const observed = json('tsl/1-bois/c136-observed.json');
  assert.ok(capture.headless && capture.complete && capture.sourceUnchanged);
  assert.equal(observed.engine,'tsl'); assert.equal(observed.profile,'balanced');
  assert.equal(observed.quality.pressureCycles,1); assert.equal(observed.quality.maxSubsteps,1);
  assert.ok(Math.abs(observed.time-on.steps/60)<1e-7);
  for (const [k,v] of Object.entries({...on.params,...on.look})) assert.deepEqual(observed.params[k],v,k);
  assert.deepEqual(on.grid.dims,run.grid.dims); assert.deepEqual(on.grid.worldSize,run.grid.worldSize);
  assert.deepEqual(on.camera,observed.pose); assert.deepEqual(on.size,[VIEWPORT.width,VIEWPORT.height]);
  assert.equal(on.capacity,128); assert.equal(off.capacity,0); assert.equal(on.dispatches-off.dispatches,1);
  assert.deepEqual(read('bois-on-0.rgba'),read('bois-off-0.rgba'));
  for (const [t,expected] of [[0,'5fe02a9ec3cb2af72984f596f59d011118298425ce5971d60109b51552d456d7'],
    [2,'32507e96414672f17c45fa919758b1a28b6218d7417ed0878dcaf4579bd39a5c']]) {
    assert.equal(createHash('sha256').update(read(`bois-off-${t}.rgba`)).digest('hex'),expected,'C136 Bois M '+t+' s');
  }
  assert.ok(on.heldParticlePixels>0);
  const [x0,y0,x1,y1] = RECIPES.bois.roi;
  const native = read('bois-on-2.rgba'), base = read('bois-on-0.rgba'), cut = read('bois-off-2.rgba');
  const ref = PNG.sync.read(read('tsl/'+run.frames.find(v => v.time===2).file)).data;
  const pair = new PNG({width:2*VIEWPORT.width,height:VIEWPORT.height});
  for (const [index,pixels] of [ref,native].entries()) {
    PNG.bitblt({data:pixels,...VIEWPORT},pair,0,0,VIEWPORT.width,VIEWPORT.height,index*VIEWPORT.width,0);
  }
  writeFileSync(join(root,'bois-2s.png'),PNG.sync.write(pair));
  const background = PNG.sync.read(read('tsl/'+run.background.file)).data;
  let error=0, changed=0;
  const sums = [[0,0,0],[0,0,0]];
  for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++) {
    const i=4*(x+y*VIEWPORT.width);
    if(!native.subarray(i,i+3).equals(cut.subarray(i,i+3))) changed++;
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
  const result={mae,energyRatio,centroid,flipped,changedPixels:changed,heldParticlePixels:on.heldParticlePixels,limits:{mae:8,energy:0.25,placement:0.1}};
  writeFileSync(join(root,'comparison.json'),JSON.stringify(result,null,2)+'\n'); console.log(result);
  assert.ok(mae<=8 && Math.abs(energyRatio-1)<=0.25 && centroid.every(v=>Math.abs(v)<=0.1) && Math.abs(flipped)>0.1 && changed>0);
}
