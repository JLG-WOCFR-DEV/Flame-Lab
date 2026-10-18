#!/usr/bin/env node
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ACTIVE_VERSION = '0.6.6-alpha.3';
const PROJECT_STATUS_SCHEMA = 21;
const RUNTIME_REPORT_SCHEMA = 25;
const SCENE_DOCUMENT_SCHEMA = 11;
const GEOMETRIC_REPORT_SCHEMA = 2;
const BROWSER_API_VERSION = 10;
const NEXT_MILESTONE = '0.6.6-browser-scripted-rigid-motion-campaign-validation';

const activeDocs = [
  'README.md',
  'docs/README.md',
  'docs/history/README_ETUDES_2026_10.md',
  'START_HERE.md',
  'VALIDATION.md',
  'AGENTS.md',
  'CHANGELOG.md',
  'THIRD_PARTY_NOTICES.md',
  '.github/copilot-instructions.md',
  'docs/MILESTONE_0_6_ALPHA.md',
  'docs/SHARED_FACE_APERTURE_FIELDS.md',
  'docs/GEOMETRIC_APERTURE_SOLVER_MODE.md',
  'docs/GEOMETRIC_CONTOUR_SOLVER_APERTURES.md',
  'docs/GEOMETRIC_CELL_VOLUME_FRACTIONS.md',
  'docs/POLYGON_BOOLEAN_COPLANAR_UNION.md',
  'docs/PACKED_CUTCELL_CONSISTENCY.md',
  'docs/SMALL_CELL_GPU_RHS_REDISTRIBUTION.md',
  'docs/SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md',
  'docs/PRESSURE_CONVERGENCE_DIAGNOSTICS.md',
  'docs/RIGID_MOVING_SOLIDS.md',
  'docs/RIGID_MOVING_WALL_DIAGNOSTICS.md',
  'docs/RIGID_MOTION_VALIDATION_CAMPAIGN.md',
  'docs/SMALL_CELL_STATE_REDISTRIBUTION_REFERENCE.md',
  'docs/GEOMETRIC_FACE_FRACTIONS_REFERENCE.md',
  'docs/FACE_APERTURE_PRESSURE_PROJECTION.md',
  'docs/APERTURE_CALIBRATION_AND_CPU_ORACLE.md',
  'docs/SOLID_VOXELIZATION_AND_COLLISIONS.md',
  'docs/COLLISION_RUNTIME_VALIDATION.md',
  'docs/BROWSER_BASELINE_AUTOMATION.md',
  'docs/VOLUME3D_RUNTIME.md',
  'docs/OBSERVABILITY.md',
  'docs/ROADMAP_ACTIVE.md',
  'docs/ETAT_ART_APPLICATIONS_FEUX_HOUDINI_2026_10_10.md',
  'docs/ROADMAP_FLAME_LAB_2026_10_10.md',
  'docs/AUDIT_FIRE_PRO_2026_10_10.md',
  'docs/ROADMAP_IA_EFFORT_2026_10_10.md',
  'docs/EXECUTION_ROADMAP_IA_2026_10_10.md',
  'docs/FORCES_R5A_2026_10_11.md',
  'docs/SOURCES_DIRECTIONNELLES_R5A_2026_10_11.md',
  'docs/COMPARAISON_PRISES_R5A_2026_10_11.md',
  'docs/PROVENANCE_SOURCES_BAKE_R5B_2026_10_11.md',
  'docs/INTEGRATION_SOURCES_R5C_2026_10_11.md',
  'docs/CALIBRATION_SOURCES_VISUELLES_R1_2026_10_11.md',
  'docs/BASELINE_ROADMAP_2026_10_10.md',
  'docs/PROTOTYPE_PROFONDEUR_R2C_2026_10_10.md',
  'docs/PROTOTYPE_ECLAIRAGE_R2D_2026_10_10.md',
  'docs/ROADMAP_INTERACTIVE_MATERIALS.md',
  'docs/BUILD_PROVENANCE.md',
  'docs/HANDOFF_GROK.md',
  'docs/HANDOFF_GROK_2026_09_08.md',
  'docs/CI_POLICY.md',
  'docs/REPRODUCIBILITY.md',
  'docs/ADR_INTERACTIVE_REALISM_LEVELS.md',
  'docs/VALIDATION_0_6_ALPHA.md',
  'docs/DEPENDENCY_STATUS.md',
  'docs/IMPLEMENTATION_STATUS.md',
  'docs/REPOSITORY_MAP.md',
  'docs/DIALKIT_HOST.md',
  'docs/SCENE_SERIALIZATION_AND_PROFILE_MIGRATION.md',
  'docs/SCENE_BUNDLE_FORMAT.md',
  'docs/CONSERVATIVE_FIELD_MIGRATION.md',
  'docs/SCENE_HISTORY_AND_ASSET_GC.md',
  'docs/MULTI_EMITTER_TIMELINE.md',
  'docs/VOLUME_DOMAIN_AND_METRICS.md',
  'docs/GLTF_IMPORT_AND_SURFACE_EMITTER.md',
  'docs/SECURITY_AND_ASSET_POLICY.md',
];

