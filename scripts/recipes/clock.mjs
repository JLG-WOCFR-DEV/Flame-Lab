import { FRAMING_OFFSET, RECIPES } from './config.mjs';

// Injected only in a dedicated browser context. All control uses the exposed
// façade; observations use onMetrics.simulationTime and DOM screenshots only.
// No solver, TSL field, renderer, GPU buffer/texture or readback access here.
export async function installClock({ camera, framingOffset = 0, overrides, stepsPerFrame = 1 }) {
  const core = window.__FLAME_CORE__;
  core.stop();
  core.setPaused(true);
  core.setCameraPose(camera);
  core.setFramingOffset(framingOffset);
  if (overrides) core.applyOverrides(overrides);
  const raf = window.requestAnimationFrame.bind(window);
  let syntheticMs = 0, active = false, target = 0, frameSteps = 1, resolveStop, rejectStop;
  const state = window.__RECIPES__ = { simulationTime: 0, hidden: false, error: null, steps: 0 };
  window.requestAnimationFrame = (callback) => raf((wallTime) => {
    // The native visible rAF still schedules work. Only its timestamp changes;
    // slow GPU frames never alter the fixed-step sequence or its render count.
    // Each frame grants exactly min(stepsPerFrame, remaining) fixed steps; the
    // 1 ms phase margin stays in the accumulator, so no step is ever dropped.
    if (active) {
      frameSteps = Math.min(stepsPerFrame, Math.round((target - state.simulationTime) * 60));
      syntheticMs += frameSteps * 1000 / 60;
    }
    callback(active ? syntheticMs : wallTime);
  });
  const fail = (message) => {
    core.stop(); active = false; state.error = message; rejectStop?.(new Error(message));
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { state.hidden = true; fail('Onglet masqué pendant la capture.'); }
  });
  // The campaign window is visible on a shared Mac: a real click on
  // « Réinitialiser » or a recipe, a key on a focused control, or a drag on
  // the canvas would reset or move the scene. Campaigns drive the façade
  // only, so every trusted input is absorbed before the page sees it.
  state.blockedInputs = 0; state.inputs = [];
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick',
    'contextmenu', 'wheel', 'touchstart', 'keydown', 'keyup', 'keypress', 'input', 'change', 'submit']) {
    window.addEventListener(type, (event) => {
      if (!event.isTrusted) return;
      event.stopImmediatePropagation(); event.preventDefault();
      if (++state.blockedInputs <= 20) {
        const target = event.target;
        state.inputs.push({ type, target: target?.id || target?.textContent?.trim().slice(0, 32) || target?.tagName || null,
          simulationTime: state.simulationTime, active });
      }
    }, { capture: true, passive: false });
  }
  // Drain the callback queued before installing the timestamp wrapper.
  await new Promise((resolve) => raf(() => raf(resolve)));
  core.resetSimulation();
  // Any later rebuild or reset is named in the clock failure below.
  state.calls = {};
  for (const name of ['resetSimulation', 'setPreset', 'setTier', 'warmup']) {
    const original = core[name].bind(core);
    core[name] = (...args) => { state.calls[name] = (state.calls[name] ?? 0) + 1; return original(...args); };
  }
  core.onMetrics(({ simulationTime }) => {
    if (!active) return;
    if (!Number.isFinite(simulationTime) || Math.abs(simulationTime - state.simulationTime - frameSteps / 60) > 1e-7) {
      const calls = Object.entries(state.calls).map(([name, count]) => `${name} ×${count}`).join(', ') || 'aucun';
      fail(`Horloge non déterministe : ${state.simulationTime} → ${simulationTime} (appels de reconstruction : ${calls} ; entrées bloquées : ${state.blockedInputs})`);
      return;
    }
    state.simulationTime = simulationTime;
    state.steps += frameSteps;
    if (simulationTime + 1e-8 >= target) {
      core.stop(); core.setPaused(true); active = false;
      resolveStop({ simulationTime, steps: state.steps, visible: !document.hidden, blockedInputs: state.blockedInputs });
    }
  });
  state.advance = (seconds) => new Promise((resolve, reject) => {
    if (active || state.error || document.hidden || !(seconds > state.simulationTime)) {
      reject(new Error(state.error ?? 'Avancement invalide.')); return;
    }
    target = seconds; resolveStop = resolve; rejectStop = reject;
    // A 1 ms phase margin guarantees one fixed step on the first callback;
    // The frozen substep budget and pause reset prevent an extra step on resume.
    syntheticMs = performance.now() + 1;
    active = true; core.setPaused(false); core.start();
  });
}

/** The GPU capture and CPU framing check drive the same page calls. */
export async function prepareRecipeCapture(page, id, overrides, stepsPerFrame) {
  const calibration = RECIPES[id];
  await page.evaluate(installClock, { camera: calibration.camera, framingOffset: FRAMING_OFFSET, overrides, stepsPerFrame });
  const observed = await page.evaluate(() => {
    const core = window.__FLAME_CORE__;
    const view = core.camera.view;
    return {
      grid: core.solverForTools.grid,
      camera: core.getCameraPose(),
      framingOffset: view?.enabled ? view.offsetY / view.fullHeight : 0,
      profile: core.renderProfile,
    };
  });
  return { ...observed, calibration };
}
