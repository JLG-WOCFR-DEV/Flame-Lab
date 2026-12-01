import assert from 'node:assert/strict';

export const studioReady = (page) => page.locator('.studio[data-phase="ready"]').waitFor({ timeout: 90000 });
export const statusLine = (page) => page.locator('.spectacle-status');

export function spectacleButton(page) {
  const button = page.getByRole('button', { name: 'Spectacle', exact: true });
  const expose = async () => {
    if (!await button.isVisible()) await page.locator('[aria-controls="extra-tools"]').click();
    return button;
  };
  return {
    expose,
    async click() { await (await expose()).click(); },
    async focus() { await (await expose()).focus(); },
    // The duplicate at the other breakpoint carries the same pressed state.
    getAttribute: (name) => page.locator('[data-spectacle-toggle]').first().getAttribute(name),
    evaluate: (fn) => page.locator('[data-spectacle-toggle]').first().evaluate(fn),
  };
}

export async function seekPausedScore(page, start, end = start) {
  await page.evaluate(async ({ start, end }) => {
    const core = window.__FLAME_CORE__;
    if (!core.isPaused || !core.playback) throw Error('Lecteur en pause requis');
    const device = core.renderer?.backend?.device;
    for (let i = 0; i < Math.round(60 * start); i++) core.playback.sample(1 / 60);
    for (let i = 0; i <= Math.round(60 * (end - start)); i++) {
      core.stepSimulation();
      if (device && i % 8 === 7) await device.queue.onSubmittedWorkDone();
    }
  }, { start, end });
}

export async function pausedTools(page) {
  const show = spectacleButton(page);
  await page.keyboard.press('p');
  const pausedState = () => page.evaluate(() => {
    const core = window.__FLAME_CORE__;
    return {
      running: core.isRunning, paused: core.isPaused, time: core.solver?.simulationTime ?? core.simulationTime,
      playing: Boolean(core.playback),
      render: core.toolBrushes.map(({ id }) => id), inputs: (core.solver?.brushes ?? core.stepBrushes).map(({ id }) => id),
      bed: core.wetFuel ? [...core.wetFuel.bed] : [], puffs: core.wetFuel?.steam ?? [],
    };
  });
  await show.click();
  await seekPausedScore(page, 25, 25.75);
  await statusLine(page).filter({ hasText: 'En pause · Arrosage et vapeur' }).waitFor();
  const wet = await pausedState();
  assert.ok(wet.paused && wet.playing && wet.render.includes('outil-eau') && wet.inputs.includes('outil-eau') && wet.puffs.length > 0);
  await page.keyboard.press('Escape');
  const stopped = await pausedState();
  assert.deepEqual(stopped, { ...wet, playing: false, render: wet.render.filter(id => id !== 'outil-eau'), inputs: wet.inputs.filter(id => id !== 'outil-eau') });
  await page.waitForFunction(() => document.querySelector('.spectacle-status')?.textContent === '' && !window.__FLAME_CORE__.waterSpray?.mesh.visible);
  await show.click();
  await seekPausedScore(page, 28.5);
  await statusLine(page).filter({ hasText: 'En pause · Soufflet' }).waitFor();
  const bellows = await pausedState();
  assert.ok(bellows.paused && bellows.render.includes('outil-souffle') && bellows.inputs.includes('outil-souffle'));
  await page.evaluate(() => window.__FLAME_CORE__.resetSimulation());
  const reset = await pausedState();
  assert.ok(reset.paused && !reset.playing);
  assert.ok(!reset.render.includes('outil-souffle') && !reset.inputs.includes('outil-souffle'));
  await page.waitForFunction(() => document.querySelector('.spectacle-status')?.textContent === '');
  await page.keyboard.press('p');
}

export function layout(page) {
  return page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const core = window.__FLAME_CORE__;
    const dims = (selector) => {
      const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
      return { x, y, width, height };
    };
    return { bottom: dims('.studio-bottom'), bar: dims('.action-bar'), view: core.camera.view, pose: core.getCameraPose(), width: document.documentElement.scrollWidth };
  });
}

export async function framingCheck(browser, candidate, base) {
  const comparison = [];
  for (const [width, height] of [[390, 840], [721, 420], [721, 840], [1280, 840]]) {
    const frames = {};
    for (const [side, root] of [['reference', base], ['candidate', candidate]]) {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
      try {
        await page.goto(new URL('/?preset=brasier&tier=M&engine=approx', root).href);
        await studioReady(page);
        const sample = { running: await layout(page) };
        await page.getByRole('button', { name: 'Mettre en pause' }).click();
        sample.paused = await layout(page);
        if (side === 'candidate') {
          const show = spectacleButton(page);
          const button = await show.expose();
          const bounds = await button.boundingBox();
          assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.height >= 44);
          await show.click();
          await seekPausedScore(page, 25);
          await statusLine(page).filter({ hasText: 'Arrosage et vapeur' }).waitFor({ state: 'attached' });
          sample.showPaused = await layout(page);
          sample.cueVisible = await statusLine(page).isVisible();
          assert.equal(await statusLine(page).getAttribute('role'), 'status');
          await page.getByRole('button', { name: 'Reprendre l’animation' }).click();
          sample.showRunning = await layout(page);
          await page.keyboard.press('Escape');
        }
        frames[side] = sample;
      } finally { await page.close(); }
    }
    comparison.push({ width, height, ...frames });
  }
  const failures = [];
  for (const { width, height, reference, candidate } of comparison) {
    for (const [state, expected] of [['running', reference.running], ['paused', reference.paused], ['showRunning', reference.running], ['showPaused', reference.paused]]) {
      try { assert.deepEqual(candidate[state], expected, `${width} × ${height} ${state}`); }
      catch {
        const { bar, view } = candidate[state];
        failures.push(`${width} × ${height} ${state}: barre ${bar.width}×${bar.height}/${expected.bar.width}×${expected.bar.height}, projection ${view?.offsetY}/${expected.view?.offsetY}`);
      }
    }
    if (!candidate.cueVisible) failures.push(`${width} × ${height}: repère masqué`);
  }
  assert.deepEqual(failures, [], 'cadrage par rapport à 6571274');
  return comparison;
}
