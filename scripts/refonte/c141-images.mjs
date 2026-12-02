// Portly runs scripts/recipes/serve.mjs C141a on the supplied port.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { benchUrl, HIDE_UI, VIEWPORT } from '../recipes/config.mjs';
import { installClock } from '../recipes/clock.mjs';
import { detectorFor, warm } from './first-pixel-analysis.mjs';
import { indicators, PNG } from '../recipes/analysis.mjs';
import { PARITY_FRAME_KEYS, parityReference } from '../recipes/parity.mjs';

const port = Number(process.argv[2]);
assert.ok(Number.isInteger(port) && port >= 5200 && port <= 65535);
let release;
while (!release) {
  try {
    release = await acquireCampaignLock('C141a Cabane images');
  } catch (error) {
    if (!error.message.startsWith('Campagne GPU déjà active')) throw error;
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
}
const diagnostic = process.argv.includes('--fields');
const isolated = process.argv.includes('--volume-only');
assert.ok(!(diagnostic && isolated));
const lot = isolated ? 'C141a-socle/volume-only' : 'C141a-socle';
const path = name => 'artifacts/refonte/' + lot + '/' + name;
let browser;
try {
  execFileSync('cargo', ['test','-p','flame-core','--lib','cabin::tests::native_images','--','--ignored','--exact'],
    { stdio:'inherit', env:{...process.env, FLAME_GPU_LOCK_HELD:'1', C141_VOLUME_ONLY:isolated?'1':'0', C141_FIELDS:diagnostic?'1':'0'} });
  const camera = JSON.parse(readFileSync(path('camera.json')));
  browser = await chromium.launch({ channel:'chrome', headless:true, args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport:VIEWPORT, deviceScaleFactor:1 });
  const url = new URL(benchUrl(port,'cabane','tsl'));
  url.searchParams.set('tier','S');
  await page.goto(url.href);
  await page.waitForFunction(()=>window.__FLAME_CORE__?.isRunning && window.__FLAME_TRACE__,null,{timeout:120000});
  await page.addStyleTag({content:HIDE_UI});
  await page.evaluate(installClock,{camera,stepsPerFrame:1});
  if (diagnostic) writeFileSync(path('tsl-settings.json'),JSON.stringify(await page.evaluate(()=>({profile:window.__FLAME_CORE__.renderProfile, haze:window.__FLAME_CORE__.heatHazeGain,render:window.__FLAME_CORE__.renderParams})),null,2));
  if (isolated) await page.evaluate(() => {
    const core = window.__FLAME_CORE__;
    core.fireField.intensity = 0;
    core.embers.step = () => {};
  });
  const observed = await page.evaluate(()=>window.__FLAME_CORE__.getCameraPose());
  const cameraFloats = pose => [...pose.position, ...pose.target, pose.fov].map(Math.fround);
  assert.deepEqual(cameraFloats(observed), cameraFloats(camera));
  const roi=[0,0,VIEWPORT.width,VIEWPORT.height];
  const calibration={roi,smokeRoi:roi,ceiling:[0,1],blueRoi:null};
  let backgrounds;
  const rows=[];
  const rawHot = [];
  const detector = detectorFor('cabane');
  for(const step of (diagnostic ? [0,1,30,120] : [0,30,120])){
    if(step) await page.evaluate(t=>window.__RECIPES__.advance(t),step/60);
    if (diagnostic) {
      for (const name of [...(step ? ['scalars','velocity','wood'] : []), 'scene','irradiance','light','volume']) {
        const bytes = await page.evaluate(async name => {
          const core = window.__FLAME_CORE__, solver = core.solverForTools, backend = core.renderer.backend;
          const source = name === 'volume' ? core.volume.volumePass.renderTarget.texture : name === 'light' ? core.volume.lightVolumeTexture : name === 'scene' ? core.volume.scenePass.renderTarget.texture : name === 'irradiance' ? core.volume.decorLight.irradiance : name === 'wood' ? solver.woodField.texture : solver[name];
          const texture = backend.get(source).texture;
          const {width:w,height:h,depthOrArrayLayers:d} = texture;
          const pitch = w * (name === 'wood' ? 16 : 8), row = Math.ceil(pitch / 256) * 256;
          const device = backend.device, buffer = device.createBuffer({size:row*h*d,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
          const enc = device.createCommandEncoder();
          enc.copyTextureToBuffer({texture},{buffer,bytesPerRow:row,rowsPerImage:h},[w,h,d]);
          device.queue.submit([enc.finish()]);
          await buffer.mapAsync(GPUMapMode.READ);
          const data = new Uint8Array(buffer.getMappedRange());
          const chunks=[];
          for (let i=0;i<h*d;i++) chunks.push(String.fromCharCode(...data.subarray(i*row,i*row+pitch)));
          buffer.unmap(); buffer.destroy();
          return btoa(chunks.join(''));
        },name);
        writeFileSync(path('tsl-'+name+'-'+step+'.bin'),Buffer.from(bytes,'base64'));
      }
    }
    if (step===1) continue;
    const tsl=PNG.sync.read(await page.screenshot({path:path('tsl-'+step+'.png')}));
    const native=new PNG(VIEWPORT);
    native.data=readFileSync(path('native-'+step+'.rgba'));
    assert.equal(native.data.length,4*VIEWPORT.width*VIEWPORT.height);
    writeFileSync(path('native-'+step+'.png'),PNG.sync.write(native));
    if (diagnostic) {
      const counts = [native, tsl].map(({ data }) => {
        let count = 0;
        for (let i = 0; i < data.length; i += 4) if (warm(data, i, detector)) count++;
        return count;
      });
      rawHot.push({ step, native: counts[0], tsl: counts[1] });
    }
    if(!step){backgrounds=[native,tsl];continue;}
    const [actual,reference]=[native,tsl].map((im,i)=>indicators(im,backgrounds[i],'cabane',calibration));
    const outside=PARITY_FRAME_KEYS.filter(k=>actual[k]===null || reference[k]===null ? actual[k]!==reference[k] :
      Math.abs(actual[k]-reference[k])>parityReference({centre:reference[k]},k).allowance);
    rows.push({step,actual,reference,outside});
  }
  if (diagnostic) {
    writeFileSync(path('raw-hot.json'), JSON.stringify(rawHot, null, 2) + '\n');
    // C52 records per-open-face release in wood.z. Both layouts contain
    // every emitting cell; the native full grid also contains zero padding.
    const coldCount = name => {
      const cold = readFileSync(path(name));
      let count = 0;
      for (let i=0; i<cold.length; i+=4) if (warm(cold,i,detector)) count++;
      return count;
    };
    const coldReference = rawHot[0].tsl;
    assert.equal(rawHot[0].native, coldReference, 'fond en mode champ');
    assert.equal(coldCount('native-cold-no-point.rgba'),coldReference,'fond sans lampe ponctuelle');
    const point = coldCount('native-cold-point.rgba');
    assert.throws(()=>assert.equal(point,coldReference), assert.AssertionError);
    console.log('Pixels chauds à froid avec la lampe ponctuelle',point);
    const release = engine => {
      const field = readFileSync(path(engine + '-wood-120.bin'));
      let total = 0;
      for (let offset = 8; offset < field.length; offset += 16) total += field.readFloatLE(offset);
      return total;
    };
    const reference = release('tsl');
    const check = value => assert.ok(Math.abs(value - reference) <= 0.001, 'émission Cabane au pas 120');
    check(release('native'));
    assert.throws(() => check(0), assert.AssertionError);
  }
  writeFileSync(path('image-comparison.json'),JSON.stringify(rows,null,2)+'\n');
  console.log(rows.map(r=>[r.step,r.outside]));
  if(rows.some(r=>r.outside.length)) process.exitCode=1;
} finally {
  await browser?.close();
  release();
}
