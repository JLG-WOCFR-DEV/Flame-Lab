import type { VolumeControls, VolumeQuality, VolumeSceneSessionSnapshot } from '../types.ts';
import { VOLUME_SCENE_SCHEMA_VERSION } from '../scene/sceneDocument.ts';
import { createSurfaceMaterialAuthorState } from '../interactions/materialPresets.ts';
import { createEmitterSettingsFromControls, sanitizeEmitterSettings } from '../volume/multiEmitter.ts';
import { createDirectionalSource, DIRECTIONAL_SWEEP_METHOD } from '../volume/directionalSource.ts';
import { createAuthoredFlowForce } from '../volume/authoredFlowForces.ts';
import { NEW_RECIPE_COLOR_RESPONSE } from './flameColorPresets.ts';

export type SourceRecipeId = 'animated-jet' | 'vortex' | 'impulse' | 'blown-smoke';
// New selections only; imported scenes retain their explicit world dimensions.
const SOURCE_RECIPE_HEIGHTS: Record<SourceRecipeId, number> = { 'animated-jet': 12, vortex: 6, impulse: 14, 'blown-smoke': 8 };
export const SOURCE_RECIPES: readonly { id: SourceRecipeId; label: string; description: string }[] = [
  { id: 'animated-jet', label: 'Jet animé', description: 'Un jet de feu qui balaie lentement la scène.' },
  { id: 'vortex', label: 'Vortex', description: 'Une source chaude enroulée par une force de rotation.' },
  { id: 'impulse', label: 'Impulsion', description: 'Un souffle ponctuel à deux secondes simulées.' },
  { id: 'blown-smoke', label: 'Fumée soufflée', description: 'Une source froide propulsée horizontalement.' },
];
export function sourceRecipeEntry(id: SourceRecipeId) {
  const entry = SOURCE_RECIPES.find(recipe => recipe.id === id);
  if (!entry) throw new Error('Recette de source inconnue.');
  return entry;
}
export function sourceRecipeCamera(id: SourceRecipeId) {
  const horizontal = id === 'animated-jet' || id === 'blown-smoke';
  return { position: horizontal ? [0, 3.6, 10.5] as const : [4.8, 3.2, 9.2] as const,
    target: horizontal ? [0, 3.2, 0] as const : [0, 2.7, 0] as const, fov: 42 };
}
export function sourceRecipeEmitterId(id: SourceRecipeId): string { return `source-recipe-${id}-v1`; }
/** Built-in geometry only: cold logical scene, no asset import or GPU readback. */
export function createSourceRecipeSnapshot(id: SourceRecipeId, base: VolumeControls, quality: VolumeQuality, appVersion: string): VolumeSceneSessionSnapshot {
  const entry = sourceRecipeEntry(id), smoke = id === 'blown-smoke';
  const source = createDirectionalSource();
  source.directionLocal = id === 'animated-jet' || smoke ? [1, 0, 0] : [0, 1, 0];
  source.radius = smoke ? .55 : .45; source.length = id === 'animated-jet' ? 2.2 : smoke ? 1.2 : .65; source.speed = smoke ? 3 : id === 'animated-jet' ? 10 : 3;
  if (id === 'animated-jet') source.sweep = { method: DIRECTIONAL_SWEEP_METHOD, axisLocal: [0, 1, 0], amplitudeRadians: Math.PI / 6, periodSeconds: 4, startsAt: 0 };
  const forces = [];
  if (id === 'vortex') forces.push({ ...createAuthoredFlowForce('vortex', 'recipe-vortex-v1'), name: 'Rotation du panache', center: [0, 2.5, 0] as [number, number, number], radius: 4, strength: 8, start: 0, duration: 120 });
  if (id === 'impulse') forces.push({ ...createAuthoredFlowForce('impulse', 'recipe-impulse-v1'), name: 'Souffle à 2 secondes', center: [-.7, 2.3, 0] as [number, number, number], radius: 3, strength: 8, start: 2 });
  const controls: VolumeControls = {
    ...base, ...NEW_RECIPE_COLOR_RESPONSE, bloom: !smoke && quality !== 'low', paused: true, emissionEnabled: true, simulationSpeed: 1, timelineEnabled: false, timelineClearEnabled: false,
    domainWidth: 10, domainHeight: SOURCE_RECIPE_HEIGHTS[id], domainDepth: 10, domainCenterX: 0, domainCenterZ: 0, domainBottomOffset: 0,
    studioScale: 2,
    isolateVolumeBackground: true,
    autoRotateEmitter: false, motionBoost: 0, windStrength: 0, cameraFollowEmitter: false,
    collisionsEnabled: false, collisionMotionMode: 'static', collisionSourceMode: 'all',
    flowForces: forces,
    surfaceEmissionRate: 2, smokeDensity: smoke ? 20 : 5, temperature: smoke ? 0 : 12,
    buoyancy: smoke ? 0 : 2, smokeWeight: smoke ? .05 : .02, turbulence: smoke ? .3 : 1.2,
    fireLifespan: .85, smokeLifespan: smoke ? 5 : 2.5,
    showEmitterMeshes: false, showEmitterWireframe: false, showDomainBounds: false, showFloorGrid: false,
    showWorldAxes: false, debugView: 'beauty', diagnosticGrid: false,
    embers: smoke ? 0 : .2,
    fireColorMode: 'blackbody', blackbodyTemperatureK: 4500, fireIntensity: id === 'animated-jet' ? 26 : 35,
    ...(id === 'animated-jet' ? { glowSpread: 3.5 } : {}),
    exposure: 1.25, keyLightIntensity: 65, pointLightIntensity: smoke ? 0 : 6.4, flickerAmount: smoke ? 0 : 1, teapotEmissive: 0,
    ...(smoke ? { fireIntensity: 0, pointLightIntensity: 0, keyLightIntensity: 320, shadowAmbient: .8, shadowAbsorption: .7, powderStrength: 0, smokeLifespan: 8, exposure: 1.65 } : {}),
  };
  const emitterId = sourceRecipeEmitterId(id);
  return { assets: [], document: {
    kind: 'flame-lab-volume-scene', schemaVersion: VOLUME_SCENE_SCHEMA_VERSION, appVersion, savedAt: new Date().toISOString(),
    quality, realism: { requested: 'visual-vfx-v1', modelVersion: 'visual-vfx-v1' }, fieldMigrationMode: 'reset',
    controls, simulationTime: 0, timelineClearTriggered: false, selectedEmitterId: emitterId,
    emitters: [{ id: emitterId, slot: 0, source: 'sphere', assetId: null, name: entry.label, selectedPrimitiveIds: ['0-Primitive-sphere-combustible-surface/group-0/material-0'],
      material: createSurfaceMaterialAuthorState('non-combustible-v1'),
      settings: sanitizeEmitterSettings({ ...createEmitterSettingsFromControls(controls), directionalSource: source, surfaceSampleCount: 128 }),
      lifecycle: 'burning', envelope: 1, transform: { position: id === 'animated-jet' || smoke ? [-3, 2.5, 0] : [0, 1.5, 0], quaternion: [0, 0, 0, 1], scale: [.25, .25, .25] },
      timelineIgniteTriggered: false, timelineExtinguishTriggered: false,
    }],
  } };
}
