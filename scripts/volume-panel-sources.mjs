/**
 * Static checks must inspect the shell and every lazy category. Keeping the
 * list here prevents a component extraction from silently weakening a UI
 * contract check.
 */
export const VOLUME_PANEL_SOURCE_PATHS = Object.freeze([
  'src/components/VolumeControlPanel.tsx',
  'src/components/volume-panel/volumePanelProps.ts',
  'src/components/volume-panel/VolumePrincipalCategory.tsx',
  'src/components/volume-panel/VolumeSelectionInspector.tsx',
  'src/components/volume-panel/VolumeDomainInspector.tsx',
  'src/components/volume-panel/VolumeSolidsInspector.tsx',
  'src/components/volume-panel/VolumeSolidsCategory.tsx',
  'src/components/volume-panel/VolumeEmittersCategory.tsx',
  'src/components/volume-panel/VolumeEmitterLayers.tsx',
  'src/components/volume-panel/VolumeLookCategory.tsx',
  'src/components/volume-panel/VolumeViewCategory.tsx',
  'src/components/volume-panel/VolumeLabCategory.tsx',
  'src/components/volume-panel/VolumeSimulationCategory.tsx',
]);

export function readVolumePanelSources(read) {
  return VOLUME_PANEL_SOURCE_PATHS.map((path) => read(path)).join('\n');
}

export async function readVolumePanelSourcesAsync(read) {
  return (await Promise.all(VOLUME_PANEL_SOURCE_PATHS.map((path) => read(path)))).join('\n');
}
