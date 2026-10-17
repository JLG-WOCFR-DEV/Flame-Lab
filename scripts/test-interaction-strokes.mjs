#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  DEFAULT_VOLUME_INTERACTION_SETTINGS,
  INTERACTION_POINT_QUANTUM,
  MAX_INTERACTION_POINTS_PER_STROKE,
  MAX_QUEUED_INTERACTION_STROKES,
  appendInteractionStrokePoint,
  createInteractionStroke,
  enqueueInteractionStroke,
  interactionSeedFromId,
  interactionPointForFlamethrower,
  flamethrowerFillLight,
  flamethrowerStreamLength,
  interactionPointForWorldBounds,
  nextInteractionToolIndex,
  quantizeWorldPoint,
  sanitizeVolumeInteractionSettings,
  volumeInteractionToolOrder,
} from '../src/interactions/interactionStroke.ts';
import {
  attachVolumeInteractionOps,
  volumeInteractionOps,
} from '../src/volume/engine/volumeInteractionOps.ts';

class InteractionHost {}
attachVolumeInteractionOps(InteractionHost);
assert.equal(InteractionHost.prototype.pickInteractionTarget, volumeInteractionOps.pickInteractionTarget);

assert.deepEqual(
  volumeInteractionToolOrder(),
  ['select', 'ignition', 'match', 'water', 'breath', 'liquid-fuel', 'flamethrower'],
);
assert.equal(nextInteractionToolIndex(0, 'ArrowLeft'), 6);
assert.equal(nextInteractionToolIndex(6, 'ArrowRight'), 0);
assert.equal(nextInteractionToolIndex(2, 'Home'), 0);
assert.equal(nextInteractionToolIndex(0, 'End'), 6);

assert.deepEqual(sanitizeVolumeInteractionSettings({ radius: -3, amountPerSecond: Infinity }), {
  cameraShake: false,
  radius: 0.05,
  amountPerSecond: DEFAULT_VOLUME_INTERACTION_SETTINGS.amountPerSecond,
});
assert.deepEqual(sanitizeVolumeInteractionSettings({ radius: 99, amountPerSecond: 99 }), {
  cameraShake: false,
  radius: 3,
  amountPerSecond: 4,
});
assert.deepEqual(quantizeWorldPoint([INTERACTION_POINT_QUANTUM * 1.49, 0, 0]), {
  x: INTERACTION_POINT_QUANTUM,
  y: 0,
  z: 0,
});
assert.equal(quantizeWorldPoint([Number.NaN, 0, 0]), null);
assert.equal(interactionSeedFromId('stroke-1'), interactionSeedFromId('stroke-1'));
assert.notEqual(interactionSeedFromId('stroke-1'), interactionSeedFromId('stroke-2'));
assert.deepEqual(
  interactionPointForWorldBounds([1, 2, 3], [4, 6, 8], 0.4),
  [1, 5.06, 3],
  'keyboard application must target the upper surface, not the solid center',
);

let stroke = createInteractionStroke({
  id: 'stroke-1',
  kind: 'water',
  startedAtSimulationTime: 1.25,
  targetEmitterId: 'emitter-001',
  radius: 0.4,
  amountPerSecond: 1,
  point: [0, 0, 0],
});
assert.ok(stroke);
assert.equal(stroke.points.length, 1);
assert.equal(appendInteractionStrokePoint(stroke, [0.001, 0, 0]).outcome, 'too-close');
const appended = appendInteractionStrokePoint(stroke, [0.08, 0, 0]);
assert.equal(appended.outcome, 'appended');
stroke = appended.stroke;
assert.equal(stroke.points.length, 2);
assert.equal(appendInteractionStrokePoint(stroke, [Infinity, 0, 0]).outcome, 'invalid');

for (let index = stroke.points.length; index < MAX_INTERACTION_POINTS_PER_STROKE; index += 1) {
  const result = appendInteractionStrokePoint(stroke, [index * 0.08, 0, 0]);
  assert.equal(result.outcome, 'appended');
  stroke = result.stroke;
}
assert.equal(stroke.points.length, MAX_INTERACTION_POINTS_PER_STROKE);
assert.equal(appendInteractionStrokePoint(stroke, [99, 0, 0]).outcome, 'capacity-reached');

