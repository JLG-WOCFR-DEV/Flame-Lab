import assert from 'node:assert/strict';
import { createServer } from 'vite';
const vite = await createServer({ root: new URL('..', import.meta.url).pathname,
  appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
try {
  const { FLAME_RENDER_DEFAULTS, integrateHomogeneousMedium, flameLifeGlow, sanitizeFlameRenderOptions } =
    await vite.ssrLoadModule('/src/volume/flameOptics.ts');
  const { createFlameOpticalUniforms, setTransientFlameRenderOptions,
    markFlameOpticalFieldReady, invalidateFlameOpticalField, refreshFlameOpticalState } =
    await vite.ssrLoadModule('/src/volume/engine/volumeFlameOpticalOps.ts');
  assert.equal(FLAME_RENDER_DEFAULTS.enabled, false);
  assert.deepEqual(integrateHomogeneousMedium(0, 3, 2), { transmittance: 1, radiance: 6 });
  assert(Math.abs(integrateHomogeneousMedium(Math.log(2), Math.log(2), 1).radiance - 0.5) < 1e-14);
  for (const sigma of [0, 1e-12, 0.001, 0.2, 4, 100]) {
    const full = integrateHomogeneousMedium(sigma, 2, 3);
    let T = 1, light = 0;
    for (let i = 0; i < 120; i++) {
      const part = integrateHomogeneousMedium(sigma, 2, 3 / 120);
      light += T * part.radiance; T *= part.transmittance;
    }
    assert(Math.abs(light - full.radiance) < 1e-12, 'Subdivision must preserve energy for homogeneous intervals');
    assert(Math.abs(T - full.transmittance) < 1e-12);
  }
  for (const bad of [-1, NaN, Infinity]) assert.throws(() => integrateHomogeneousMedium(bad, 1, 1));
  assert.equal(flameLifeGlow(0), 0); assert.equal(flameLifeGlow(.1), .5);
  assert.equal(flameLifeGlow(.2), 1); assert.equal(flameLifeGlow(NaN), 0);
  assert.deepEqual(sanitizeFlameRenderOptions({ enabled: true, opacity: Infinity, brightness: 999 }),
    { enabled: true, opacity: 0, brightness: 32, reconstruction: 'linear', depthMode: 'historical' });
  const host = { flameOptions: { enabled: true }, controlsSnapshot: { compositeMode: 'transmittance' } };
  createFlameOpticalUniforms(host);
  setTransientFlameRenderOptions(host, { enabled: true });
  assert.equal(host.uFlameOpticalActive.value, 0, 'A missing field must preserve historical emission');
  markFlameOpticalFieldReady(host); assert.equal(host.uFlameOpticalActive.value, 1);
  host.controlsSnapshot = { compositeMode: 'legacy' }; refreshFlameOpticalState(host);
  assert.equal(host.uFlameOpticalActive.value, 0, 'Classic composite remains the historical law');
  host.controlsSnapshot.compositeMode = 'transmittance'; refreshFlameOpticalState(host);
  assert.equal(host.uFlameOpticalActive.value, 1);
  delete host.controlsSnapshot; refreshFlameOpticalState(host);
  assert.equal(host.uFlameOpticalActive.value, 0, 'Unknown composition must fall back');
  host.controlsSnapshot = { compositeMode: 'transmittance' };
  invalidateFlameOpticalField(host); assert.equal(host.uFlameOpticalActive.value, 0);
  assert.equal(host.flameRenderOptions.enabled, true, 'Restore preserves the requested experiment');
  markFlameOpticalFieldReady(host); setTransientFlameRenderOptions(host, { enabled: false });
  assert.equal(host.uFlameOpticalActive.value, 0);
  setTransientFlameRenderOptions(host, {depthMode:'camera-forward'}); assert.equal(host.uFlameCameraForwardDepth.value,1);
  setTransientFlameRenderOptions(host, {depthMode:'unknown'}); assert.equal(host.uFlameCameraForwardDepth.value,0);
  host.flameOptions.enabled = false; setTransientFlameRenderOptions(host, { enabled: true });
  assert.equal(host.uFlameOpticalActive.value, 0, 'Disabled simulation must fall back');
  console.log('[flame-optics] PASS: homogeneous energy/subdivision, transparent limit, bounded options and missing-field fallback; CPU only.');
} finally { await vite.close(); }