async function text(path) {
  return await readFile(join(rootDir, path), 'utf8');
}

async function json(path) {
  return JSON.parse(await text(path));
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function requirePhrases(content, phrases, label) {
  for (const phrase of phrases) {
    assert(content.includes(phrase), `${label}: phrase absente « ${phrase} »`);
  }
}

function relativeLinks(markdown) {
  const links = [];
  const pattern = /\[[^\]]*\]\(([^)]+)\)/g;
  for (const match of markdown.matchAll(pattern)) {
    const raw = match[1].trim().split(/\s+/)[0];
    if (!raw || raw.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(raw)) continue;
    const path = decodeURIComponent(raw.split('#')[0]);
    if (path) links.push(path);
  }
  return links;
}

async function main() {
  const packageJson = await json('package.json');
  const status = await json('project-status.json');
  assert.equal(packageJson.version, ACTIVE_VERSION, 'Version package inattendue');
  assert.equal(status.schemaVersion, PROJECT_STATUS_SCHEMA, 'Schema project-status inattendu');
  assert.equal(status.version, ACTIVE_VERSION, 'Version package/status incohérente');
  assert.equal(status.formats?.sceneDocumentSchema, SCENE_DOCUMENT_SCHEMA, 'Schema document scène inattendu');
  const sceneSourceVersion=Number((await text('src/scene/sceneDocument.ts')).match(/export const VOLUME_SCENE_SCHEMA_VERSION = (\d+) as const/)?.[1]);
  assert.equal(sceneSourceVersion,SCENE_DOCUMENT_SCHEMA,'Le contrat documentaire doit suivre la version source réelle');
  assert.equal(status.formats?.bakeSourceProvenanceSchema, 1, 'Schema provenance bake inattendu');
  assert.equal(status.formats?.sceneBundleSchema, 2, 'Schema bundle scène inattendu');
  assert.equal(status.formats?.runtimeReportSchema, RUNTIME_REPORT_SCHEMA, 'Schema rapport runtime inattendu');
  assert.equal(status.formats?.browserBaselineTestApiVersion, BROWSER_API_VERSION, 'Version API navigateur inattendue');
  assert.equal(status.formats?.geometricFaceFractionReportSchema, GEOMETRIC_REPORT_SCHEMA, 'Schema référence géométrique inattendu');
  assert.equal(status.formats?.smallCellStudyReportSchema, 1, 'Schema étude petites cellules inattendu');
  assert.equal(status.formats?.smallCellGpuRhsDiagnosticReportSchema, 1, 'Schema diagnostic RHS GPU inattendu');
  assert.equal(status.formats?.pressureConvergenceDiagnosticReportSchema, 1, 'Schema diagnostic convergence pression inattendu');
  assert.equal(status.formats?.rigidMotionCampaignReportSchema, 1, 'Schema campagne mouvement rigide inattendu');
  assert.equal(status.nextMilestone, NEXT_MILESTONE, 'Prochaine gate machine-readable inattendue');
  assert.equal(status.volume3d?.collisionMotion?.motionMethod, 'reference-field-rigid-warp-moving-wall-v1', 'Méthode de mouvement rigide inattendue');
  assert.equal(status.volume3d?.collisionMotion?.apertureMethod, 'warped-sdf-face-fraction-v1', 'Méthode aperture mobile inattendue');
  assert.equal(status.volume3d?.collisionMotion?.scriptedTrajectoryMethod, 'smooth-out-and-back-rigid-trajectory-v1', 'Méthode de trajectoire rigide inattendue');
  assert.equal(status.volume3d?.collisionMotion?.scriptedCampaignMethod, 'scripted-relative-wall-trajectory-campaign-v1', 'Méthode de campagne rigide inattendue');
  assert.equal(status.volume3d?.collisionMotion?.scriptedCampaignUsesSimulationTime, true, 'La campagne rigide doit utiliser le temps simulé');
  assert.equal(status.volume3d?.collisionMotion?.scriptedCampaignPerFrameReadback, false, 'La campagne rigide ne doit pas lire les volumes par frame');
  assert.equal(status.volume3d?.collisionMotion?.perFrameVoxelization, false, 'Le mouvement rigide ne doit pas voxeliser par frame');
  assert.equal(status.volume3d?.collisionMotion?.perFrameReadback, false, 'Le mouvement rigide ne doit pas lire le volume par frame');
  assert.equal(
    status.volume3d?.collisionMotion?.staticDiagnosticPolicy,
    'legacy collision, aperture, small-cell, RHS and pressure diagnostics require static mode; moving-wall-relative boundary diagnostic is user-triggered and supported in selected-rigid mode',
    'Politique des diagnostics statiques du mouvement rigide inattendue',
  );
  assert.equal(
    status.validation?.rigidCollisionStaticDiagnosticGuard,
    'six-legacy-static-diagnostic-families-reject-selected-rigid-mode-while-moving-wall-relative-diagnostic-is-supported-baseline-and-aperture-calibration-force-static-contract-passed',
    'Statut de la garde des diagnostics statiques inattendu',
  );

  for (const path of activeDocs) {
    assert(await exists(path), `Document actif absent : ${path}`);
  }

  requirePhrases(await text('README.md'), [ACTIVE_VERSION, NEXT_MILESTONE], 'README');

  // Les contrats historiques du README restent exigés dans son archive intégrale.
  requirePhrases(await text('docs/history/README_ETUDES_2026_10.md'), [
    ACTIVE_VERSION,
    'Campagne scriptée de mouvement rigide',
    'smooth-out-and-back-rigid-trajectory-v1',
    'scripted-relative-wall-trajectory-campaign-v1',
    'RIGID_MOTION_VALIDATION_CAMPAIGN.md',
    'rigid-motion-campaign:behavior',
    'Solide rigide mobile sélectionné',
    'reference-field-rigid-warp-moving-wall-v1',
    'warped-sdf-face-fraction-v1',
    'Les diagnostics historiques fondés sur la pose collision statique sont bloqués pendant le mode mobile',
    'RIGID_MOVING_SOLIDS.md',
    'RIGID_MOVING_WALL_DIAGNOSTICS.md',
    'warped-reference-sdf-relative-moving-wall-flux-v1',
    'rigid-motion-diagnostic:behavior',
    'rigid-motion:behavior',
    'Oracle conservatif pour les petites cellules',
    'open-face-priority-overlapping-neighborhood-v1',
    'equal-ownership-weighted-state-redistribution-v1',
    'Redistribution GPU expérimentale du RHS',
    'Diagnostic de convergence de pression',
    'same-rhs-same-warm-start-jacobi-iteration-sweep-v1',
    'lowest-iteration-within-residual-floor-tolerance-v1',
    'PRESSURE_CONVERGENCE_DIAGNOSTICS.md',
    'Diagnostic runtime du RHS GPU',
    'same-rhs-same-warm-start-jacobi-iteration-sweep-v1',
    'lowest-iteration-within-residual-floor-tolerance-v1',
    'dual-mode-rgba16f-runtime-rhs-conservation-pressure-residual-v1',
    'threejs-linear-rgba8-clamp-to-edge-cpu-mirror-v1',
    'SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md',
    'PRESSURE_CONVERGENCE_DIAGNOSTICS.md',
    'pressure-convergence:behavior',
    'open-face-weighted-pressure-rhs-gather-v1',
    'Le **clamp reste le mode par défaut**',
    'Le solveur GPU expérimental reste distinct de cet oracle',
    'SMALL_CELL_GPU_RHS_REDISTRIBUTION.md',
    'geometric-cutcell',
    'shared-face-boolean-union-divergence-volume-v2',
    'plane-contour-even-odd-boolean-union-shared-face-v2',
    'vertical-decomposition-even-odd-or-union-v1',
    'rgba8-shared-face-cell-volume-operator-consistency-v1',
    'fallback automatique vers `sdf`',
    '`schemaVersion: 25`',
    '`schemaVersion: 2`',
    'apiVersion: 10',
    NEXT_MILESTONE,
  ], 'README historique');

  requirePhrases(await text('docs/ADR_INTERACTIVE_REALISM_LEVELS.md'), [
    'visual-vfx-v1',
    'surface-causal-v1',
    'reactive-volume-v1',
    'requestedRealism',
    'activeRealism',
    'fallbackReason',
    'interactiveMaterialsEnabled = false',
    'aucun readback volumique par frame',
    '0.6.6-browser-scripted-rigid-motion-campaign-validation',
  ], 'ADR réalisme interactif');

  requirePhrases(await text('docs/ROADMAP_INTERACTIVE_MATERIALS.md'), [
    'ADR_INTERACTIVE_REALISM_LEVELS.md',
    'Visuel',
    'Matériau',
    'Réactif',
    'requestedRealism',
    'activeRealism',
    'fallbackReason',
    'N0',
    'M9',
  ], 'Roadmap matières interactives');

  requirePhrases(await text('START_HERE.md'), [
    ACTIVE_VERSION,
    'RIGID_MOTION_VALIDATION_CAMPAIGN.md',
    'smooth-out-and-back-rigid-trajectory-v1',
    'scripted-relative-wall-trajectory-campaign-v1',
    'rigid-motion-campaign:behavior',
    'RIGID_MOVING_SOLIDS.md',
    'RIGID_MOVING_WALL_DIAGNOSTICS.md',
    'warped-reference-sdf-relative-moving-wall-flux-v1',
    'Rigide sélectionné · warp expérimental',
    'warped-sdf-face-fraction-v1',
    'rigid-motion:behavior',
    'GEOMETRIC_CELL_VOLUME_FRACTIONS.md',
    'POLYGON_BOOLEAN_COPLANAR_UNION.md',
    'PACKED_CUTCELL_CONSISTENCY.md',
    'SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md',
    'PRESSURE_CONVERGENCE_DIAGNOSTICS.md',
    'pressure-convergence:behavior',
    'SMALL_CELL_STATE_REDISTRIBUTION_REFERENCE.md',
    'fallback automatique vers `sdf`',
    '`schemaVersion: 25`',
    '`schemaVersion: 2`',
    NEXT_MILESTONE,
  ], 'START_HERE');

  requirePhrases(await text('docs/MILESTONE_0_6_ALPHA.md'), [
    ACTIVE_VERSION,
    'warped-reference-sdf-relative-moving-wall-flux-v1',
    'reference-field-rigid-warp-moving-wall-v1',
    'warped-sdf-face-fraction-v1',
    'u_wall(x) = v + omega × (x - c)',
    'RIGID_MOVING_SOLIDS.md',
    'requestedMode = geometric-cutcell',
    'activeMode    = sdf',
    'plane-contour-even-odd-boolean-union-shared-face-v2',
    'shared-face-boolean-union-divergence-volume-v2',
    'rgba8-shared-face-cell-volume-operator-consistency-v1',
    'open-face-priority-overlapping-neighborhood-v1',
    'equal-ownership-weighted-state-redistribution-v1',
    'open-face-weighted-pressure-rhs-gather-v1',
    'dual-mode-rgba16f-runtime-rhs-conservation-pressure-residual-v1',
    'threejs-linear-rgba8-clamp-to-edge-cpu-mirror-v1',
    'volume/divergence-raw',
    'volume/divergence-finalize',
    'schemaVersion 25',
  ], 'MILESTONE');

  requirePhrases(await text('docs/RIGID_MOTION_VALIDATION_CAMPAIGN.md'), [
    ACTIVE_VERSION,
    'smooth-out-and-back-rigid-trajectory-v1',
    'scripted-relative-wall-trajectory-campaign-v1',
    'calibrated-relative-wall-thresholds-macos-metal-v1',
    'provisional-relative-wall-thresholds-v1',
    'temps simulé',
    'readbacks ponctuels',
    'schemaVersion: 25',
    'apiVersion: 10',
    NEXT_MILESTONE,
  ], 'RIGID_MOTION_VALIDATION_CAMPAIGN');

  requirePhrases(await text('docs/SHARED_FACE_APERTURE_FIELDS.md'), [
    ACTIVE_VERSION,
    'sdf-shared-positive-faces-rgba8',
    'geometric-supersampled-occupancy-2x',
    'geometric-contour',
    'geometric-cutcell',
    'shared-face-boolean-union-divergence-volume-v2',
    'faceApertureFallbackApplied',
    'douze octets par voxel collision',
  ], 'SHARED_FACE_APERTURE_FIELDS');

  requirePhrases(await text('docs/GEOMETRIC_APERTURE_SOLVER_MODE.md'), [
    ACTIVE_VERSION,
    'requestedMode = geometric-contour',
    'activeMode = sdf',
    'packedApertures RGBA8',
    'référence indépendante',
  ], 'GEOMETRIC_APERTURE_SOLVER_MODE');

  requirePhrases(await text('docs/GEOMETRIC_CONTOUR_SOLVER_APERTURES.md'), [
    ACTIVE_VERSION,
    'plane-contour-even-odd-scanline-8x-v1',
    'Le runtime repasse automatiquement à `sdf`',
    'faceApertureFallbackApplied = true',
    'plane-contour-even-odd-boolean-union-shared-face-v2',
    '`schemaVersion: 25`',
  ], 'GEOMETRIC_CONTOUR_SOLVER_APERTURES');

  requirePhrases(await text('docs/GEOMETRIC_CELL_VOLUME_FRACTIONS.md'), [
    ACTIVE_VERSION,
    'shared-face-boolean-union-divergence-volume-v2',
    'théorème de la divergence',
    'median',
    'requestedMode = geometric-cutcell',
    '`schemaVersion: 25`',
    'rgba8-shared-face-cell-volume-operator-consistency-v1',
    'npm run cutcell:behavior',
  ], 'GEOMETRIC_CELL_VOLUME_FRACTIONS');

  requirePhrases(await text('docs/POLYGON_BOOLEAN_COPLANAR_UNION.md'), [
    ACTIVE_VERSION,
    'plane-contour-even-odd-boolean-union-shared-face-v2',
    'vertical-decomposition-even-odd-or-union-v1',
    'union booléenne **2D par face**',
    'npm run polygon-boolean:behavior',
  ], 'POLYGON_BOOLEAN_COPLANAR_UNION');

  requirePhrases(await text('docs/PACKED_CUTCELL_CONSISTENCY.md'), [
    ACTIVE_VERSION,
    'rgba8-shared-face-cell-volume-operator-consistency-v1',
    '131 072 cellules',
    '`schemaVersion: 25`',
    'npm run cutcell-packed:behavior',
  ], 'PACKED_CUTCELL_CONSISTENCY');

  requirePhrases(await text('docs/GEOMETRIC_FACE_FRACTIONS_REFERENCE.md'), [
    ACTIVE_VERSION,
    'plane-contour-even-odd-boolean-union-shared-face-v2',
    'vertical-decomposition-even-odd-or-union-v1',
    '`schemaVersion: 2`',
    'activeSolverComparison',
    'packedApertures',
    'runGeometricApertureReference',
  ], 'GEOMETRIC_FACE_FRACTIONS_REFERENCE');

  requirePhrases(await text('docs/SMALL_CELL_GPU_RHS_REDISTRIBUTION.md'), [
    ACTIVE_VERSION,
    'open-face-weighted-pressure-rhs-gather-v1',
    'volume/divergence-raw',
    'volume/divergence-finalize',
    'small-cell-gpu:behavior',
    'schemaVersion: 25',
    NEXT_MILESTONE,
  ], 'SMALL_CELL_GPU_RHS_REDISTRIBUTION');

  requirePhrases(await text('docs/SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS.md'), [
    ACTIVE_VERSION,
    'dual-mode-rgba16f-runtime-rhs-conservation-pressure-residual-v1',
    'threejs-linear-rgba8-clamp-to-edge-cpu-mirror-v1',
    'velocityB',
    'textureCount',
    'schemaVersion: 25',
    'apiVersion: 10',
    'small-cell-gpu-diagnostic:behavior',
    'Le **clamp reste le mode par défaut**',
  ], 'SMALL_CELL_GPU_RHS_RUNTIME_DIAGNOSTICS');

  requirePhrases(await text('docs/PRESSURE_CONVERGENCE_DIAGNOSTICS.md'), [
    ACTIVE_VERSION,
    'same-rhs-same-warm-start-jacobi-iteration-sweep-v1',
    'lowest-iteration-within-residual-floor-tolerance-v1',
    '2 / 4 / 6 / 8 / 12 / 16',
    'jauge additive',
    'schemaVersion: 1',
    'schemaVersion: 25',
    'apiVersion: 10',
    'pressure-convergence:behavior',
  ], 'PRESSURE_CONVERGENCE_DIAGNOSTICS');

  requirePhrases(await text('docs/RIGID_MOVING_SOLIDS.md'), [
    ACTIVE_VERSION,
    'warped-reference-sdf-relative-moving-wall-flux-v1',
    'RIGID_MOVING_WALL_DIAGNOSTICS.md',
    'reference-field-rigid-warp-moving-wall-v1',
    'Compatibilité des diagnostics existants',
    'collisionMotionMode = static',
    'La gate navigateur `0.6.6-browser-scripted-rigid-motion-campaign-validation` devra exécuter et calibrer les métriques spécifiques à la paroi mobile désormais implémentées',
    'warped-sdf-face-fraction-v1',
    'x_reference = M_reference × inverse(M_current) × x_current',
    'u_{wall}',
    'un seul émetteur sélectionné',
    'aucun readback par frame',
    'aucune revoxelisation par frame',
    NEXT_MILESTONE,
    'rigid-motion:behavior',
  ], 'RIGID_MOVING_SOLIDS');

  requirePhrases(await text('docs/RIGID_MOVING_WALL_DIAGNOSTICS.md'), [
    ACTIVE_VERSION,
    'warped-reference-sdf-relative-moving-wall-flux-v1',
    'fluide − paroi',
    'readback ponctuel',
    'RigidMotionDiagnosticsClient',
    'schemaVersion: 25',
    'apiVersion: 10',
    'rigid-motion-diagnostic:behavior',
    NEXT_MILESTONE,
  ], 'RIGID_MOVING_WALL_DIAGNOSTICS');

  requirePhrases(await text('docs/SMALL_CELL_STATE_REDISTRIBUTION_REFERENCE.md'), [
    ACTIVE_VERSION,
    'Weighted State Redistribution',
    'open-face-priority-overlapping-neighborhood-v1',
    'equal-ownership-weighted-state-redistribution-v1',
    'zero-sum-cut-cell-pressure-rhs-v1',
    'Le solveur GPU expérimental reste distinct de cet oracle',
    'open-face-weighted-pressure-rhs-gather-v1',
    'npm run small-cell:behavior',
  ], 'SMALL_CELL_STATE_REDISTRIBUTION_REFERENCE');

  requirePhrases(await text('docs/VALIDATION_0_6_ALPHA.md'), [
    ACTIVE_VERSION,
    'Garde des diagnostics statiques',
    'collisionMotionMode = selected-rigid',
    'Solide rigide mobile sélectionné',
    'warped-reference-sdf-relative-moving-wall-flux-v1',
    'rigid-motion-diagnostic:check',
    'rigid-motion-diagnostic:behavior',
    'reference-field-rigid-warp-moving-wall-v1',
    'rigid-motion:check',
    'rigid-motion:behavior',
    'fallback cut-cell → SDF',
    'polygon-boolean:behavior',
    'cutcell-packed:behavior',
    'cutcell:behavior',
    'small-cell:behavior',
    'small-cell-gpu:behavior',
    'pressure-convergence:behavior',
    'same-rhs-same-warm-start-jacobi-iteration-sweep-v1',
    '`schemaVersion: 25`',
    '`schemaVersion: 2`',
    '`apiVersion: 10`',
    NEXT_MILESTONE,
  ], 'VALIDATION_0_6_ALPHA');

  requirePhrases(await text('docs/ROADMAP_ACTIVE.md'), [
    ACTIVE_VERSION,
    'warped-reference-sdf-relative-moving-wall-flux-v1',
    'reference-field-rigid-warp-moving-wall-v1',
    'warped-sdf-face-fraction-v1',
    'v + omega × (x-c)',
    NEXT_MILESTONE,
    'Windows 11',
    'Chrome/Edge',
    'geometric-supersampled',
    'geometric-contour',
    'geometric-cutcell',
    'shared-face-boolean-union-divergence-volume-v2',
    'schemaVersion: 25',
    'open-face-priority-overlapping-neighborhood-v1',
    'equal-ownership-weighted-state-redistribution-v1',
    'open-face-weighted-pressure-rhs-gather-v1',
    'redistribute-rhs',
    'redistribute-rhs-ownership',
    'csr-ownership-weighted-pressure-rhs-gather-v1',
    'clamp-one-ring-csr-ownership-gpu-divergence-parity-v2',
    'same-rhs-same-warm-start-jacobi-iteration-sweep-v1',
    '2 / 4 / 6 / 8 / 12 / 16',
  ], 'ROADMAP_ACTIVE');

  requirePhrases(await text('docs/DIALKIT_HOST.md'), [
    'dialkit/styles.css',
    'src/styles/dialkit-host.css',
    'src/main.tsx',
    'DialKitAccessibleSliderLayer',
    '.panel-shell',
  ], 'DIALKIT_HOST');

  requirePhrases(await text('docs/OBSERVABILITY.md'), [
    ACTIVE_VERSION,
    'Mouvement rigide sélectionné',
    'warped-reference-sdf-relative-moving-wall-flux-v1',
    'flux relatif',
    'reference-field-rigid-warp-moving-wall-v1',
    'warped-sdf-face-fraction-v1',
    'mode demandé',
    'champ RGBA8 actif',
    'volumes de cellule',
    '`schemaVersion: 2`',
    '`schemaVersion: 25`',
    'Convergence de pression',
    'même warm start',
  ], 'OBSERVABILITY');

  requirePhrases(await text('CHANGELOG.md'), [
    '0.6.6-alpha.3 — campagne scriptée de mouvement rigide',
    'smooth-out-and-back-rigid-trajectory-v1',
    'scripted-relative-wall-trajectory-campaign-v1',
    'rigid-motion-campaign:behavior',
    '0.6.6-alpha.2 — diagnostic relatif à la paroi mobile',
    'warped-reference-sdf-relative-moving-wall-flux-v1',
    'rigid-motion-diagnostic:behavior',
    '0.6.6-alpha.1 — solide rigide sélectionné',
    'reference-field-rigid-warp-moving-wall-v1',
    'warped-sdf-face-fraction-v1',
    'rigid-motion:behavior',
    '0.6.6-browser-rigid-motion-validation',
    '0.6.5-alpha.4 — convergence de pression à état identique',
    'same-rhs-same-warm-start-jacobi-iteration-sweep-v1',
    'lowest-iteration-within-residual-floor-tolerance-v1',
    'pressure-convergence:behavior',
    'schemaVersion: 25',
    'apiVersion: 10',
    '0.6.5-alpha.3 — diagnostic runtime du RHS GPU',
    'dual-mode-rgba16f-runtime-rhs-conservation-pressure-residual-v1',
    'threejs-linear-rgba8-clamp-to-edge-cpu-mirror-v1',
    '0.6.5-alpha.2 — redistribution GPU expérimentale du RHS',
    'open-face-weighted-pressure-rhs-gather-v1',
    'volume/divergence-raw',
    'volume/divergence-finalize',
    'schemaVersion: 20',
    '0.6.5-alpha.1 — référence conservative des petites cellules',
    'open-face-priority-overlapping-neighborhood-v1',
    'equal-ownership-weighted-state-redistribution-v1',
    'schemaVersion: 19',
    'apiVersion: 5',
  ], 'CHANGELOG');

  const sourceReport = await text('src/diagnostics/exportVolumeReport.ts');
  requirePhrases(sourceReport, [
    'schemaVersion: 25',
    'rigidMotionBoundaryDiagnostic:',
    'rigidMotionBoundaryDiagnosticPerFrameReadback: false',
    'selectedRigidCollisionMotionAvailable: true',
    'selectedRigidCollisionUsesMovingWallVelocity',
    'selectedRigidCollisionUsesWarpedSdfAperturesNotRotatedPackedFaces',
    'collisionFaceApertureRequestedMode',
    'collisionFaceApertureFallbackApplied',
    'geometricFaceBooleanReconstruction:',
    'packedRgba8Consistency:',
    'geometricApertureReference:',
    'geometricApertureReferenceComparesSdfAndActivePackedSolverField: true',
    'collisionGeometricCutCellUsesDivergenceTheoremCellVolumes',
    'collisionGeometricCutCellUsesExactCoplanarPolygonBooleanUnion',
    'smallCellConservationStudy:',
    'smallCellStateRedistributionReferenceIsDistinctFromActiveGpuStabilization',
    'smallCellGpuPressureRhsRedistributionAvailable',
    'smallCellGpuPressureRhsRedistributionActive',
    'experimentalPressureRhsRedistribution',
    'smallCellGpuRhsDiagnostic:',
    'smallCellGpuRhsDiagnosticIsUserTriggered: true',
    'smallCellGpuRhsDiagnosticPerFrameReadback: false',
    'smallCellGpuRhsDiagnosticUsesSamePreProjectionVelocityForBothModes: true',
    'smallCellGpuRhsDiagnosticMeasuresPressureResidual: true',
    'pressureConvergenceDiagnostic:',
    'pressureConvergenceDiagnosticAvailable:',
    'pressureConvergenceDiagnosticIsUserTriggered: true',
    'pressureConvergenceDiagnosticPerFrameReadback: false',
    'pressureConvergenceDiagnosticUsesSameDivergenceForEveryIterationCount: true',
    'pressureConvergenceDiagnosticUsesSamePressureWarmStartForEveryIterationCount: true',
    'pressureConvergenceDiagnosticRestoresPressureState: true',
  ], 'RUNTIME_REPORT_SOURCE');

  let checkedLinks = 0;
  const missingLocalEvidence = [];
  for (const path of activeDocs.filter((candidate) => candidate.endsWith('.md'))) {
    const content = await text(path);
    const sourceDirectory = dirname(join(rootDir, path));
    for (const relative of relativeLinks(content)) {
      const target = resolve(sourceDirectory, relative);
      assert(target.startsWith(rootDir), `${path}: lien sortant interdit ${relative}`);
      // artifacts/ and output/ hold git-ignored local evidence: absent on a
      // clean checkout by design. Report them; every other link must exist.
      const ignoredEvidence = /^(artifacts|output)[\\/]/.test(target.slice(rootDir.length + 1));
      if (ignoredEvidence && !(await exists(target))) {
        missingLocalEvidence.push(`${path}: ${relative}`);
        continue;
      }
      assert(await exists(target), `${path}: lien local absent ${relative}`);
      checkedLinks += 1;
    }
  }

  if (missingLocalEvidence.length > 0) {
    console.warn(`[docs:check] ${missingLocalEvidence.length} preuves locales absentes (artifacts/ ou output/, ignorés par git) :`);
    for (const entry of missingLocalEvidence) console.warn(`  - ${entry}`);
  }
  console.log(
    `[docs:check] ${activeDocs.length} documents actifs, version ${ACTIVE_VERSION}, schemas runtime ${RUNTIME_REPORT_SCHEMA}/géométrique ${GEOMETRIC_REPORT_SCHEMA}, API ${BROWSER_API_VERSION} et ${checkedLinks} liens locaux vérifiés.`,
  );
}

main().catch((error) => {
  console.error(`[docs:check] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
