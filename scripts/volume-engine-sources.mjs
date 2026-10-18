/**
 * Static contracts inspect the VolumeFireEngine facade plus extracted
 * prototype modules. Keeping an explicit list prevents a modularization
 * from silently dropping tokens from engine-only checks.
 */
export const VOLUME_ENGINE_SOURCE_PATHS = Object.freeze([
  'src/volume/VolumeFireEngine.ts',
  'src/volume/AlphaCoverageCapture.ts',
  'src/volume/frozenRendererFrames.ts',
  'src/volume/volumeEngineHelpers.ts',
  'src/volume/volumeEngineConstants.ts',
  'src/volume/volumeCamera.ts',
  'src/volume/emptySpaceSkip.ts',
  'src/volume/coarseDensityOccupancy.ts',
  'src/volume/engine/volumeEmitterSceneOps.ts',
  'src/volume/engine/volumeCollisionFieldOps.ts',
  'src/volume/engine/volumeDiagnosticOps.ts',
  'src/volume/engine/volumeRenderOps.ts',
  'src/volume/engine/volumeSimulationStepOps.ts',
  'src/volume/engine/volumeFlameOps.ts',
  'src/volume/engine/volumeFlameOpticalOps.ts',
  'src/volume/engine/volumeFlameReconstructionOps.ts',
  'src/volume/engine/volumeFlameDomainOps.ts',
  'src/volume/engine/volumeFlameBoundsFusionOps.ts',
  'src/volume/engine/volumeFlowForceOps.ts',
  'src/volume/engine/volumeDirectionalSourceOps.ts',
  'src/volume/engine/volumeSceneLightOps.ts',
  'src/volume/engine/volumeInteractionOps.ts',
  'src/volume/engine/volumeEngineHost.ts',
]);

export function readVolumeEngineSources(read) {
  return VOLUME_ENGINE_SOURCE_PATHS.map((path) => read(path)).join('\n');
}

export async function readVolumeEngineSourcesAsync(read) {
  return (await Promise.all(VOLUME_ENGINE_SOURCE_PATHS.map((path) => read(path)))).join('\n');
}
