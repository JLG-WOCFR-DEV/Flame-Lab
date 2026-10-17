import { DEFAULT_VOLUME_CONTROLS } from '/src/components/volumeControlConfig.ts';
import { controlsForVolumeQuality } from '/src/hooks/volumeSceneWorkspaceModel.ts';
import { createSceneLibrarySnapshot, sceneLibraryEntry, verifySceneLibraryAsset } from '/src/workbench/sceneLibrary.ts';
import { SCENE_LIBRARY_ASSETS } from '/src/workbench/sceneLibraryAssets.ts';
import { runCancellableBakeTick } from '/src/volume/bakeCancellation.ts';
import { runBakeCheckpointCase } from './flame-bake-checkpoint-probes.mjs';
export async function probeGuidedFramingBake(c, kind) {
  const e = c.engine;
  const result = await runBakeCheckpointCase(c, kind, {
    cache: false, failures: false, sequenceOptions: { frameCount: 2, startTime: 3, fps: 4, seed: 20261017 },
    prepareCase: async () => {
      e.clearInteractionParticlePool();
      const meta = SCENE_LIBRARY_ASSETS[kind], entry = sceneLibraryEntry(kind);
      const file = await verifySceneLibraryAsset(kind, await (await fetch('/scene-library/' + meta.fileName)).arrayBuffer());
      const controls = controlsForVolumeQuality(DEFAULT_VOLUME_CONTROLS, c.quality);
      const snapshot = createSceneLibrarySnapshot(entry, controls, c.quality, { id: 'guided-bake-' + kind, files: [file] }, '0.6.6-alpha.3');
      Object.assign(snapshot.document.controls, { paused: true, qualityPolicy: 'fixed', temporalDenoise: false });
      await e.restoreSceneSessionSnapshot(snapshot, { replaceExisting: true, restoreFields: false, announce: false });
      Object.assign(c.controls, snapshot.document.controls); e.applyControls({ ...c.controls }, false);
      e.setFlameOptions({ enabled: false, activeBox: false }); e.setFlameRenderOptions({ enabled: false });
      e.applyCameraPose({ ...entry.camera, freeFly: false });
      if (e.curlNoiseDirty) { await e.renderer.computeAsync(e.computeCurlNoisePass); e.curlNoiseDirty = false; }
      for (let i = 0; i < 360; i++) await runCancellableBakeTick(e.renderer, undefined, () => {
        const t = e.simulationTime + 1 / 120; e.processEmitterTimeline(c.controls, t); e.simulationTime = t;
        e.updateTemporalUniforms(t); e.updateCollisionMotionUniforms(1 / 120); e.encodeSimulationStep(c.controls);
        e.updateEmitterLighting(c.controls, 1 / 120); e.updateInteractionParticles(1 / 120);
      });
      e.uRenderFrameIndex.value = 20261010 % 65536;
    },
  });
  if (result.beforeImage !== result.afterImage) throw Error(kind + ' image not restored after bake');
  return { ...result, imagesIdentical: true, scope: 'Current cold recipe, active at3s; deterministic capture with temporal mean off, checkpoint and12step continuation. No performance or physics claim.' };
}
