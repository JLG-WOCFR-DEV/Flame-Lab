// Optional observer for the C37 runner. Read public state at the 2 s capture.
import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';
import { dirname, basename, join } from 'node:path';

if (process.argv[1]?.endsWith('/scripts/recipes/run.mjs')) {
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async options => {
    if (options.headless !== true) throw Error('C136 exige Chrome headless.');
    const browser = await launch(options);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async options => {
      const context = await newContext(options);
      context.on('page', page => {
        const screenshot = page.screenshot.bind(page);
        page.screenshot = async options => {
          if (basename(options.path) === '2s.png') {
            const observed = await page.evaluate(() => {
              const core = window.__FLAME_CORE__;
              return { engine: core.engineId, params: core.renderParams, quality: core.quality,
                pose: core.getCameraPose(), profile: core.renderProfile, time: window.__RECIPES__.simulationTime };
            });
            await writeFile(join(dirname(options.path),'c136-observed.json'),JSON.stringify(observed,null,2));
          }
          return screenshot(options);
        };
      });
      return context;
    };
    return browser;
  };
}
