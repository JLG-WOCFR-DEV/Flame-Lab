#!/usr/bin/env node
import { readVolumePanelSources } from './volume-panel-sources.mjs';
import { readAppShellSources } from './app-shell-sources.mjs';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readVolumeEngineSources } from './volume-engine-sources.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const helper = read('src/volume/multiEmitter.ts');
const engine = readVolumeEngineSources(read);
const types = read('src/types.ts');
const app = [
  readAppShellSources(read),
  read('src/hooks/useVolumeSceneWorkspace.ts'),
].join('\n');
const viewport = read('src/components/VolumeFireViewport.tsx');
const panel = readVolumePanelSources(read);
const report = read('src/diagnostics/exportVolumeReport.ts');
const styles = read('src/styles.css');
const failures = [];

function requireToken(source, token, label = token) {
  if (!source.includes(token)) failures.push(`contrat multi-émetteurs absent : ${label}`);
}

for (const token of [
  'MAX_VOLUME_EMITTERS = 8',
  'MIN_EMITTER_SURFACE_SAMPLES = 128',
  'allocateEmitterSampleBudget(',
  'Deterministic water-filling allocator',
  'sanitizeEmitterSettings(',
  'beginIgnition(',
  'beginExtinction(',
  'advanceEmitterLifecycle(',
]) requireToken(helper, token);

for (const token of [
  "export type VolumeEmitterLifecycleState = 'off' | 'igniting' | 'burning' | 'extinguishing'",
  'export interface VolumeEmitterSettings',
  'export interface VolumeEmitterInstanceInfo',
  'export interface VolumeEmitterSceneInfo',
  'material: SurfaceMaterialAuthorState',
  "| { id: number; kind: 'add-teapot' }",
  "| { id: number; kind: 'add-ground-flame' }",
  "| { id: number; kind: 'add-import'; files: File[]; assetId: string }",
  "| { id: number; kind: 'duplicate'; emitterId: string }",
  "| { id: number; kind: 'rename'; emitterId: string; name: string }",
  "| { id: number; kind: 'update-settings'; emitterId: string; patch: Partial<VolumeEmitterSettings> }",
  "| { id: number; kind: 'update-material'; emitterId: string; patch: Partial<SurfaceMaterialAuthorState> }",
  "| { id: number; kind: 'ignite-all' }",
  "| { id: number; kind: 'rewind-timeline' }",
  'timelineClearEnabled: boolean',
]) requireToken(types, token);

for (const token of [
  'this.emitters = new Map()',
  'this.emitterOrder = []',
  'this.surfaceSampleCapacity',
  'this.surfacePositionAttribute',
  'this.surfaceNormalAttribute',
  'this.emissionAccumulator',
  'EMISSION_FIXED_POINT = 250_000',
  'createEmitterPass(record)',
  'record.uSampleOffset = uniform(0',
  'record.uSampleCount = uniform(0',
  '.setName(`volume/emit-surface/${record.id}`)',
  'this.renderer.compute(record.emitPass, record.allocatedSampleCount)',
  'this.renderer.compute(this.resolveEmissionPass)',
  'allocateEmitterSampleBudget(requests, this.surfaceSampleCapacity)',
  'repackEmitterSamples()',
  'addTeapotEmitter(',
  'async importEmitterFiles(this: VolumeEngineCoreHost, files: File[], options: VolumeImportEmitterOptions = {})',
  'removeEmitter(this: VolumeEngineCoreHost, emitterId: string)',
  'duplicateEmitter(this: VolumeEngineCoreHost, emitterId: string)',
  'renameEmitter(this: VolumeEngineCoreHost, emitterId: string, name: string)',
  'createUniqueEmitterName(this: VolumeEngineCoreHost, sourceName: string)',
  'selectEmitter(this: VolumeEngineCoreHost, emitterId: string)',
  'setEmitterSelection(this: VolumeEngineCoreHost, emitterId: string, selectedPrimitiveIds: string[])',
  'updateEmitterSettings(this: VolumeEngineCoreHost, emitterId: string, patch: Partial<VolumeEmitterSettings>)',
  "updateEmitterMaterial(this: VolumeEngineCoreHost, emitterId: string, patch: Parameters<VolumeEngineCoreHost['updateEmitterMaterial']>[1])",
  'overrides: { ...record.material.overrides }',
  'igniteEmitter(this: VolumeEngineCoreHost, emitterId: string)',
  'extinguishEmitter(this: VolumeEngineCoreHost, emitterId: string)',
  'igniteAllEmitters(this: VolumeEngineCoreHost)',
  'extinguishAllEmitters(this: VolumeEngineCoreHost)',
  'applyEmitterTemplateToAll(this: VolumeEngineCoreHost, settings: Partial<VolumeEmitterSettings>)',
  'if (previousTimeline !== nextTimeline)',
  'processEmitterTimeline(this: VolumeEngineCoreHost, controls: VolumeControls, nextTime: number)',
  'timelineClearDispatchPending',
  'resetEmitterTimelineState()',
  "record.lifecycle = 'burning'",
  "record.lifecycle = 'off'",
  'getEmitterSceneInfo()',
  'combinedBoundsSize:',
  'activeEmitterCount:',
  'new DragControls([record.root]',
  'this.dragControls.transformGroup = true',
]) requireToken(engine, token);

