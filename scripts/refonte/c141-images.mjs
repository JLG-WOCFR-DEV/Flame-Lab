// Portly runs scripts/recipes/serve.mjs C141a on the supplied port.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { benchUrl, HIDE_UI, VIEWPORT } from '../recipes/config.mjs';
import { installClock } from '../recipes/clock.mjs';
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
const path = name => 'artifacts/refonte/C141a/' + name;
let browser;
try {
  execFileSync('cargo', ['test','-p','flame-core','--lib','cabin::tests::native_images','--','--ignored','--exact'],
    { stdio:'inherit', env:{...process.env, FLAME_GPU_LOCK_HELD:'1'} });
  const camera = JSON.parse(readFileSync(path('camera.json')));
  browser = await chromium.launch({ channel:'chrome', headless:true, args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport:VIEWPORT, deviceScaleFactor:1 });
  const url = new URL(benchUrl(port,'cabane','tsl'));
  url.searchParams.set('tier','S');
  await page.goto(url.href);
  await page.waitForFunction(()=>window.__FLAME_CORE__?.isRunning && window.__FLAME_TRACE__,null,{timeout:120000});
  await page.addStyleTag({content:HIDE_UI});
  await page.evaluate(installClock,{camera,stepsPerFrame:1});
  const observed = await page.evaluate(()=>window.__FLAME_CORE__.getCameraPose());
  const cameraFloats = pose => [...pose.position, ...pose.target, pose.fov].map(Math.fround);
  assert.deepEqual(cameraFloats(observed), cameraFloats(camera));
  const roi=[0,0,VIEWPORT.width,VIEWPORT.height];
  const calibration={roi,smokeRoi:roi,ceiling:[0,1],blueRoi:null};
  let backgrounds;
  const rows=[];
  for(const step of [0,30,120]){
    if(step) await page.evaluate(t=>window.__RECIPES__.advance(t),step/60);
    const tsl=PNG.sync.read(await page.screenshot({path:path('tsl-'+step+'.png')}));
    const native=new PNG(VIEWPORT);
    native.data=readFileSync(path('native-'+step+'.rgba'));
    assert.equal(native.data.length,4*VIEWPORT.width*VIEWPORT.height);
    writeFileSync(path('native-'+step+'.png'),PNG.sync.write(native));
    if(!step){backgrounds=[native,tsl];continue;}
    const [actual,reference]=[native,tsl].map((im,i)=>indicators(im,backgrounds[i],'cabane',calibration));
    const outside=PARITY_FRAME_KEYS.filter(k=>actual[k]===null || reference[k]===null ? actual[k]!==reference[k] :
      Math.abs(actual[k]-reference[k])>parityReference({centre:reference[k]},k).allowance);
    rows.push({step,actual,reference,outside});
  }
  writeFileSync(path('image-comparison.json'),JSON.stringify(rows,null,2)+'\n');
  console.log(rows.map(r=>[r.step,r.outside]));
  if(rows.some(r=>r.outside.length)) process.exitCode=1;
} finally {
  await browser?.close();
  release();
}
