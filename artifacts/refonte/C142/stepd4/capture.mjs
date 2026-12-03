import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
const directory = new URL('./', import.meta.url);
const browser = await chromium.launch({channel:'chrome', headless:true, args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});
try {
  const page = await browser.newPage({viewport:{width:256,height:192},deviceScaleFactor:1});
  await page.goto('http://127.0.0.1:6524/');
  for (const id of ['bois','torche','brasier']) {
    const pose = JSON.parse(readFileSync(new URL(id+'-camera.json',directory)));
    const frames = await page.evaluate(async ({id,pose}) => {
      const {ApproxFlameEngine} = await import('/src/core/approx/ApproxFlameEngine.ts');
      const canvas = document.createElement('canvas');
      canvas.style.cssText = 'position:fixed;inset:0;width:256px;height:192px';
      document.body.append(canvas);
      const core = await ApproxFlameEngine.create({canvas,preset:id});
      core.resetSimulation();
      core.rngState = 0x5eed1234;
      core.setCameraPose(pose);
      canvas.width = 256;
      canvas.height = 192;
      core.camera.aspect = 256/192;
      const frames = {};
      const ctx = canvas.getContext('2d');
      for (let step=1;step<=180;step++) {
        core.stepSimulation();
        if (step!==60 && step!==180) continue;
        core.draw();
        frames[step] = Array.from(ctx.getImageData(0,0,256,192).data);
        const {props} = core.preset;
        const coals = core.coals;
        core.coals = [];
        core.preset = {...core.preset,props:[]};
        core.draw();
        frames[step+'-sans-decor'] = Array.from(ctx.getImageData(0,0,256,192).data);
        core.coals = coals;
        core.preset = {...core.preset,props};
      }
      core.dispose();
      canvas.remove();
      return frames;
    },{id,pose});
    for (const [step,pixels] of Object.entries(frames)) {
      writeFileSync(new URL(id+'-'+step+'-canvas.rgba',directory),Buffer.from(pixels));
    }
  }
} finally {
  await browser.close();
}