const resolveOccurrences = (engine.match(/this\.renderer\.compute\(this\.resolveEmissionPass\)/g) ?? []).length;
// One call in the simulation substep path, plus an optional user-triggered
// diagnostic seed (seedUnprojectedVelocityForDiagnostics). More than two
// would risk double-resolve in production loops.
if (resolveOccurrences < 1 || resolveOccurrences > 2) {
  failures.push(`la passe de résolution partagée doit être encodée 1–2 fois (sous-pas ± seed diagnostic), trouvé ${resolveOccurrences}`);
}
if (!engine.includes('seedUnprojectedVelocityForDiagnostics') && resolveOccurrences !== 1) {
  failures.push(`sans seed diagnostic, resolveEmissionPass doit apparaître exactement une fois, trouvé ${resolveOccurrences}`);
}

for (const stale of [
  'activeEmitterRoot',
  'useTeapotFixture()',
  'selectedEmitterPrimitiveIds',
  'this.emitSurfacePass',
  'this.surfaceSampleCount)',
]) {
  if (engine.includes(stale) || viewport.includes(stale) || app.includes(stale)) {
    failures.push(`ancien contrat mono-émetteur encore présent : ${stale}`);
  }
}

for (const token of [
  "case 'add-teapot':",
  "case 'add-ground-flame':",
  "case 'add-import':",
  "case 'remove':",
  "case 'duplicate':",
  "case 'rename':",
  "case 'select':",
  "case 'set-surfaces':",
  "case 'update-settings':",
  "case 'update-material':",
  "case 'ignite':",
  "case 'extinguish':",
  "case 'ignite-all':",
  "case 'extinguish-all':",
  "case 'apply-template-all':",
  "case 'rewind-timeline':",
  'appliedCommandIdRef',
  'const commandFloor = emitterCommandRef.current.id',
  'pending.id > commandFloor',
  'appliedCommandIdRef.current = commandId',
  'Math.max(appliedCommandIdRef.current, commandId)',
]) requireToken(viewport, token);

for (const token of [
  'VolumeEmitterSceneInfo',
  "kind: 'add-teapot'",
  "kind: 'add-ground-flame'",
  "kind: 'add-primitive'",
  "kind: 'add-import'",
  "kind: 'duplicate'",
  "kind: 'rename'",
  "kind: 'update-material'",
  "kind: 'apply-template-all'",
  'onEmitterInfo={actions.setEmitterScene}',
  'fitVolumeDomainToEmitterBounds(boundsSize, boundsCenter)',
]) requireToken(app, token);

for (const token of [
  'Budget GPU partagé',
  'allocation déterministe par remplissage équitable',
  'Scène — objets et émetteurs',
  'Allumer tout',
  'Couper toutes les sources',
  'Allumer tous les émetteurs',
  'Revenir à 0 s',
  'Activer la timeline globale',
  'Programmer cet émetteur',
  'Durée d’allumage',
  'Durée de décroissance',
  'Dupliquer',
  'Renommer',
  'La timeline avance avec le temps simulé',
]) requireToken(panel, token);

for (const token of [
  'schemaVersion: 25',
  'emitterScene:',
  'allocationPolicy:',
  'sharedSurfaceSampleBuffer: true',
  'oneSharedAtomicAccumulator: true',
  'oneSharedResolvePassPerSubstep: true',
  'lifecycleState:',
  'timeline:',
  'physicalCombustion: false',
]) requireToken(report, token);

for (const token of [
  '.emitter-instance-list',
  '.lifecycle-badge',
  '.timeline-toolbar',
  '.timeline-readout',
  '.sample-budget',
  '.emitter-rename-row',
  '.scene-history-toolbar',
]) requireToken(styles, token);

if (failures.length > 0) {
  console.error('[multi-emitter:check] Échecs :');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log('[multi-emitter:check] 8 émetteurs, duplication/renommage, budget GPU partagé, accumulation commune, lifecycle et timeline fixe vérifiés.');
