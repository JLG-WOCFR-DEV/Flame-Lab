import assert from 'node:assert/strict';
import { createServer } from 'vite';

// Exercise the actual host method; the browser fixture separately validates GPU math.
const vite = await createServer({
  root: new URL('..', import.meta.url).pathname,
  appType: 'custom', logLevel: 'silent', server: { middlewareMode: true },
});
try {
  const { GpuMultigridPressureSolver } = await vite.ssrLoadModule('/src/simulation/GpuMultigridPressureSolver.ts');
  const { DEFAULT_PLANAR_CONTROLS } = await vite.ssrLoadModule('/src/components/planarControlPresets.ts');
  const encoder = {};
  for (const mode of ['disc', 'baffle', 'pillars', 'none']) {
    const passes = [];
    const host = Object.create(GpuMultigridPressureSolver.prototype);
    Object.assign(host, {
      disposed: false,
      levels: [{ width: 64, height: 64, pressureIndex: 0 }, { width: 32, height: 32, pressureIndex: 0 }],
      pipelines: { clearPair: {}, restrict: {}, prolong: {} },
      bindGroups: { clearPair: [null, {}], restrict: [[{}, {}]], prolong: [[{}, {}, {}, {}]] },
      encodeSmooth(enc, level) { assert.equal(enc, encoder); passes.push(`smooth/${level}`); this.levels[level].pressureIndex ^= 1; },
      dispatch(enc, label) { assert.equal(enc, encoder); passes.push(label); },
    });
    const count = host.encodeSolve(encoder, { ...DEFAULT_PLANAR_CONTROLS, obstacleMode: mode }, 768);
    assert.equal(host.activeUniformOffset, 768, 'uniform ring offset preserved');
    assert.equal(count, passes.length, 'profiling counts every dispatch');
    if (mode === 'none') {
      assert.ok(passes.some(label => label.startsWith('pressure-prolong/')), 'free domain keeps multigrid');
    } else {
      assert.equal(count, 32, 'bounded obstacle projection cost');
      assert.ok(passes.every(label => label === 'smooth/0'), 'no incompatible coarse correction or pressure clear');
    }
  }
  console.log('[planar-obstacle:behavior] three obstacle masks use bounded fine-grid projection; free-domain multigrid and uniform offsets preserved.');
} finally {
  await vite.close();
}
