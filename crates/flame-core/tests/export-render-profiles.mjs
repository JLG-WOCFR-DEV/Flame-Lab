import { RENDER_PROFILES, resolveProfileRenderPatch } from '../../../src/core/renderProfiles.ts';

if (process.argv.includes('--studio')) {
  const { studioRenderOverrides } = await import('../../../src/app/studioProfiles.ts');
  const { createSceneDocument } = await import('../../../src/core/persistence/sceneDocument.ts');
  const { DEFAULT_RENDER } = await import('../../../src/core/render/flameShading.ts');
  const { getPreset } = await import('../../../src/core/presets.ts');
  const keys = ['fireGlow', 'sharpen', 'bloomStrength', 'renderScale', 'raySteps', 'lightSteps', 'multiScatter'];
  const cases = [];
  for (const preset of ['bois', 'brasier']) {
    const base = { ...DEFAULT_RENDER, ...getPreset(preset).render };
    const select = render => Object.fromEntries(keys.map(key => [key, render[key]]));
    for (const edited of [false, true]) {
      const document = createSceneDocument(preset, 'S');
      Object.assign(document.render, select(base));
      if (edited) Object.assign(document.render, { fireGlow: 0.4, sharpen: 0.2, bloomStrength: 1.2, raySteps: 72, multiScatter: 0.1 });
      const profiles = Object.fromEntries(Object.keys(RENDER_PROFILES).map(id => {
        const patch = id === 'approx' ? {} : resolveProfileRenderPatch(id, base, preset);
        const expected = { ...base, ...patch, ...studioRenderOverrides(document, id) };
        return [id === 'approx' ? 'basic' : id, select(expected)];
      }));
      cases.push({ document, profiles });
    }
  }
  console.log(JSON.stringify(cases));
} else {
  const native = Object.fromEntries(Object.entries(RENDER_PROFILES).filter(([, spec]) => !spec.approximated));
  console.log(JSON.stringify(native, null, 2));
}
