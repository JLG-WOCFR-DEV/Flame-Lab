import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ root: process.cwd(), appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
try {
  const { VolumeSceneGuide } = await vite.ssrLoadModule('/src/components/volume-panel/VolumeSceneLibrary.tsx');
  const { SCENE_LIBRARY, sceneLibraryEmitterId } = await vite.ssrLoadModule('/src/workbench/sceneLibrary.ts');
  const { SCENE_LIBRARY_ASSETS } = await vite.ssrLoadModule('/src/workbench/sceneLibraryAssets.ts');
  const { sceneLibraryViews } = await vite.ssrLoadModule('/src/workbench/sceneLibraryViews.ts');
  function elements(node) {
    if (!node || typeof node !== 'object') return [];
    if (Array.isArray(node)) return node.flatMap(elements);
    return [node, ...elements(node.props?.children)];
  }
  for (const entry of SCENE_LIBRARY) {
    const scene = { emitters: [{ id: sceneLibraryEmitterId(entry.id), model: { source: 'imported',
      fileNames: [SCENE_LIBRARY_ASSETS[entry.id].fileName] }, lifecycle: 'off', timelineIgniteTriggered: false,
      settings: {} }], timelineTime: 0 };
    const before = structuredClone(scene), frames = [];
    let sourceActions = 0;
    const props = { scene, disabled: false, emissionEnabled: true, onApplyFrame: frame => frames.push(frame),
      onStart: () => sourceActions++, onReplay: () => sourceActions++, onCut: () => sourceActions++ };
    const tree = elements(VolumeSceneGuide(props));
    const group = tree.find(node => node.props?.['aria-label'] === `Cadrages ${entry.label}`);
    assert.ok(group, `${entry.id}: actual guide exposes its editorial framings`);
    assert.equal(group.props.role, 'group');
    const buttons = elements(group).filter(node => node.type === 'button');
    const views = sceneLibraryViews(entry);
    assert.equal(buttons.length, 3);
    assert.equal(new Set(views.map(view => JSON.stringify(view.position))).size, 3);
    assert.deepEqual(views[0].position, entry.camera.position, 'Ensemble restores the original recipe view');
    for (let index = 0; index < buttons.length; index++) {
      const button = buttons[index], view = views[index];
      assert.match(button.props['aria-label'], new RegExp(view.label));
      button.props.onClick();
      assert.deepEqual(frames[index], view, 'the actual button sends its camera framing through the existing callback');
      assert.ok([...view.position, ...view.target, view.fov].every(Number.isFinite));
      assert.ok(view.position[1] >= 0.8 && view.fov >= 12 && view.fov <= 90);
    }
    assert.deepEqual(scene, before); assert.equal(sourceActions, 0, 'views never seek time, replay or ignite');
    const disabled = elements(VolumeSceneGuide({ ...props, disabled: true }))
      .find(node => node.props?.['aria-label'] === `Cadrages ${entry.label}`);
    for (const button of elements(disabled).filter(node => node.type === 'button')) {
      assert.equal(button.props.disabled, true); button.props.onClick();
    }
    assert.equal(frames.length, 3, 'busy scene operations cannot reframe through a stale handler');
    const absent = elements(VolumeSceneGuide({ ...props, onApplyFrame: undefined }));
    assert.ok(!absent.some(node => node.props?.['aria-label'] === `Cadrages ${entry.label}`));
  }
  assert.equal(VolumeSceneGuide({ scene: { emitters: [] }, disabled: false }), null);
  console.log('[scene-library-views] PASS: actual three-view buttons for each guided recipe, camera-only callback, original overview, busy guard and no scene/source/time mutation. Native framing reviewed separately.');
} finally { await vite.close(); }
