// C83: page side of the render-budget campaign (bench only, never in production).
// `installPageHarness` is serialized by page.evaluate(): it must stay self-contained (no
// import, no closure over this module). Node tests pass `inject` (diagnostics double).
//
// C83 second review: the simulation never advances between the warm-up, the field hash and
// the measured window, nor after the window. Between windows the frame loop is HELD: no
// ordinary frame runs (no step, no render, no jitter frame). The window records the real step
// count at its first and last frame and the effective parameters while it runs; any
// divergence (steps, one step per frame, parameters) rejects the window.

/** Page side: frame hook, held quality and the replaying window. */
export async function installPageHarness(bloomScale, inject) {
  const core = window.__FLAME_CORE__;
  const diag = inject?.diag ?? (await import('/src/core-app/traceTsl.ts')).installTslDiagnostics(core);
  const renderer = core.renderer;
  // Labels in call order; each compute()/render() call opens its own pass in r185.
  const calls = [];
  let frameIndex = -1;
  const oldCompute = renderer.compute, oldRender = renderer.render;
  renderer.compute = function (node, ...rest) {
    // C125: the decor light field is one array of `core/decor-*` passes (section light, see traceTsl.ts).
    const decorField = Array.isArray(node) && node.length > 0 && node.every((pass) => typeof pass?.name === 'string' && pass.name.startsWith('core/decor-'));
    if (frameIndex >= 0) calls.push({ f: frameIndex, kind: 'compute', label: decorField ? 'core/decor-field' : Array.isArray(node) ? `array[${node.length}]` : (node.name || node.computeNode?.name || 'compute') });
    return oldCompute.call(renderer, node, ...rest);
  };
  renderer.render = function (object, ...rest) {
    if (frameIndex >= 0) calls.push({ f: frameIndex, kind: 'render', label: object.name || object.material?.name || object.type });
    return oldRender.call(renderer, object, ...rest);
  };
  const held = { raySteps: core.quality.raySteps, renderScale: core.quality.renderScale, pressureCycles: core.quality.pressureCycles,
    maxSubsteps: 1, detailOctaves: core.volume.params.detailOctaves };
  let state = { ...core.quality, ...held, ceiling: { ...held } };
  Object.defineProperty(core, 'qualityState', { configurable: true, enumerable: true, get: () => state,
    set: (next) => { state = { ...next, ...held, ceiling: { ...held } }; } });
  const steps = () => Math.round(core.solverForTools.simulationTime * 60);
  // Effective settings of a frame, read while the window runs (never after restoration).
  const effective = () => {
    const p = core.volume.params;
    return { render: { raySteps: p.raySteps, renderScale: p.renderScale, lightSteps: p.lightSteps, fireGlow: p.fireGlow,
      multiScatter: p.multiScatter, detailOctaves: p.detailOctaves, floorShadow: p.floorShadow, sharpen: p.sharpen,
      emptySpaceSkip: p.emptySpaceSkip, lightUpdateStride: p.lightUpdateStride },
    solver: { maccormack: core.solver.maccormack, pressureCycles: core.solver.pressureCycles },
    // C83 third review: bloom resolution too (variant bloom50), read from the bloom pass itself.
    bloomScale: core.volume.bloomPass?.getResolutionScale?.() ?? null,
    // C125: light model of the fire on the decor (variant point: the CPU point light of before).
    fireLight: core.fireLightModel ?? 'point',
    // C126: gain of the heat haze in force (variant haze0: none, the composition of before).
    heatHaze: core.heatHazeGain ?? 0,
    // C127: where the raymarch reads its detail noise (variants vol*, lat*: forced; otherwise the profile's choice).
    detailNoise: core.detailNoise ?? 'volume',
    // C167: whether the detail noise follows the local flow (variant flowOn); false on checkouts without it.
    detailFlow: core.detailFlow ?? false,
    // C178: whether the smoke is sculpted (variant fumee).
    smokeLook: core.smokeLook ?? false };
  };
  const oldFrame = core.frame;
  // mode: 'idle' (free running, before the first window), 'hold' (no frame runs: nothing
  // advances), 'warm' (one step per frame, unrecorded), 'record'.
  let mode = 'idle', count = 0, target = 0, done = null, raf = [], substeps = [], window_ = null;
  core.frame = function (t) {
    if (mode === 'idle') return oldFrame.call(core, t);
    if (mode === 'hold') { core.lastTime = t; return; } // keeps the next interval ordinary
    // Exactly one simulated step per frame (maxSubsteps held at 1), whatever the frame interval.
    // A stalled frame (> 250 ms) returns early without a step: warm-up steps are counted from
    // the simulated time, so it always ends after exactly `target` steps.
    core.accumulator = 1 / 60;
    const before = steps();
    if (mode === 'warm') {
      oldFrame.call(core, t);
      count = steps();
      if (count >= target) { mode = 'hold'; done?.(); }
      return;
    }
    if (count === 0) window_.startSteps = before;
    frameIndex = count; diag.beginFrame(count);
    try { oldFrame.call(core, t); } finally { diag.endFrame(); frameIndex = -1; }
    raf.push(t); substeps.push(steps() - before);
    if (count === 0) window_.first = effective();
    if (++count >= target) { window_.endSteps = steps(); window_.last = effective(); mode = 'hold'; done?.(); }
  };
  // Bounded wait: rejects when the engine stops (device loss) or frames cease.
  const frames = (kind, n) => new Promise((resolve, reject) => {
    count = 0; target = n; done = resolve; mode = kind;
    let last = -1, still = 0;
    const watch = setInterval(() => {
      if (mode !== kind) { clearInterval(watch); return; }
      if (core.deviceLost || !core.isRunning) { clearInterval(watch); mode = 'hold'; reject(new Error('Moteur arrêté pendant la fenêtre (perte de device ?) : mesure rejetée.')); return; }
      still = count === last ? still + 250 : 0; last = count;
      if (still >= 10000) { clearInterval(watch); mode = 'hold'; reject(new Error('Plus aucune image depuis 10 s : mesure rejetée.')); }
    }, 250);
  });
  const hex = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const original = { render: { ...core.volume.params }, maccormack: core.solver.maccormack, pressureCycles: core.solver.pressureCycles };
  const apply = (v, withSolver) => {
    core.volume.setParams({ ...original.render, ...(v.render ?? {}) });
    core.volume.setBloomScale(v.bloomScale ?? bloomScale);
    // C125: null gives the choice back to the profile and the recipe. The loop is held or running: no extra render.
    if (typeof core.setFireLightModel === 'function') core.setFireLightModel(v.fireLight ?? null);
    // C126: likewise for the heat haze ('off', 'on', or the profile's choice).
    if (typeof core.setHeatHazeMode === 'function') core.setHeatHazeMode(v.heatHaze ?? null);
    // C127: likewise for the source of the detail noise ('volume', 'lattice', or the profile's choice).
    if (typeof core.setDetailNoise === 'function') core.setDetailNoise(v.detailNoise ?? null);
    // C167: likewise for the flowmap detail (off unless the variant asks for it).
    if (typeof core.setDetailFlow === 'function') core.setDetailFlow(v.detailFlow === true);
    // C178: likewise for the sculpted smoke.
    if (typeof core.setSmokeLook === 'function') core.setSmokeLook(v.smokeLook === true);
    core.solver.maccormack = withSolver ? v.solver?.maccormack ?? original.maccormack : original.maccormack;
    core.solver.pressureCycles = withSolver ? v.solver?.pressureCycles ?? original.pressureCycles : original.pressureCycles;
    Object.assign(held, { raySteps: core.volume.params.raySteps, renderScale: core.volume.params.renderScale,
      pressureCycles: core.solver.pressureCycles, detailOctaves: core.volume.params.detailOctaves });
    state = { ...state, ...held, ceiling: { ...held } };
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const divergence = (what) => { throw new Error(`Divergence : ${what} ; mesure rejetée.`); };
  window.__C83__ = {
    async run({ v, frames: n, warm, compileOnly }) {
      // Same field for every variant: reset, then `warm` single-step frames with the base solver.
      mode = 'hold';
      apply(v, false);
      core.resetSimulation();
      await frames('warm', warm);
      const startTime = core.solverForTools.simulationTime;
      if (steps() !== warm) divergence(`chauffe à ${startTime * 60} pas au lieu de ${warm}`);
      const field = await diag.readField();
      const fieldInfo = { hash: await hex(field.scalars), simulationTime: startTime, steps: steps(), bytes: field.scalars.length };
      if (steps() !== warm) divergence(`le champ a avancé de ${warm} à ${steps()} pas pendant sa lecture`);
      apply(v, true);
      const applied = effective();
      diag.reset(); calls.length = 0; raf = []; substeps = []; window_ = { startSteps: null, endSteps: null, first: null, last: null };
      await frames(compileOnly ? 'warm' : 'record', compileOnly ? warm + n : n);
      const ranges = compileOnly ? [] : await diag.read();
      const afterRead = steps();
      const win = window_;
      apply({}, true);
      if (!compileOnly) {
        if (win.startSteps !== warm) divergence(`fenêtre ouverte au pas ${win.startSteps} au lieu de ${warm}`);
        if (win.endSteps !== warm + n) divergence(`fenêtre close au pas ${win.endSteps} au lieu de ${warm + n}`);
        if (afterRead !== win.endSteps) divergence(`le champ a avancé de ${win.endSteps} à ${afterRead} pas après la fenêtre`);
        if (substeps.length !== n || substeps.some((s) => s !== 1)) divergence('une image sans exactement un pas');
        if (!same(win.first, applied) || !same(win.last, applied)) divergence('paramètres modifiés pendant la fenêtre');
      }
      const params = compileOnly ? applied : win.last;
      return { ranges, calls: calls.slice(), raf, substeps, field: fieldInfo, startTime, visibility: document.visibilityState,
        steps: { warm, start: win.startSteps, end: win.endSteps, afterRead }, params: params.render, solver: params.solver, bloomScale: params.bloomScale, fireLight: params.fireLight, heatHaze: params.heatHaze, detailNoise: params.detailNoise, detailFlow: params.detailFlow,
        canvas: [core.canvas.width, core.canvas.height], simulationTime: win.endSteps === null ? null : win.endSteps / 60 };
    },
  };
  return { profile: core.renderProfile, preset: core.presetId, tier: core.gridTier, dims: core.solverForTools.grid.dims,
    canvas: [core.canvas.width, core.canvas.height], supported: diag.supported, quality: { ...held }, visibility: document.visibilityState };
}
