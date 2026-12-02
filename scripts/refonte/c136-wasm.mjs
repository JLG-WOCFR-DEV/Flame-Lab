// Exercise both packages through the real frozen facade and the same JS binding.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { captureCampaign, hash, ROOT } from '../recipes/capture.mjs';

export async function compareWasm(referenceDirectory) {
  const pkg = resolve(ROOT,'target/flame/wasm-pkg');
  const root = resolve(ROOT,'artifacts/refonte/C136');
  const binding = 'flame_wasm.js', binary = 'flame_wasm_bg.wasm';
  assert.ok(readFileSync(join(pkg,binding)).equals(readFileSync(join(referenceDirectory,binding))), 'Bindings JS différents');
  const launch = chromium.launch.bind(chromium);
  let replacement;
  let loads = 0;
  chromium.launch = async options => {
    assert.equal(options.headless,true);
    const browser = await launch(options);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async options => {
      const context = await newContext(options);
      await context.route(/\/flame_wasm_bg\.wasm(?:\?|$)/, async route => {
        const response = await route.fetch();
        if (response.headers()['content-type']?.includes('application/wasm')) {
          loads++;
          await route.fulfill({response,body:replacement});
        } else {
          await route.fulfill({response});
        }
      });
      return context;
    };
    return browser;
  };
  const observations=[];
  try {
    for (const [arm,directory] of [['base',referenceDirectory],['candidate',pkg]]) {
      replacement = readFileSync(join(directory,binary));
      const out = join(root,'wasm-'+arm);
      loads = 0;
      const run = await captureCampaign({out,ids:['bois'],rounds:1,port:5336,engine:'wasm',times:[0.5]});
      assert.equal(loads,1);
      observations.push({arm,wasm:hash(replacement),binding:hash(readFileSync(join(pkg,binding))),
        image:run.runs[0].frames[0].sha256,background:run.runs[0].background.sha256});
    }
  } finally { chromium.launch = launch; }
  writeFileSync(join(root,'wasm-comparison.json'),JSON.stringify(observations,null,2)+'\n');
  for (const k of ['image','background']) assert.equal(observations[0][k],observations[1][k],k);
}