const nozzle = interactionPointForFlamethrower([0, 1, -2], [0, 0, 1], [0, 1, 4]);
assert.ok(nozzle[2] > -2 && nozzle[2] < 4, 'the jet origin sits between camera and hit');
assert.ok(flamethrowerStreamLength(nozzle, [0, 1, 4]) > 2, 'the cone must reach the aimed surface');
const jet = createInteractionStroke({
  id: 'jet-1',
  kind: 'flamethrower',
  startedAtSimulationTime: 0.5,
  radius: 0.4,
  amountPerSecond: 1,
  point: nozzle,
  direction: [0, 0, 1],
  streamLength: flamethrowerStreamLength(nozzle, [0, 1, 4]),
});
assert.ok(jet);
assert.equal(jet.targetEmitterId, undefined);
assert.ok(jet.direction);
assert.equal(jet.direction.z, 1);
assert.ok((jet.streamLength ?? 0) > 2);
const fill = flamethrowerFillLight(jet);
assert.ok(fill, 'a held jet carries a visual fill light');
assert.ok(fill.z > nozzle[2], 'the fill light sits along the stream, not at the nozzle');
assert.ok(fill.intensity > 10 && fill.distance > 6);
assert.equal(flamethrowerFillLight({ ...jet, kind: 'water' }), null);

const closeStroke = createInteractionStroke({
  id: 'stroke-2',
  kind: 'water',
  startedAtSimulationTime: 1.4,
  targetEmitterId: 'emitter-001',
  radius: 0.4,
  amountPerSecond: 1,
  point: [3, 0, 0],
});
assert.ok(closeStroke);
const coalesced = enqueueInteractionStroke([closeStroke], {
  ...closeStroke,
  id: 'stroke-3',
  startedAtSimulationTime: 1.5,
  points: [{ x: 4, y: 0, z: 0 }],
});
assert.equal(coalesced.outcome, 'coalesced');
assert.equal(coalesced.queue.length, 1);
assert.equal(coalesced.queue[0].points.length, 2);

const fullQueue = Array.from({ length: MAX_QUEUED_INTERACTION_STROKES }, (_, index) => ({
  ...closeStroke,
  id: `queue-${index}`,
  kind: index % 2 === 0 ? 'ignition' : 'liquid-fuel',
  startedAtSimulationTime: index + 10,
}));
const rejected = enqueueInteractionStroke(fullQueue, {
  ...closeStroke,
  id: 'overflow',
  kind: 'water',
  startedAtSimulationTime: 99,
});
assert.equal(rejected.outcome, 'rejected-capacity');
assert.equal(rejected.queue.length, MAX_QUEUED_INTERACTION_STROKES);
assert.equal(rejected.queue[0].id, 'queue-0');

const [interactionSurfaceSource, interactionPaletteSource, interactionSettingsSource] = await Promise.all([
  readFile(
    new URL('../src/components/ViewportInteractionSurface.tsx', import.meta.url),
    'utf8',
  ),
  readFile(
    new URL('../src/components/ViewportInteractionPalette.tsx', import.meta.url),
    'utf8',
  ),
  readFile(new URL('../src/components/ViewportInteractionSettings.tsx',import.meta.url),'utf8'),
]);
for (const token of [
  "event.button === 2",
  "surface.dataset.cameraOverride = 'secondary'",
  'surface.setPointerCapture(event.pointerId)',
  'volumeRef.current?.panCameraByViewportDelta(',
  'secondary.surface.clientHeight',
  'onContextMenu={(event) => event.preventDefault()}',
  "window.addEventListener('blur', handleBlur)",
  'onCommit(stroke)',
  'committedPointCountRef.current',
  'TOOL_LIVE_NOTICE[tool]',
  'sustain: true',
  'releaseInteractionSustain',
  'commitLiveStroke',
]) {
  assert.match(interactionSurfaceSource, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
}
for (const token of [
  'aria-labelledby={radiusLabelId}',
  "aria-valuetext={`${settings.radius.toFixed(2)} ${tool==='match'?'unités monde':'mètres'}`}",
  "aria-keyshortcuts={tool === item.id ? 'I' : undefined}",
]) {
  assert.match(interactionPaletteSource+interactionSettingsSource, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
}

const toolItems = [...interactionPaletteSource.matchAll(/id: '([^']+)', label: '([^']+)', icon: '[^']+', tip: '([^']+)'/g)];
assert.equal(toolItems.length, 7);
for (const [, id, label, tip] of toolItems) {
  assert.ok(tip.toLocaleLowerCase('fr').includes(label.toLocaleLowerCase('fr')), `${id}: visible label stays in the accessible name`);
}
assert.match(interactionPaletteSource, /aria-label=\{item\.tip\}/);
assert.match(interactionPaletteSource, /<span>\{item\.label\}<\/span>/);
assert.match(interactionPaletteSource, /Eau — Étouffe visuellement — pas une extinction physique/);
assert.match(interactionPaletteSource, /Carburant — Déposer un film visible au sol\. Il ne s’enflamme pas tout seul\./);
assert.match(interactionPaletteSource, /Lance — Maintenir pour projeter un jet enflammé vers la cible\./);

console.log('[interaction-strokes:behavior] quantification, resampling, navigation, file bornée et pan caméra secondaire vérifiés.');
