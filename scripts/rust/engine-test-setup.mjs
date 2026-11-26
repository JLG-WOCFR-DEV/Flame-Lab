/** Launch hook for the unchanged app scripts. Set the documented dev preference
 * in EVERY new context/navigation, and fail on a ready engine of the wrong kind. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';
const engine=process.env.C43_ENGINE;
assert.ok(engine==='tsl'||engine==='wasm');
const launch=chromium.launch.bind(chromium);
chromium.launch=async (...args)=>{
  const browser=await launch(...args),newContext=browser.newContext.bind(browser),close=browser.close.bind(browser);
  const observations=[];
  browser.newContext=async (...options)=>{
    const context=await newContext(...options);
    await context.exposeBinding('c43EngineObserved',({page},name)=>{observations.push({url:page.url(),name});});
    await context.addInitScript(engine=>{
      localStorage.setItem('flame-core:engine',engine);
      let last;
      new MutationObserver(()=>{
        if(document.querySelector('.studio')?.dataset.phase!=='ready')return;
        const core=window.__FLAME_CORE__;if(!core||core===last)return;last=core;
        const expected=engine==='wasm'?'WasmFlameEngine':'FlameCore';
        void window.c43EngineObserved(core.constructor.name);
        if(core.constructor.name!==expected)throw Error(`C43 expected ${expected}, got ${core.constructor.name}`);
      }).observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:['data-phase']});
    },engine);
    return context;
  };
  browser.close=async (...args)=>{
    await close(...args);
    await writeFile(`${process.env.APP_ARTIFACT_DIR}/engine-observations.json`,JSON.stringify(observations,null,2));
    assert.ok(observations.length>0,'The app script must reach the actual selected engine');
    assert.ok(observations.every(o=>o.name===(engine==='wasm'?'WasmFlameEngine':'FlameCore')));
  };
  return browser;
};
