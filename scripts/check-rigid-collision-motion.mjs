import { readVolumePanelSources } from './volume-panel-sources.mjs';
import { readAppShellSources } from './app-shell-sources.mjs';
import fs from 'node:fs';
import { readVolumeEngineSources } from './volume-engine-sources.mjs';

function read(path) {
  return fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
}

function requireTokens(source, label, tokens) {
  for (const token of tokens) {
    if (!source.includes(token)) throw new Error(`${label} missing token: ${token}`);
  }
}

const core = read('src/volume/rigidCollisionMotion.ts');
const engine = readVolumeEngineSources(read);
const controls = readVolumePanelSources(read);
const types = read('src/types.ts');
const scene = read('src/scene/sceneDocument.ts');
const report = read('src/diagnostics/exportVolumeReport.ts');
const app = readAppShellSources(read);
const viewport = read('src/components/VolumeFireViewport.tsx');
const apertureCalibration = read('src/diagnostics/apertureCalibration.ts');

requireTokens(core, 'rigidCollisionMotion.ts', [
  'RIGID_COLLISION_MOTION_METHOD',
  'RIGID_COLLISION_APERTURE_METHOD',
  'createRigidCollisionPose',
  'computeAngularVelocity',
  'mapCurrentWorldPointToReference',
  'rigidWallVelocityAtPoint',
  'projectVelocityAgainstMovingWall',
]);
requireTokens(engine, 'VolumeFireEngine.ts', [
  'uCollisionMotionEnabled',
  'uCollisionCurrentToReference',
  'uCollisionReferenceToCurrent',
  'uCollisionWallLinearVelocity',
  'uCollisionWallAngularVelocity',
  'uCollisionWallCenter',
  'tryInvertMatrix4',
  'captureCollisionMotionReference',
  'updateCollisionMotionUniforms(SIMULATION_STEP)',
  'wallVelocityAtWorld',
  'mix(wallVelocityAtUVW(rightFaceUVW).x, rightFluidFlux, aperture.right)',
  'RIGID_COLLISION_MOTION_METHOD',
  'RIGID_COLLISION_APERTURE_METHOD',
  'assertStaticCollisionDiagnosticFrame',
  'La mesure de frontière collision',
  'La campagne de validation collision',
  'L’étude conservative des petites cellules',
  'Le diagnostic runtime du RHS GPU',
  'Le diagnostic de convergence de pression',
  'La référence géométrique des apertures',
  'autoRotateEmitter',
  'scriptedOwnsPose',
  'clampRigidMotionVelocities',
  'useAnalyticScriptedVelocity',
  'wallFrameWeight',
  'smoothstep(0.0, 0.2, contact)',
  'rigid-ref-scale:',
  'getCollisionCacheStatus',
  'rebuildCollisionForRigidReference',
  'diagnostic-velocity-impulse',
  'diagnostic-raw-rhs-boost',
  'seedUnprojectedVelocityForDiagnostics',
  'boostDiagnosticRawRhs',
  // Pure-write fixture: Storage3DTexture cannot sample+store the same target.
  'textureStore(this.velocityB, coord, vec4(impulse, 0))',
  'textureStore(this.pressureB, coord, vec4(boost, 0, 0, 0))',
]);
requireTokens(controls, 'VolumeControlPanel.tsx', [
  'Mouvement du solide',
  'Rigide sélectionné · warp expérimental',
  'Couplage vitesse paroi',
  'Vitesse linéaire maximale',
  'Vitesse angulaire maximale',
]);
for (const token of [
  'collisionMotionMode',
  'collisionWallCoupling',
  'collisionMaximumLinearSpeed',
  'collisionMaximumAngularSpeed',
]) {
  requireTokens(types, 'types.ts', [token]);
  requireTokens(scene, 'sceneDocument.ts', [token]);
  requireTokens(controls, 'VolumeControlPanel.tsx', [token]);
}
requireTokens(app, 'App shell', [
  'collisionMotionRequestedMode',
  'collisionMotionApertureMethod',
  'collisionMotionFallbackReason',
]);
requireTokens(report, 'exportVolumeReport.ts', [
  'schemaVersion: 25',
  'selectedRigidCollisionMotionAvailable',
  'selectedRigidCollisionUsesMovingWallVelocity',
  'selectedRigidCollisionUsesWarpedSdfAperturesNotRotatedPackedFaces',
]);
requireTokens(apertureCalibration, 'apertureCalibration.ts', [
  "collisionMotionMode: 'static'",
  "controlProfile: 'closed-all-static-clamp-v3'",
]);
const campaignRuntime = read('src/volume/rigidMotionValidationCampaign.ts');
requireTokens(viewport, 'VolumeFireViewport.tsx', [
  "collisionMotionMode: 'static'",
  'createRigidMotionCampaignRuntimeControls',
  'runBrowserBaseline',
  'prepareStaticCollisionDiagnostics',
  'rebuildCollisionForRigidReference',
]);
requireTokens(campaignRuntime, 'rigidMotionValidationCampaign.ts', [
  "collisionMotionMode: 'selected-rigid'",
  "collisionSourceMode: 'selected-emitter'",
  'autoRotateEmitter: false',
  'bloom: false',
]);

const diagnosticGuardCalls = (engine.match(/this\.assertStaticCollisionDiagnosticFrame\(/g) ?? []).length;
if (diagnosticGuardCalls < 6) {
  throw new Error(`expected at least 6 static collision diagnostic guards, found ${diagnosticGuardCalls}`);
}

const loopStart = engine.indexOf('this.renderer.setAnimationLoop');
const loopEnd = engine.indexOf('\n  assertAlive()', loopStart);
const loop = engine.slice(loopStart, loopEnd);
for (const forbidden of ['mapAsync(', 'copyTextureToBuffer(', 'getMappedRange(']) {
  if (loop.includes(forbidden)) {
    throw new Error(`per-frame animation loop must not contain ${forbidden}`);
  }
}

console.log('[rigid-motion:check] selected rigid collision warp and moving-wall contracts verified.');
