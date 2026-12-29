// C14: CPU mirror/admission tests. GPU compilation and look need the browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { boundedTemporalBlend, calmTemporalSample, reprojectVolumeUv, reprojectedTemporalWeight, resolveTemporalSample, TemporalHistory } from '../src/core/render/temporalBlend.ts';
import { TemporalVolumeNode } from '../src/core/render/TemporalVolumeNode.ts';
import { FlameVolumeRenderer } from '../src/core/render/FlameVolumeRenderer.ts';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { transcoder } from './refonte/c241-basis.mjs';
import { createHash } from 'node:crypto';
import { DETAIL_OCTAVE2_FREQ, DETAIL_OCTAVE2_OFFSET, DETAIL_OCTAVE2_WEIGHT, detailPhase, detailOctave2Coordinate } from '../src/core/render/flameShading.ts';
import { NOISE_FBM_PERIODS, NOISE_FBM_WEIGHTS, NOISE_SIZE, createNoiseLatticeData, createNoiseVolumeData, latticeFade, latticeLookup, sampleNoiseLattices, sampleNoiseTexture } from '../src/core/noise.ts';
import { EQUIVALENCE, campaignVerdict, captureKey, compareImages, differenceImage, equivalenceVerdict } from './refonte/c127-image-diff.mjs';
import { imageSpecNames, specs as lookSpecs } from './refonte/c127-look-specs.mjs';
import { judgeDetailNoise, legacyNoiseLattices, mirrorReadback, sweepCoordinates } from './refonte/c127-detail-noise-verdict.mjs';
import { CORRUPTIONS as DETAIL_NOISE_CORRUPTIONS } from './refonte/c127-detail-noise-parity.mjs';
import { compareFingerprints } from './refonte/c127-recipes-identity.mjs';
import { sameMarch } from './refonte/c127-march-shader.mjs';
import { uniform } from 'three/tsl';
import { OPENNESS_PATHS, OPENNESS_SAMPLES, SHOULDER_KNEE, SMOKE_LOOK, TEAR_FREQUENCY, rimColour, rimDirection, scatterAlbedo, shoulderColour, skyOpenness, smokeCoolness, tearFactor, tearPhase } from '../src/core/render/smokeLook.ts';
import { foyerPreset } from '../src/core/foyer.ts';
import { FILM_GAIN, FILM_SHUTTER, FLAME_SHEETS, SOFT_REACH, SOFT_TAPS, filmFire, filmSoftness, filmStrength, recipeSheets, sheetEmission, sheetMean, sheetsSuit, softReads } from '../src/core/render/flameSheets.ts';
import { Ambience, AMBIENCES, Weather } from '../src/core/render/ambience.ts';
import { QUARRY, blockPlaces, plainHeight, quarryGeometry } from '../src/core/render/openGrounds.ts';
import { CLEARING, PIT_TOPS, SCAN_HEIGHT, forestLayout, groundHeight, needlePlaces, pineTrunk, treePlaces } from '../src/core/render/clearingGeometry.ts';
import {
  POLAR_SHADOW, buildPolarShadowData, polarShadowPoint, polarShadowUv, seenPastOccluder, stoneContactAo,
} from '../src/core/render/polarShadows.ts';
import { windBendMain, windDetailFlutter, windSmoothCurve, windTriangleWave } from '../src/core/render/windBend.ts';
import { hearthStonePlaces } from '../src/core/render/emberBed.ts';
import { DETAIL_FLOW_MAX_SPEED, DETAIL_FLOW_PERIOD, blendFlowDetail, flowDetailWithFineOctave, clampFlowVelocity, detailFlowCoordinate, detailFlowOffset, detailFlowPhases } from '../src/core/render/detailFlow.ts';
import { DEFAULT_RENDER, EDGE_FADE_TOP_SCALE, FIRE_GLOW_SHELLS, FIRE_GLOW_TAPS, FIRE_GLOW_TINT_HEAT, TSL_ONLY_RENDER_KEYS,
  blackbodyLutCoordinate, combineDetailOctaves, edgeFadeFactor, emissionIntensity, fireGlowGather, fireGlowReceiver, fireGlowSource, fireGlowTint,
  floorShadowFactor, frozenRenderParams, henyeyGreenstein, multiScatterTerm,
  FIRE_GLOW_COOL_BAND, FIRE_GLOW_RECEIVER_FLOOR, FIRE_GLOW_RECEIVER_OFFSETS, fireGlowNeeded,
  FIRE_GLOW_BLOCK, fireGlowBlockCentre, fireGlowBlockTransmission, fireGlowPathReads,
  SHARPEN_MAX_BOOST, sharpenBlockMean, sharpenOccupancyScale, sharpenScalar,
  PYRO_BILLOW_CARVE, pyroBillowFactor, pyroCarveMultiplier, pyroEffectiveMultiScatter, pyroSmokeMask, pyroSmokeSource,
} from '../src/core/render/flameShading.ts';
import { BLACKBODY_TEMPERATURE_MAX_K, BLACKBODY_TEMPERATURE_MIN_K, blackbodyChromaticityRec709 } from '../src/shared/blackbody.ts';
import { DECOR_LIGHT_BOUNCE, DECOR_LIGHT_BOUNCE_REACH, DECOR_LIGHT_CLUSTER, DECOR_LIGHT_CLUSTER_FLOOR, DECOR_LIGHT_LIST, DECOR_LIGHT_SHARE, DECOR_LIGHT_MAX, DECOR_LIGHT_MAX_CELLS, DECOR_LIGHT_MIN_DISTANCE, DECOR_LIGHT_NORMAL_BIAS,
  decorCellTransmission, decorCluster, decorClusterDims, decorEmissionCell, decorEscape, decorGather, decorIrradiance, decorLightBlock, decorLightDims,
  decorEntryPoint, decorFieldRead, decorLightList, decorLuma, decorSurfaceLight, decorVirtualSource, decorVisibility } from '../src/core/render/decorLight.ts';
import { DecorLightField } from '../src/core/render/DecorLightField.ts';
import { RENDER_PROFILES, RENDER_PROFILE_IDS, resolveProfileRenderPatch } from '../src/core/renderProfiles.ts';
import { ULTRA_PROFILES, resolveProfileSmokeLook, resolveUltraRenderPatch, tierGlowRadiusScale } from '../src/core/render/ultraProfile.ts';
import { fireShadowConfig, fireShadowOrigin } from '../src/core/render/fireShadowMap.ts';
import { FireFieldLight } from '../src/core/render/FireFieldLight.ts';
import { showcaseHeatProfile, showcaseSlotForMesh } from '../src/core/render/showcaseLook.ts';
import { DEFAULT_DECOR_LIGHT, DEFAULT_HEAT_HAZE, PRESETS, getPreset } from '../src/core/presets.ts';
import { HAZE_AIR_REFRACTIVITY, HAZE_AMBIENT, HAZE_CONTACT_CELLS, HAZE_EDGE_BAND, HAZE_MAX_OFFSET, HAZE_RESOLUTION_SCALE, HAZE_STEPS,
  hazeBoxSpan, hazeContactWeight, hazeDepthGuard, hazeEdgeFade, hazeGridSampler, hazeIndex, hazeLookup, hazeMarch, hazeOffset, hazePixels } from '../src/core/render/heatHaze.ts';
import { HEAT_HAZE_PASS_NAME, HeatHazeField } from '../src/core/render/HeatHazeField.ts';
import { ACTIVE_SHARE, compareHaze, hazeRays } from './refonte/c126-heat-haze-verdict.mjs';
import { LUT_FILTER_STEP, blackbodyLutSample, compareField as compareDecorField, decorEmissionStored } from './refonte/c125-decor-light-verdict.mjs';
import { generateBlackbodyLut } from '../src/shared/blackbody.ts';
import { SCENE_PARAMETER_LIMITS } from '../src/core/persistence/sceneDocument.ts';
import { BLUE_VISIBILITY_EPSILON, SOOT_VISIBILITY_EPSILON, OCCUPANCY_BLOCK,
  buildOccupancy, cellVisible, dilateOccupancy, cellExitDistance, maxCoarseCrossings,
  occupancyDims, skippedSamples, skipSupportsDetail } from '../src/core/render/emptySpace.ts';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} ≠ ${expected}`);
const taps = (pixel) => Array.from({ length: 9 }, () => [...pixel]);
const identity = () => new THREE.Matrix4().elements;
const history = () => new TemporalHistory([-0.5, 0, -0.5], [1, 2, 1]);
const update = (state, matrix = identity(), options = {}) => state.update(matrix,
  options.width ?? 640, options.height ?? 450, options.time ?? 1, options.blend ?? 0.8, options.reduced ?? false);

test('linear HDR and opacity use the same exponential weight, without clamping radiance to one', () => {
  const current = [4, 2, 0.5, 0.2], previous = [8, 4, 1, 0.6];
  const neighbourhood = taps(current);
  neighbourhood[0] = [10, 10, 10, 1];
  const result = resolveTemporalSample(current, previous, neighbourhood, 0.8);
  [7.2, 3.6, 0.9, 0.52].forEach((value, i) => near(result[i], value));
  assert.deepEqual(current, [4, 2, 0.5, 0.2]);
  assert.deepEqual(previous, [8, 4, 1, 0.6]);
});

test('C219 the weave of the ray steps goes in a calm place, an edge of the flame keeps its own texel', () => {
  // Interleaved gradient noise, the fixed dither that starts each ray.
  const dither = (x, y) => (52.9829189 * ((0.06711056 * x + 0.00583715 * y) % 1)) % 1;
  const taps9 = (f, x, y) => Array.from({ length: 9 }, (_, i) => f(x + (i % 3) - 1, y + Math.floor(i / 3) - 1));
  const spread = (list) => { const mean = list.reduce((a, b) => a + b, 0) / list.length; return Math.sqrt(list.reduce((a, b) => a + (b - mean) ** 2, 0) / list.length); };
  const woven = (x, y) => { const v = 2 + 0.2 * (dither(x, y) - 0.5); return [v, v * 0.5, v * 0.1, 0.7]; };
  const before = [], after = [];
  for (let y = 10; y < 40; y += 1) for (let x = 10; x < 40; x += 1) { before.push(woven(x, y)[0]); after.push(calmTemporalSample(woven(x, y), taps9(woven, x, y))[0]); }
  assert.ok(spread(after) < spread(before) * 0.3, `weave ${spread(before)} -> ${spread(after)}`);
  const edge = (x) => (x < 20 ? [0, 0, 0, 0] : [4, 2, 0.4, 0.9]);
  for (const x of [19, 20]) assert.deepEqual(calmTemporalSample(edge(x), taps9(edge, x, 5)), edge(x), 'an edge is untouched');
  assert.deepEqual(calmTemporalSample(woven(12, 12), taps9(woven, 12, 12), 0), woven(12, 12), 'weave 0 is the picture of before');
  const empty = [0, 0, 0, 0]; assert.deepEqual(calmTemporalSample(empty, Array(9).fill(empty)), empty);
});

test('3×3 bounds clamp every history channel; a vanished flame leaves no history in empty neighbourhoods', () => {
  const current = [2, 4, 6, 0.3];
  const neighbourhood = taps(current);
  neighbourhood[8] = [3, 3, 7, 0.4]; // diagonal participates
  const result = resolveTemporalSample(current, [100, -100, 50, 1], neighbourhood, 0.8, 0);
  [2.8, 3.2, 6.8, 0.38].forEach((value, i) => near(result[i], value));
  assert.deepEqual(resolveTemporalSample([0, 0, 0, 0], [10, 8, 1, 1], taps([0, 0, 0, 0]), 0.95), [0, 0, 0, 0]);
});

test('rollback returns current exactly even with invalid unused history; weight has finite safe bounds', () => {
  const current = [5, 3, 1, 0.1];
  assert.deepEqual(resolveTemporalSample(current, [NaN, NaN, NaN, NaN], [], 0), current);
  for (const value of [NaN, Infinity, -1]) assert.equal(boundedTemporalBlend(value), 0);
  assert.equal(boundedTemporalBlend(1), 0.95);
  assert.equal(boundedTemporalBlend(0.8), 0.8);
});

test('stable jitter variance falls while exponential response and fixed colours stay correct', () => {
  const neighbourhood = taps([0, 0, 0, 0]);
  neighbourhood[0] = [2, 2, 2, 1];
  let previous = [1, 1, 1, 0.5], rawSquared = 0, resolvedSquared = 0;
  for (let frame = 0; frame < 100; frame++) {
    const value = frame % 2 ? 1.2 : 0.8;
    previous = resolveTemporalSample([value, value, value, 0.5], previous, neighbourhood, 0.8);
    if (frame >= 20) { rawSquared += (value - 1) ** 2; resolvedSquared += (previous[0] - 1) ** 2; }
  }
  assert.ok(resolvedSquared < rawSquared * 0.02);
  previous = [0, 0, 0, 0];
  for (let frame = 1; frame <= 8; frame++) {
    previous = resolveTemporalSample([1, 1, 1, 0.5], previous, neighbourhood, 0.8);
    near(previous[0], 1 - 0.8 ** frame);
  }
});

test('first frame, size/scale, simulated rewind, reduced motion and rollback all discard stale history', () => {
  const state = history();
  assert.equal(update(state), 0);
  assert.equal(update(state), 0.8);
  assert.equal(update(state, identity(), { width: 320 }), 0);
  assert.equal(update(state, identity(), { width: 320 }), 0.8);
  assert.equal(update(state, identity(), { width: 320, height: 225 }), 0);
  assert.equal(update(state, identity(), { time: 0 }), 0);
  assert.equal(update(state, identity(), { reduced: true }), 0);
  assert.equal(update(state, identity(), { reduced: true }), 0);
  assert.equal(update(state), 0);
  assert.equal(update(state), 0.8);
  assert.equal(update(state, identity(), { blend: 0 }), 0);
  assert.equal(update(state), 0);
  state.reset(); assert.equal(update(state), 0);
  // Recipe/tier rebuilds own a new state, never share the old one's samples.
  assert.equal(update(history()), 0);
});

test('translation, rotation, zoom and cumulative subpixel drift invalidate in volume pixel units', () => {
  const state = history(); update(state);
  const translated = identity(); translated[12] = 0.001; // 0.32px
  assert.equal(update(state, translated), 0.8);
  translated[12] = 0.002; assert.equal(update(state, translated), 0.8);
  translated[12] = 0.003; assert.equal(update(state, translated), 0); // cumulative 0.96px
  assert.equal(update(state, translated), 0.8);
  for (const matrix of [new THREE.Matrix4().makeRotationY(0.02), new THREE.Matrix4().makeScale(1.02, 1.02, 1)]) {
    assert.equal(update(state, matrix.elements), 0);
  }
  const crossing = identity(); crossing[15] = -1;
  assert.equal(update(state, crossing), 0);
});

test('effect bypass schedules no render, reduced motion too; owned targets/material dispose once', () => {
  const source = new THREE.Texture();
  const node = new TemporalVolumeNode({ value: source }, new THREE.PerspectiveCamera(), new THREE.Vector3(), new THREE.Vector3(1, 2, 1));
  const properties = {};
  node.setup({ getNodeProperties: () => properties, getSharedContext: () => ({}) });
  assert.equal(properties.inputNode, node.inputNode, 'outer graph renders the current volume even when resolve is bypassed');
  const events = [];
  for (const target of node.targets) target.addEventListener('dispose', () => events.push('target'));
  node.material.addEventListener('dispose', () => events.push('material'));
  const renderer = new Proxy({}, { get() { assert.fail('bypass must not access renderer'); } });
  node.prepare(1, 0, false); node.updateBefore({ renderer });
  assert.equal(node.output.value, source);
  node.prepare(1, 0.8, true); node.updateBefore({ renderer });
  assert.equal(node.output.value, source);
  node.dispose(); node.dispose(); node.updateBefore({ renderer });
  assert.deepEqual(events, ['target', 'target', 'material']);
  source.dispose();
});

test('occupancy visibility mirrors the three strict thresholds and responds to look edits', () => {
  const p = { sootExtinction: 8, heatFloor: 0.55, blueStrength: 0.03 }, h = 0.02;
  assert.equal(cellVisible(0.55, 0, 0, h, p), false);
  assert.equal(cellVisible(0.5501, 0, 0, h, p), true);
  const soot = SOOT_VISIBILITY_EPSILON / (p.sootExtinction * h);
  const reaction = BLUE_VISIBILITY_EPSILON / p.blueStrength;
  assert.equal(cellVisible(0, soot * 0.99, reaction * 0.99, h, p), false);
  assert.equal(cellVisible(0, soot * 1.01, 0, h, p), true);
  assert.equal(cellVisible(0, 0, reaction * 1.01, h, p), true);
  assert.equal(cellVisible(0, 4, 4, h, { ...p, sootExtinction: 0, blueStrength: 0 }), false);
  assert.equal(cellVisible(-1, -1, -1, h, p), false);
});

test('4³ max handles partial blocks, solids and 3³ dilation without wrapping or mutation', () => {
  const d = [17, 13, 9], cd = occupancyDims(d);
  assert.deepEqual(cd, [5, 4, 3]);
  const s = new Float32Array(d[0] * d[1] * d[2] * 4), solid = new Uint8Array(s.length / 4);
  const idx = (x, y, z) => x + d[0] * (y + d[1] * z);
  s[idx(16, 12, 8) * 4 + 1] = 1;
  solid[idx(0, 0, 0)] = 255;
  const raw = buildOccupancy(s, d, 0.1, DEFAULT_RENDER, solid);
  assert.equal(raw.reduce((a, b) => a + b), 2);
  assert.equal(raw[0], 1); assert.equal(raw.at(-1), 1);
  const dilated = dilateOccupancy(raw, cd);
  assert.equal(dilated.reduce((a, b) => a + b), 16);
  assert.equal(raw.reduce((a, b) => a + b), 2);
  const centre = new Float32Array(125); centre[62] = 1;
  assert.equal(dilateOccupancy(centre, [5, 5, 5]).reduce((a, b) => a + b), 27);
  const corner = new Float32Array(125); corner[0] = 1;
  assert.equal(dilateOccupancy(corner, [5, 5, 5]).reduce((a, b) => a + b), 8);
  assert.equal(skipSupportsDetail(7), true);
  for (const amplitude of [7.01, 8, Infinity, NaN]) assert.equal(skipSupportsDetail(amplitude), false);
  // Worst-case displacement + trilinear radius fits within one 4-cell halo.
  assert.ok(7 * 0.5 + 0.5 <= OCCUPANCY_BLOCK);
});

test('cell exit handles signed, parallel, boundary and corner rays; lattice and iteration budget stay bounded', () => {
  near(cellExitDistance([0.25, 1.5, 3.75], [1, 0, 0]), 0.75);
  near(cellExitDistance([0.25, 1.5, 3.75], [-1, 0, 0]), 0.25);
  near(cellExitDistance([0, 1, 2], [0, 0, 1]), 1);
  near(cellExitDistance([0, 1, 2], [-1, 0, 0]), 0);
  near(cellExitDistance([0.5, 0.5, 0.5], [1, -1, 1]), 0.5);
  assert.ok(Number.isFinite(cellExitDistance([0, 0, 0], [0, 0, 0])));
  for (const direction of [[1, 0, 0], [-1, 0, 0], [1, 0.7, -0.4]]) {
    const ds = 0.13, jitter = 0.37, start = [0.2, 1.2, 2.2];
    let sample = 0, iterations = 0;
    const d = [10, 10, 10];
    while (sample < 96) {
      const t = (sample + jitter) * ds;
      const p = start.map((v, a) => v + direction[a] * t);
      if (p.some((v) => v < 0 || v >= 10)) break;
      const distance = cellExitDistance(p, direction);
      const count = skippedSamples(distance, ds, 1);
      assert.ok(count >= 1);
      assert.ok(count * ds > distance);
      sample += count;
      assert.ok(++iterations <= 96 + maxCoarseCrossings(d));
    }
  }
  assert.equal(skippedSamples(0, 0.1, 1), 1);
});

test('renderer rollback dispatches only light; occupancy precedes light; owned passes dispose once', () => {
  const calls = [], owned = [];
  const solver = { grid: { dims: [16, 32, 16], cellSize: 0.1 },
    bounds: { min: new THREE.Vector3(-0.8, 0, -0.8), size: new THREE.Vector3(1.6, 3.2, 1.6) },
    scalars: new THREE.Storage3DTexture(16, 32, 16), solidMask: new THREE.Data3DTexture(), noise: new THREE.Data3DTexture(),
    uniforms: { topOpen: uniform(1), sidesOpen: uniform(1) } };
  const volume = new FlameVolumeRenderer({ renderer: { compute: (pass) => calls.push(pass.name) },
    solver, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() });
  volume.pipeline.render = () => calls.push('render');
  for (const texture of [volume.occupancyRaw, volume.occupancy]) {
    assert.deepEqual([texture.format, texture.type, texture.minFilter], [THREE.RedFormat, THREE.FloatType, THREE.NearestFilter]);
    texture.addEventListener('dispose', () => owned.push(texture.name));
  }
  // The scene pass feeds the depth clip and composite; RenderPipeline does not free it.
  for (const [name, target] of [['scene', volume.scenePass.renderTarget], ['volume', volume.volumePass.renderTarget]]) {
    target.addEventListener('dispose', () => owned.push(name));
  }
  assert.equal(volume.params.emptySpaceSkip, 1);
  // C75: neutral by default, plain uniforms, tint from the recipe's colour temperature.
  assert.deepEqual([volume.params.fireGlow, volume.params.edgeFade], [0, 0]);
  assert.deepEqual([volume.u.fireGlow.value, volume.u.fireGlowRadius.value, volume.u.edgeFade.value, volume.u.edgeFadeCells.value], [0, 14, 0, 10]);
  volume.render(1);
  fireGlowTint(DEFAULT_RENDER).forEach((value, i) => near(volume.u.fireGlowTint.value.getComponent(i), value));
  volume.setParams({ fireGlow: 0.5, edgeFade: 1, kelvinPerHeat: 950 }); volume.render(1);
  assert.deepEqual([volume.u.fireGlow.value, volume.u.edgeFade.value], [0.5, 1]);
  fireGlowTint({ ...DEFAULT_RENDER, kelvinPerHeat: 950 }).forEach((value, i) => near(volume.u.fireGlowTint.value.getComponent(i), value));
  volume.setParams({ fireGlow: 0, edgeFade: 0, kelvinPerHeat: DEFAULT_RENDER.kelvinPerHeat }); calls.length = 0;
  volume.render(1);
  assert.deepEqual(calls, ['core/occupancy-reduce', 'core/occupancy-dilate', 'core/light-volume', 'render']);
  calls.length = 0; volume.setParams({ emptySpaceSkip: 0 }); volume.render(1);
  assert.deepEqual(calls, ['core/light-volume', 'render']);
  calls.length = 0; volume.setParams({ emptySpaceSkip: 1, detailAmplitude: 8 }); volume.render(1);
  assert.deepEqual(calls, ['core/light-volume', 'render']);
  volume.dispose(); volume.dispose(); calls.length = 0; volume.render(1);
  assert.deepEqual(owned.sort(), ['core/occupancy', 'core/occupancy-raw', 'scene', 'volume']); assert.equal(calls.length, 0);
  solver.scalars.dispose(); solver.solidMask.dispose(); solver.noise.dispose();
});

// ---------------------------------------------------------------------------
// C75 — fire glow and edge fade mirrors.

const GLOW = { ...DEFAULT_RENDER, fireGlow: 1, fireGlowRadius: 6 };
const field = (fn) => (p) => ({ heat: 0, soot: 0, inside: true, ...fn(p) });

test('C75 defaults are neutral: no glow, no fade, and the Rust export keeps the frozen contract', () => {
  assert.deepEqual([DEFAULT_RENDER.fireGlow, DEFAULT_RENDER.edgeFade], [0, 0]);
  const hot = field(() => ({ heat: 3, soot: 0.5 }));
  assert.equal(fireGlowGather(hot, [8, 8, 8], DEFAULT_RENDER), 0);
  assert.deepEqual(fireGlowSource(100, 0, 1, DEFAULT_RENDER), [0, 0, 0]);
  for (const position of [[0, 0, 0], [32, 127.9, 32], [0.1, 64, 63.9]]) {
    assert.equal(edgeFadeFactor(position, [64, 128, 64], { topOpen: 1, sidesOpen: 1 }, DEFAULT_RENDER), 1);
  }
  // The projection carries exactly the fields of the Rust struct, in any order.
  const rust = readFileSync(new URL('../crates/flame-core/src/render/params.rs', import.meta.url), 'utf8');
  const struct = rust.slice(rust.indexOf('pub struct FlameRenderParams'), rust.indexOf('impl FlameRenderParams'));
  const fields = [...struct.matchAll(/pub (\w+):/g)].map((m) => m[1].replace(/_(\w)/g, (_, c) => c.toUpperCase()));
  const frozen = frozenRenderParams(DEFAULT_RENDER);
  assert.deepEqual(Object.keys(frozen).sort(), fields.sort());
  assert.deepEqual(Object.keys(DEFAULT_RENDER).filter((key) => !(key in frozen)).sort(), [...TSL_ONLY_RENDER_KEYS].sort());
  assert.equal('fireGlow' in DEFAULT_RENDER, true); // the input is not mutated
  for (const key of TSL_ONLY_RENDER_KEYS) {
    const limit = SCENE_PARAMETER_LIMITS.render[key];
    assert.ok(DEFAULT_RENDER[key] >= limit.min && DEFAULT_RENDER[key] <= limit.max, key);
  }
});

test('C75 glow neighbourhood is fixed, point-symmetric and normalised', () => {
  assert.equal(FIRE_GLOW_TAPS.length, 14);
  let total = 0;
  const radii = new Set();
  for (const tap of FIRE_GLOW_TAPS) {
    near(Math.hypot(...tap.direction), 1);
    assert.ok(FIRE_GLOW_TAPS.some((other) => other.direction.every((value, i) => Math.abs(value + tap.direction[i]) < 1e-12)
      && other.weight === tap.weight && other.fractions.every((value, i) => value === tap.fractions[i])));
    assert.equal(tap.fractions.length, FIRE_GLOW_SHELLS);
    tap.fractions.forEach((fraction, i) => {
      assert.ok(fraction > 0 && fraction <= 1 && (i === 0 || fraction > tap.fractions[i - 1]));
      radii.add(fraction.toFixed(6));
    });
    total += tap.weight * tap.fractions.length;
  }
  near(total, 1);
  assert.deepEqual([...radii].sort(), ['0.250000', '0.500000', '0.750000', '1.000000']);
  // First moment vanishes: no directional bias.
  for (let axis = 0; axis < 3; axis++) {
    near(FIRE_GLOW_TAPS.reduce((sum, tap) => sum + tap.weight * tap.direction[axis] * tap.fractions.reduce((a, b) => a + b, 0), 0), 0);
  }
});

test('C75 glow is the mean emission; outside the domain counts zero; gain and radius behave', () => {
  const uniformField = field(() => ({ heat: 1.6, soot: 0.3 }));
  near(fireGlowGather(uniformField, [20, 20, 20], GLOW), emissionIntensity(1.6, 0.3, GLOW));
  // Cold or sub-floor heat gives nothing.
  assert.equal(fireGlowGather(field(() => ({ heat: DEFAULT_RENDER.heatFloor, soot: 1 })), [20, 20, 20], GLOW), 0);
  // Half-space outside (x < 0): exactly the weights of the samples that stay inside.
  const halfSpace = (p) => ({ heat: 1.6, soot: 0.3, inside: p[0] >= 0 });
  const insideWeight = FIRE_GLOW_TAPS.reduce((sum, tap) => sum + (tap.direction[0] >= 0 ? tap.weight * FIRE_GLOW_SHELLS : 0), 0);
  near(fireGlowGather(halfSpace, [0, 20, 20], GLOW), insideWeight * emissionIntensity(1.6, 0.3, GLOW));
  assert.ok(insideWeight > 0.5 && insideWeight < 1);
  // A compact flame: seen within the radius, unseen beyond it; the mean dilutes with the radius.
  const flame = field((p) => (Math.hypot(p[0] - 20, p[1] - 20, p[2] - 20) < 2.5 ? { heat: 2, soot: 0.2 } : {}));
  const nearby = fireGlowGather(flame, [20, 24, 20], GLOW);
  assert.ok(nearby > 0);
  assert.equal(fireGlowGather(flame, [20, 30, 20], GLOW), 0);
  assert.ok(fireGlowGather(flame, [20, 30, 20], { ...GLOW, fireGlowRadius: 12 }) > 0);
  // The stored glow does not depend on the gain; the gain scales the source.
  near(fireGlowGather(flame, [20, 24, 20], { ...GLOW, fireGlow: 3 }), nearby);
});

// Block reads of a cell-wise solid mask (fine cells), as the GPU trilinear read at a block centre.
const blocks = (solidCell) => (centre) => {
  let sum = 0;
  for (const dz of [-0.5, 0.5]) for (const dy of [-0.5, 0.5]) for (const dx of [-0.5, 0.5]) {
    sum += solidCell(Math.floor(centre[0] + dx), Math.floor(centre[1] + dy), Math.floor(centre[2] + dz));
  }
  return sum / 8;
};

test('C75 solids block the glow along the path, not only at the arrival', () => {
  const flame = (p) => Math.hypot(p[0] - 20, p[1] - 20, p[2] - 20) < 2.5 ? { heat: 2, soot: 0.2 } : {};
  const origin = [21, 27, 21]; // a light-volume voxel centre: odd fine coordinates
  const open = fireGlowGather(field(flame), origin, GLOW);
  assert.ok(open > 0);
  near(fireGlowGather(field(flame), origin, GLOW, blocks(() => 0)), open);
  // A slab between the origin and the flame (cells y 23 and 24) hides it completely.
  assert.equal(fireGlowGather(field(flame), origin, GLOW, blocks((x, y) => (y === 23 || y === 24 ? 1 : 0))), 0);
  // A sparse partial solid (one cell at 0.5 per block) attenuates instead of cutting.
  const veiled = fireGlowGather(field(flame), origin, GLOW, blocks((x, y, z) => (y === 24 && x % 2 === 0 && z % 2 === 0 ? 0.5 : 0)));
  assert.ok(veiled > 0 && veiled < open);
  // An emitter inside a solid gives nothing; a solid behind the emitter changes nothing.
  const flameCells = (x, y, z) => (Object.keys(flame([x + 0.5, y + 0.5, z + 0.5])).length ? 1 : 0);
  assert.equal(fireGlowGather(field(flame), origin, GLOW, blocks(flameCells)), 0);
  near(fireGlowGather(field(flame), origin, GLOW, blocks((x, y) => (y < 14 ? 1 : 0))), open);
  // The receiver's own block is not read: a voxel touching a wall keeps the open side.
  assert.ok(fireGlowGather(field(flame), origin, GLOW, blocks((x, y) => (y === 27 ? 1 : 0))) > 0.9 * open);
});

test('reprise C75: no one-cell wall between the receiver and a sample is crossed, any direction, radius or position', () => {
  const axes = [0, 1, 2];
  let cases = 0, leaks = 0;
  for (let radius = 1; radius <= SCENE_PARAMETER_LIMITS.render.fireGlowRadius.max; radius += 1) {
    const params = { ...DEFAULT_RENDER, fireGlow: 1, fireGlowRadius: radius };
    const reach = radius + 2;
    // Receivers at two voxel centres (odd fine coordinates), far from the box faces.
    for (const origin of [[41, 41, 41], [43, 45, 47]]) for (const axis of axes) for (const sign of [-1, 1]) {
      // Wall: one cell thick, every cell of the plane `axis = wall`, from the first cell outside the
      // receiver's own block to the farthest sample. Emission only strictly behind the wall.
      const own = Math.floor(origin[axis] / 2) * 2;
      const first = sign > 0 ? own + 2 : own - 1;
      for (let step = 0; step <= reach; step += 1) {
        const wall = first + sign * step;
        const behind = (p) => (sign > 0 ? p[axis] >= wall + 1 : p[axis] < wall);
        const emitters = (p) => ({ heat: behind(p) ? 2 : 0, soot: behind(p) ? 0.2 : 0, inside: true });
        // Only the cases where a sample lies behind the wall (seen without it) say anything.
        if (!(fireGlowGather(emitters, origin, params) > 0)) continue;
        cases += 1;
        if (fireGlowGather(emitters, origin, params, blocks((...cell) => (cell[axis] === wall ? 1 : 0))) !== 0) leaks += 1;
      }
    }
  }
  assert.equal(leaks, 0, `${leaks} fuites sur ${cases} cas`);
  assert.ok(cases > 1000, `${cases} cas`);
  // The march never steps over a block: read spacing below one block for every segment length.
  for (let length = 0; length <= 48; length += 0.125) assert.ok(length / fireGlowPathReads(length) < FIRE_GLOW_BLOCK);
  assert.deepEqual(fireGlowBlockCentre([2.9, 3, -0.1]), [3, 3, -1]);
  assert.equal(fireGlowBlockTransmission(1 / 8), 0); assert.equal(fireGlowBlockTransmission(0), 1);
  near(fireGlowBlockTransmission(1 / 16), 0.5);
});

test('C75 glow source: recipe tint × gain × G × σ_t × albedo, received by cool smoke only', () => {
  const kelvin = BLACKBODY_TEMPERATURE_MIN_K + blackbodyLutCoordinate(FIRE_GLOW_TINT_HEAT, GLOW) * (BLACKBODY_TEMPERATURE_MAX_K - BLACKBODY_TEMPERATURE_MIN_K);
  const tint = blackbodyChromaticityRec709(kelvin);
  assert.deepEqual([...fireGlowTint(GLOW)], [...tint]);
  assert.ok(tint[0] > tint[1] && tint[1] > tint[2]); // warm
  const params = { ...GLOW, fireGlow: 0.4 };
  const source = fireGlowSource(5, 0, 0.3, params);
  tint.forEach((value, i) => near(source[i], value * 0.4 * 5 * params.sootExtinction * 0.3 * params.smokeAlbedo));
  assert.deepEqual(fireGlowSource(5, 0, 0, params), [0, 0, 0]);
  assert.deepEqual(fireGlowSource(5, 0, -1, params), [0, 0, 0]);
  fireGlowSource(10, 0, 0.3, params).forEach((value, i) => near(value, 2 * source[i]));
  // Receiver: full below the glow floor, none in the emitting body, smooth and monotone between.
  const floor = params.heatFloor;
  assert.equal(fireGlowReceiver(-1, params), 1); assert.equal(fireGlowReceiver(floor, params), 1);
  near(fireGlowReceiver(floor + FIRE_GLOW_COOL_BAND / 2, params), 0.5);
  assert.equal(fireGlowReceiver(floor + FIRE_GLOW_COOL_BAND, params), 0); assert.equal(fireGlowReceiver(4, params), 0);
  fireGlowSource(5, floor, 0.3, params).forEach((value, i) => near(value, source[i]));
  fireGlowSource(5, floor + FIRE_GLOW_COOL_BAND / 2, 0.3, params).forEach((value, i) => near(value, source[i] / 2));
  assert.deepEqual(fireGlowSource(5, 2, 0.3, params), [0, 0, 0]);
});

test('C75 edge fade follows the boundary flags; floor, closed and walled faces never fade', () => {
  const dims = [64, 128, 64], openAll = { topOpen: 1, sidesOpen: 1 };
  const fade = { edgeFade: 1, edgeFadeCells: 8 };
  const centre = (y) => [32, y, 32];
  // Floor: never.
  assert.equal(edgeFadeFactor(centre(0), dims, openAll, fade), 1);
  assert.equal(edgeFadeFactor(centre(0.5), dims, openAll, fade), 1);
  // Top: 0 on the face, 1 from EDGE_FADE_TOP_SCALE × width cells below, smooth and monotone between.
  assert.equal(edgeFadeFactor(centre(128), dims, openAll, fade), 0);
  assert.equal(edgeFadeFactor(centre(128 - 8 * EDGE_FADE_TOP_SCALE), dims, openAll, fade), 1);
  near(edgeFadeFactor(centre(128 - 8), dims, openAll, fade), 0.5);
  let previous = 0;
  for (let y = 128; y >= 100; y -= 0.5) {
    const value = edgeFadeFactor(centre(y), dims, openAll, fade);
    assert.ok(value >= previous && value >= 0 && value <= 1); previous = value;
  }
  // Sides: each of the four faces, width in cells; corners multiply.
  for (const position of [[0, 40, 32], [64, 40, 32], [32, 40, 0], [32, 40, 64]]) assert.equal(edgeFadeFactor(position, dims, openAll, fade), 0);
  for (const position of [[8, 40, 32], [56, 40, 32], [32, 40, 8], [32, 40, 56]]) assert.equal(edgeFadeFactor(position, dims, openAll, fade), 1);
  near(edgeFadeFactor([4, 40, 32], dims, openAll, fade), 0.5);
  near(edgeFadeFactor([4, 40, 60], dims, openAll, fade), 0.25);
  near(edgeFadeFactor([4, 120, 60], dims, openAll, fade), 0.125);
  // Corridor flags: closed ceiling never fades, open sides do.
  const corridor = { topOpen: 0, sidesOpen: 1 };
  assert.equal(edgeFadeFactor(centre(128), dims, corridor, fade), 1);
  assert.equal(edgeFadeFactor([0, 40, 32], dims, corridor, fade), 0);
  assert.equal(edgeFadeFactor([0, 40, 32], dims, { topOpen: 1, sidesOpen: 0 }, fade), 1);
  // Walled face (solid boundary cell): no fade from that face; partial solid blends.
  const walledZ = (face) => (face === 'z-' || face === 'z+' ? 1 : 0);
  assert.equal(edgeFadeFactor([32, 40, 1], dims, corridor, fade, walledZ), 1);
  assert.equal(edgeFadeFactor([0, 40, 1], dims, corridor, fade, walledZ), 0); // the open end still fades
  near(edgeFadeFactor([32, 40, 4], dims, openAll, fade, (face) => (face === 'z-' ? 0.5 : 0)), 0.75);
  // Switch and width.
  assert.equal(edgeFadeFactor(centre(128), dims, openAll, { edgeFade: 0, edgeFadeCells: 8 }), 1);
  assert.equal(edgeFadeFactor(centre(128), dims, openAll, { edgeFade: 1, edgeFadeCells: 0 }), 1);
  near(edgeFadeFactor([2, 40, 32], dims, openAll, { edgeFade: 1, edgeFadeCells: 4 }), 0.5);
});

test('C75 the gather runs only where smoke is thick enough to be lit', () => {
  // Eight reads at ±1 cell from a cell corner: each averages 2³ cells, together the 4³ block, every cell once.
  assert.equal(FIRE_GLOW_RECEIVER_OFFSETS.length, 8);
  const covered = new Map();
  for (const [x, y, z] of FIRE_GLOW_RECEIVER_OFFSETS) {
    for (const dz of [-1, 0]) for (const dy of [-1, 0]) for (const dx of [-1, 0]) {
      const key = [x + dx, y + dy, z + dz].join(',');
      covered.set(key, (covered.get(key) ?? 0) + 1);
    }
  }
  assert.equal(covered.size, 64);
  assert.ok([...covered.values()].every((count) => count === 1));
  const h = 0.014, extinction = DEFAULT_RENDER.sootExtinction;
  assert.equal(fireGlowNeeded(new Array(8).fill(0), h, extinction), false);
  // The floor is an optical thickness per cell, well above the empty-space floor.
  assert.ok(FIRE_GLOW_RECEIVER_FLOOR > SOOT_VISIBILITY_EPSILON);
  const threshold = FIRE_GLOW_RECEIVER_FLOOR / (extinction * h);
  for (const scale of [0.99, 1.01]) {
    const means = new Array(8).fill(threshold * 0.5); means[3] = threshold * scale;
    assert.equal(fireGlowNeeded(means, h, extinction), scale > 1);
  }
  // The densest block decides: negative overshoots elsewhere do not hide it, faint haze everywhere does not pass.
  assert.equal(fireGlowNeeded([-1, -1, -1, threshold * 1.01, 0, 0, 0, 0], h, extinction), true);
  assert.equal(fireGlowNeeded(new Array(8).fill(threshold * 0.9), h, extinction), false);
});

test('C76 sharpening is neutral at gain 0 and bounded both ways', () => {
  assert.equal(DEFAULT_RENDER.sharpen, 0);
  assert.ok(TSL_ONLY_RENDER_KEYS.includes('sharpen'));
  // Gain 0 returns the fine sample untouched, negative overshoots included.
  for (const [fine, low] of [[0.4, 0.1], [-0.02, 0.3], [0, 0], [2.5, 3]]) assert.equal(sharpenScalar(fine, low, 0), fine);
  // fine + gain · (fine − low) inside the bounds.
  near(sharpenScalar(1, 0.8, 1), 1.2);
  near(sharpenScalar(0.8, 1, 0.5), 0.7);
  // Lower bound: an edge is carved to 0, never inverted; empty stays empty.
  assert.equal(sharpenScalar(0.2, 1, 2), 0);
  assert.equal(sharpenScalar(0, 0.6, 1), 0);
  assert.equal(sharpenScalar(-0.1, 0.6, 1), 0);
  // Upper bound: a peak rises by SHARPEN_MAX_BOOST of itself at most, whatever the gain.
  near(sharpenScalar(1, 0, 1), 1 + SHARPEN_MAX_BOOST);
  near(sharpenScalar(1, 0.2, 2), 1 + SHARPEN_MAX_BOOST);
  // A negative low pass (advection overshoot) counts as 0.
  near(sharpenScalar(1, -0.5, 0.3), 1.3);
  // Over a grid of values the result stays in [0, max(fine, 0) · (1 + boost)].
  for (const fine of [-0.5, 0, 0.01, 0.3, 1, 4]) for (const low of [-0.5, 0, 0.2, 1, 6]) for (const gain of [0.1, 0.5, 1, 2]) {
    const out = sharpenScalar(fine, low, gain);
    assert.ok(out >= 0 && out <= Math.max(fine, 0) * sharpenOccupancyScale(gain) + 1e-12, `${fine} ${low} ${gain} → ${out}`);
  }
});

test('C76 the low pass is the 2³ block mean read at the voxel centre', () => {
  // Fine grid 8³, light volume 4³. Trilinear texture read at (c + 0.5) / 4 in fine texels.
  const value = (x, y, z) => Math.sin(1.3 * x + 0.2) + 0.7 * Math.cos(0.9 * y) * (z + 1) + 0.1 * x * z;
  const dims = 8, clampCell = (v) => Math.min(dims - 1, Math.max(0, v));
  const trilinear = (u) => {
    const t = u.map((c) => c * dims - 0.5), i = t.map(Math.floor), f = t.map((c, k) => c - i[k]);
    let sum = 0;
    for (let dz = 0; dz < 2; dz += 1) for (let dy = 0; dy < 2; dy += 1) for (let dx = 0; dx < 2; dx += 1) {
      const w = (dx ? f[0] : 1 - f[0]) * (dy ? f[1] : 1 - f[1]) * (dz ? f[2] : 1 - f[2]);
      sum += w * value(clampCell(i[0] + dx), clampCell(i[1] + dy), clampCell(i[2] + dz));
    }
    return sum;
  };
  for (const c of [[0, 0, 0], [1, 2, 3], [3, 3, 3]]) {
    near(trilinear(c.map((k) => (k + 0.5) / 4)), sharpenBlockMean(value, c));
  }
});

test('C76 the empty-space criterion keeps the margin of the sharpened peak', () => {
  const h = 0.014, p = { ...DEFAULT_RENDER, sharpen: 1 };
  assert.equal(sharpenOccupancyScale(0), 1);
  assert.equal(sharpenOccupancyScale(1), 1 + SHARPEN_MAX_BOOST);
  // A cell just under the floors is skipped at gain 0, kept once it can be sharpened above them.
  const soot = SOOT_VISIBILITY_EPSILON / (p.sootExtinction * h) / (1 + SHARPEN_MAX_BOOST / 2);
  assert.equal(cellVisible(0, soot, 0, h, DEFAULT_RENDER), false);
  assert.equal(cellVisible(0, soot, 0, h, p), true);
  const heat = p.heatFloor / (1 + SHARPEN_MAX_BOOST / 2);
  assert.equal(cellVisible(heat, 0, 0, h, DEFAULT_RENDER), false);
  assert.equal(cellVisible(heat, 0, 0, h, p), true);
  // Every sharpened value of a cell judged empty with the margin stays under the floors.
  const empty = SOOT_VISIBILITY_EPSILON / (p.sootExtinction * h) / (1 + SHARPEN_MAX_BOOST) * 0.999;
  assert.equal(cellVisible(0, empty, 0, h, p), false);
  for (const low of [0, 0.1 * empty, empty]) for (const gain of [0.5, 1, 2]) {
    assert.ok(sharpenScalar(empty, low, gain) * p.sootExtinction * h <= SOOT_VISIBILITY_EPSILON);
  }
  // Absent key: the criterion of before.
  const { sharpen: _s, ...legacy } = p;
  assert.equal(cellVisible(0, soot, 0, h, legacy), false);
});

// ---------------------------------------------------------------------------
// Hardware scaling & temporal reprojection mirrors.

test('multi-scattering, detail octaves and floor shadow are neutral by default and bounded', () => {
  assert.equal(DEFAULT_RENDER.multiScatter, 0);
  assert.equal(DEFAULT_RENDER.detailOctaves, 1);
  assert.equal(DEFAULT_RENDER.lightUpdateStride, 1);
  assert.equal(DEFAULT_RENDER.floorShadow, 0);
  // Multi-scattering at 0 matches single scattering exactly.
  for (const lightT of [0, 0.2, 0.7, 1]) for (const cosTheta of [-0.8, 0, 0.8]) {
    near(multiScatterTerm(lightT, cosTheta, 0.35, 0), lightT * henyeyGreenstein(cosTheta, 0.35));
  }
  // Positive multiScatter boosts partially occluded smoke lighting.
  assert.ok(multiScatterTerm(0.2, -0.5, 0.35, 0.65) > multiScatterTerm(0.2, -0.5, 0.35, 0));
  assert.equal(multiScatterTerm(0, 0.5, 0.35, 1), 0);
  // Detail octaves: 0 skips noise, 1 keeps low octave, 2 adds high octave.
  assert.deepEqual(combineDetailOctaves([0.4, -0.2, 0.1], [0.5, 0.5, -0.5], 0), [0, 0, 0]);
  assert.deepEqual(combineDetailOctaves([0.4, -0.2, 0.1], [0.5, 0.5, -0.5], 1), [0.4, -0.2, 0.1]);
  const oct2 = combineDetailOctaves([0.4, -0.2, 0.1], [0.5, 0.5, -0.5], 2);
  near(oct2[0], 0.4 + 0.5 * 0.38);
  // Floor shadow: neutral outside box or at strength 0, darkens inside with opaque smoke.
  assert.equal(floorShadowFactor(0.1, 0, true), 1);
  assert.equal(floorShadowFactor(0.1, 0.8, false), 1);
  assert.equal(floorShadowFactor(1, 0.8, true), 1);
  near(floorShadowFactor(0.2, 0.5, true), 0.6);
});

test('3D volume-midpoint camera reprojection preserves static UVs and tracks smooth orbit motion', () => {
  const cam1 = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 50);
  cam1.position.set(0, 1, 3); cam1.lookAt(0, 1, 0); cam1.updateMatrixWorld(); cam1.updateProjectionMatrix();
  const vp1 = new THREE.Matrix4().multiplyMatrices(cam1.projectionMatrix, cam1.matrixWorldInverse);
  const inv1 = vp1.clone().invert();
  const boxMin = [-0.5, 0, -0.5], boxSize = [1, 2, 1];
  // Static camera: exact UV identity across the viewport.
  for (const [u, v] of [[0.5, 0.5], [0.4, 0.45], [0.6, 0.55]]) {
    const sample = reprojectVolumeUv(u, v, inv1.elements, vp1.elements, boxMin, boxSize);
    assert.equal(sample.valid, true);
    assert.ok(Math.abs(sample.u - u) < 1e-6 && Math.abs(sample.v - v) < 1e-6, `${u},${v} -> ${sample.u},${sample.v}`);
  }
  // Orbit camera slightly right: previous screen position of the volume shifts right (prevU > u).
  const cam2 = cam1.clone();
  cam2.position.set(0.12, 1, 3); cam2.lookAt(0, 1, 0); cam2.updateMatrixWorld(); cam2.updateProjectionMatrix();
  const vp2 = new THREE.Matrix4().multiplyMatrices(cam2.projectionMatrix, cam2.matrixWorldInverse);
  const inv2 = vp2.clone().invert();
  const shifted = reprojectVolumeUv(0.5, 0.5, inv2.elements, vp1.elements, boxMin, boxSize);
  assert.equal(shifted.valid, true);
  assert.ok(Math.abs(shifted.u - 0.5) < 0.05 && Math.abs(shifted.v - 0.5) < 1e-4);

  // TemporalHistory.updateWithReprojection: static stays exact, moderate orbit enables reprojection, jump resets.
  const h = new TemporalHistory(boxMin, boxSize);
  const s0 = h.updateWithReprojection(vp1.elements, 640, 360, 1, 0.8, false);
  h.commitViewProjection(vp1.elements);
  assert.deepEqual([s0.weight, s0.reproject], [0, false]);
  const s1 = h.updateWithReprojection(vp1.elements, 640, 360, 1.016, 0.8, false);
  h.commitViewProjection(vp1.elements);
  assert.deepEqual([s1.weight, s1.reproject], [0.8, false]);
  // Gentle camera pan (~6 px): reprojection activates with smoothly attenuated weight instead of dropping to 0.
  const cam3 = cam1.clone();
  cam3.position.set(0.04, 1, 3); cam3.lookAt(0, 1, 0); cam3.updateMatrixWorld(); cam3.updateProjectionMatrix();
  const vp3 = new THREE.Matrix4().multiplyMatrices(cam3.projectionMatrix, cam3.matrixWorldInverse);
  const s2 = h.updateWithReprojection(vp3.elements, 640, 360, 1.033, 0.8, false);
  h.commitViewProjection(vp3.elements);
  assert.equal(s2.reproject, true);
  assert.ok(s2.weight > 0.25 && s2.weight <= 0.8, `expected attenuated reprojection weight, got ${s2.weight}`);
  // Large teleport: hard reset to 0.
  const camFar = cam1.clone();
  camFar.position.set(8, 5, -6); camFar.lookAt(0, 1, 0); camFar.updateMatrixWorld(); camFar.updateProjectionMatrix();
  const vpFar = new THREE.Matrix4().multiplyMatrices(camFar.projectionMatrix, camFar.matrixWorldInverse);
  const s3 = h.updateWithReprojection(vpFar.elements, 640, 360, 1.05, 0.8, false);
  assert.deepEqual([s3.weight, s3.reproject], [0, false]);
  // Pure weight curve checks.
  assert.equal(reprojectedTemporalWeight(0.8, 0.5), 0.8);
  assert.equal(reprojectedTemporalWeight(0.8, 100), 0);
  assert.ok(reprojectedTemporalWeight(0.8, 12) < 0.8 && reprojectedTemporalWeight(0.8, 12) > 0.25);
});

test('lightUpdateStride amortizes light-volume dispatches and forces refresh on edits or reset', () => {
  const calls = [];
  const solver = { grid: { dims: [16, 32, 16], cellSize: 0.1 },
    bounds: { min: new THREE.Vector3(-0.8, 0, -0.8), size: new THREE.Vector3(1.6, 3.2, 1.6) },
    scalars: new THREE.Storage3DTexture(16, 32, 16), solidMask: new THREE.Data3DTexture(), noise: new THREE.Data3DTexture(),
    uniforms: { topOpen: uniform(1), sidesOpen: uniform(1) } };
  const volume = new FlameVolumeRenderer({ renderer: { compute: (pass) => calls.push(pass.name) },
    solver, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), params: { emptySpaceSkip: 0, lightUpdateStride: 2 } });
  volume.pipeline.render = () => calls.push('render');
  volume.render(1); // frame 0: dirty -> computes light
  volume.render(2); // frame 1: skipped
  volume.render(3); // frame 2: computed
  volume.render(4); // frame 3: skipped
  assert.equal(calls.filter((c) => c === 'core/light-volume').length, 2);
  volume.setParams({ exposure: 3 }); // marks dirty -> next frame must compute
  calls.length = 0;
  volume.render(5);
  assert.equal(calls.filter((c) => c === 'core/light-volume').length, 1);
  volume.dispose();
  solver.scalars.dispose(); solver.solidMask.dispose(); solver.noise.dispose();
});

// ---------------------------------------------------------------------------
// C125 — the fire lights its decor. Mirrors of DecorLightField and FireFieldLight.

const DECOR = { ...DEFAULT_RENDER };
const close = (actual, expected, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} ≠ ${expected}`);
/** One lit cluster at `clusterIndex` (mean emission `rgb`, centre in the cluster), the others dark. */
const oneCluster = (clusterIndex, rgb, centre = [0.5, 0.5, 0.5]) => (index) => index === clusterIndex
  ? { rgb, luma: decorLuma(rgb), centre } : { rgb: [0, 0, 0], luma: 0, centre: [0.5, 0.5, 0.5] };
const open = () => 0;

test('C125 the light grid follows the box, not the tier: at most 32 cells on the longest axis', () => {
  assert.deepEqual([[48, 96, 48], [64, 128, 64], [96, 192, 96], [128, 256, 128], [144, 64, 64], [16, 16, 16]].map((dims) => decorLightBlock(dims)), [3, 4, 6, 8, 5, 2]);
  assert.deepEqual(decorLightDims([64, 128, 64]), [16, 32, 16]);
  assert.deepEqual(decorLightDims([144, 64, 64]), [29, 13, 13]); // partial last cells
  assert.deepEqual(decorClusterDims([16, 32, 16]), [4, 8, 4]);
  assert.deepEqual(decorClusterDims([29, 13, 13]), [8, 4, 4]);
  for (const tier of [[48, 96, 48], [64, 128, 64], [96, 192, 96], [128, 256, 128], [144, 64, 64], [96, 64, 96]]) {
    const cells = decorLightDims(tier), clusters = decorClusterDims(cells);
    assert.ok(Math.max(...cells) <= DECOR_LIGHT_MAX_CELLS && clusters[0] * clusters[1] * clusters[2] <= 512, String(tier));
  }
});

test('C125 emission of a block: mean of the raymarch emission, one colour look-up, solids dark, thick soot escapes less', () => {
  const blockWorld = 0.1;
  assert.deepEqual(decorEmissionCell([], blockWorld, DECOR), { rgb: [0, 0, 0], solid: 0 });
  // Cold cells emit nothing, whatever their soot; the solid cover is the mean of the mask.
  const cold = decorEmissionCell([{ heat: DECOR.heatFloor, soot: 2, solid: 0 }, { heat: 0, soot: 0, solid: 1 }], blockWorld, DECOR);
  assert.deepEqual(cold, { rgb: [0, 0, 0], solid: 0.5 });
  // Soot-free hot gas: optically thin, escape 1, the exact mean of emissionIntensity.
  const gas = [{ heat: 1.4, soot: 0, solid: 0 }, { heat: 0.2, soot: 0, solid: 0 }, { heat: 1.4, soot: 0, solid: 0 }, { heat: 0.2, soot: 0, solid: 0 }];
  const lit = decorEmissionCell(gas, blockWorld, DECOR);
  const kelvin = BLACKBODY_TEMPERATURE_MIN_K + blackbodyLutCoordinate(1.4, DECOR) * (BLACKBODY_TEMPERATURE_MAX_K - BLACKBODY_TEMPERATURE_MIN_K);
  blackbodyChromaticityRec709(kelvin).forEach((chroma, i) => close(lit.rgb[i], chroma * emissionIntensity(1.4, 0, DECOR) / 2));
  // A solid cell does not emit, a half-solid one emits half.
  const half = decorEmissionCell([{ heat: 1.4, soot: 0, solid: 0.5 }], blockWorld, DECOR);
  const full = decorEmissionCell([{ heat: 1.4, soot: 0, solid: 0 }], blockWorld, DECOR);
  close(half.rgb[0], full.rgb[0] / 2); assert.equal(half.solid, 0.5);
  assert.deepEqual(decorEmissionCell([{ heat: 3, soot: 1, solid: 1 }], blockWorld, DECOR).rgb, [0, 0, 0]);
  // Escape: 1 when thin, (1 − e^−τ)/τ, continuous at the switch, → 1/τ when thick.
  close(decorEscape(0), 1); close(decorEscape(-1), 1); close(decorEscape(2), (1 - Math.exp(-2)) / 2);
  assert.ok(Math.abs(decorEscape(1e-3) - decorEscape(1.0001e-3)) < 1e-6);
  const sooty = decorEmissionCell([{ heat: 1.4, soot: 1, solid: 0 }], 0.5, DECOR);
  const tau = DECOR.sootExtinction * 0.5;
  blackbodyChromaticityRec709(kelvin).forEach((chroma, i) => close(sooty.rgb[i], chroma * emissionIntensity(1.4, 1, DECOR) * decorEscape(tau)));
  // Stored ceiling of the half-float texture; finite on absurd inputs.
  const huge = decorEmissionCell([{ heat: 1e6, soot: 0, solid: 0 }], 1e-3, DECOR);
  assert.ok(huge.rgb.every((value) => Number.isFinite(value) && value <= DECOR_LIGHT_MAX));
});

test('C125 cluster: mean over its 4³ cells and luminance centre; cells outside the grid count zero', () => {
  const dark = decorCluster(() => [0, 0, 0]);
  assert.deepEqual(dark, { rgb: [0, 0, 0], luma: 0, centre: [0.5, 0.5, 0.5] });
  const one = decorCluster((x, y, z) => (x === 3 && y === 0 && z === 1 ? [64, 32, 0] : [0, 0, 0]));
  assert.deepEqual(one.rgb, [1, 0.5, 0]);
  close(one.luma, decorLuma([1, 0.5, 0]));
  [3.5 / 4, 0.5 / 4, 1.5 / 4].forEach((value, i) => close(one.centre[i], value));
  // Two equal cells: the centre is between them. A partial cluster ignores the missing cells.
  const two = decorCluster((x, y, z) => (y === 1 && z === 1 && (x === 0 || x === 3) ? [8, 8, 8] : [0, 0, 0]));
  close(two.centre[0], 0.5);
  const partial = decorCluster((x, y, z) => (x >= 2 ? null : [64, 64, 64]));
  close(partial.rgb[0], 32); close(partial.centre[0], 0.25);
  assert.equal(DECOR_LIGHT_CLUSTER, 4);
});

test('C125 occlusion: a wall one fine cell thick across a block is opaque; the light\'s own cell never hides it', () => {
  const dims = [16, 32, 16], block = 4;
  assert.equal(decorCellTransmission(0, block), 1);
  assert.equal(decorCellTransmission(1 / block, block), 0);
  close(decorCellTransmission(0.1, block), 0.6);
  assert.equal(decorCellTransmission(5, block), 0);
  assert.equal(decorVisibility(open, [2.5, 2.5, 2.5], [12.5, 20.5, 9.5], dims, block), 1);
  // A wall plane at x = 8 (one fine cell thick: mean cover 1/4 of each emission cell it crosses).
  const wall = (x) => (x === 8 ? 1 / block : 0);
  for (const [from, to] of [[[2.5, 3.5, 3.5], [13.2, 3.9, 3.1]], [[2.5, 1.5, 14.5], [15.7, 30.2, 0.4]], [[7.5, 16.5, 8.5], [9.1, 16.5, 8.5]],
    [[13.5, 4.5, 4.5], [2.2, 28.9, 12.1]], [[0.5, 0.5, 0.5], [15.5, 31.5, 15.5]]]) {
    assert.equal(decorVisibility(wall, from, to, dims, block), 0, `${from} → ${to}`);
    assert.equal(decorVisibility(wall, to.map((v) => Math.floor(v) + 0.5), from, dims, block), 0, `${to} → ${from}`);
  }
  // Same side of the wall: visible.
  assert.equal(decorVisibility(wall, [2.5, 3.5, 3.5], [6.2, 20.1, 9.9], dims, block), 1);
  // The receiver's own cell shades it; the cell that holds the light does not.
  assert.equal(decorVisibility((x, y, z) => (x === 2 && y === 3 && z === 3 ? 1 : 0), [2.5, 3.5, 3.5], [6.5, 3.5, 3.5], dims, block), 0);
  assert.equal(decorVisibility((x, y, z) => (x === 6 && y === 3 && z === 3 ? 1 : 0), [2.5, 3.5, 3.5], [6.5, 3.5, 3.5], dims, block), 1);
  // Partial covers multiply; a light in the receiver's own cell is always seen through that cell only.
  close(decorVisibility((x) => (x === 4 || x === 5 ? 0.1 : 0), [2.5, 3.5, 3.5], [8.5, 3.5, 3.5], dims, block), 0.36);
  assert.equal(decorVisibility(() => 1, [2.5, 3.5, 3.5], [2.7, 3.6, 3.4], dims, block), 1);
  // Reads outside the grid are clamped, never undefined.
  assert.equal(decorVisibility(open, [0.5, 0.5, 0.5], [-3, 40, 20], dims, block), 1);
});

test('C125 gather: one source in free space is a point light, ε̄ · V / r² with a unit direction', () => {
  const dims = [16, 32, 16], block = 4, cellSize = 0.02, blockWorld = block * cellSize;
  const rgb = [10, 4, 1];
  // Cluster (1, 2, 1) of 4 × 8 × 4, centre in the middle: emission cell coordinate (6, 10, 6).
  const clusterIndex = 1 + 4 * 2 + 32 * 1, source = [6, 10, 6];
  for (const cell of [[1, 1, 1], [14, 30, 2], [6, 20, 6], [10, 10, 6]]) {
    const receiver = decorGather(cell, dims, block, cellSize, oneCluster(clusterIndex, rgb), open);
    const d = source.map((v, axis) => v - (cell[axis] + 0.5)), r = Math.hypot(...d);
    const volume = (DECOR_LIGHT_CLUSTER * blockWorld) ** 3;
    rgb.forEach((value, i) => close(receiver.fluence[i], value * volume / (r * blockWorld) ** 2));
    d.forEach((value, i) => close(receiver.direction[i], value / r));
    close(receiver.distance, r * blockWorld);
  }
  // Inside the flame the distance is floored at one cell: finite, never a singularity.
  const inside = decorGather([5, 9, 5], dims, block, cellSize, oneCluster(clusterIndex, rgb), open);
  close(Math.hypot(...inside.direction), 1);
  const floorCase = decorGather([6, 10, 6], dims, block, cellSize, oneCluster(clusterIndex, rgb, [0.5 + 0.5 / 4, 0.5 + 0.5 / 4, 0.5 + 0.5 / 4]), open);
  close(floorCase.fluence[0], rgb[0] * DECOR_LIGHT_CLUSTER ** 3 * blockWorld / DECOR_LIGHT_MIN_DISTANCE ** 2);
  assert.deepEqual(floorCase.direction, [0, 0, 0]); // light at the receiver itself: no direction, k = 0
  // Nothing burns: nothing at all.
  assert.deepEqual(decorGather([1, 1, 1], dims, block, cellSize, oneCluster(-1, rgb), open), { fluence: [0, 0, 0], direction: [0, 0, 0], distance: 0 });
  // A cluster under the floor is never listed.
  assert.deepEqual(decorGather([1, 1, 1], dims, block, cellSize, oneCluster(clusterIndex, [DECOR_LIGHT_CLUSTER_FLOOR / 2, 0, 0]), open).fluence, [0, 0, 0]);
  // An explicit list is what the gather reads, nothing else.
  assert.deepEqual(decorGather([1, 1, 1], dims, block, cellSize, oneCluster(clusterIndex, rgb), open, []).fluence, [0, 0, 0]);
  assert.deepEqual(decorGather([1, 1, 1], dims, block, cellSize, oneCluster(clusterIndex, rgb), open, [clusterIndex]),
    decorGather([1, 1, 1], dims, block, cellSize, oneCluster(clusterIndex, rgb), open));
});

test('C125 gather: two fires add up, the mean direction shortens between them; a wall stops the light', () => {
  const dims = [16, 32, 16], block = 4, cellSize = 0.02;
  const a = 0 + 4 * 2 + 32 * 1, b = 3 + 4 * 2 + 32 * 1; // clusters at x = 2 and x = 14, same y and z
  const both = (index) => (index === a || index === b ? { rgb: [5, 5, 5], luma: 5, centre: [0.5, 0.5, 0.5] } : { rgb: [0, 0, 0], luma: 0, centre: [0.5, 0.5, 0.5] });
  const single = decorGather([7, 10, 5], dims, block, cellSize, oneCluster(a, [5, 5, 5]), open);
  const twin = decorGather([7, 10, 5], dims, block, cellSize, both, open);
  assert.ok(twin.fluence[0] > single.fluence[0]);
  const k = Math.hypot(...twin.direction);
  assert.ok(k < 0.5 && k >= 0, `k = ${k}`); // lit from both sides: nearly isotropic
  // A wall at x = 8 between the fire (cluster a) and the receivers: no direct light on the far side,
  // anywhere. What is left is the bounce share of the hidden light, and it has no direction (k = 0).
  const wall = (x) => (x === 8 ? 1 / block : 0);
  assert.equal(DECOR_LIGHT_BOUNCE, 0.2);
  for (let y = 0; y < 32; y += 3) for (let z = 0; z < 16; z += 3) for (let x = 9; x < 16; x += 2) {
    const hidden = decorGather([x, y, z], dims, block, cellSize, oneCluster(a, [5, 5, 5]), wall);
    const free = decorGather([x, y, z], dims, block, cellSize, oneCluster(a, [5, 5, 5]), open);
    // (as if the light were DECOR_LIGHT_BOUNCE_REACH cells away at least)
    const r = Math.hypot(2 - (x + 0.5), 10 - (y + 0.5), 6 - (z + 0.5)), far = Math.max(r, DECOR_LIGHT_BOUNCE_REACH);
    const bounce = DECOR_LIGHT_BOUNCE * (r / far) ** 2;
    close(hidden.fluence[0], bounce * free.fluence[0]);
    assert.deepEqual(hidden.direction, [0, 0, 0], `${x},${y},${z}`);
    close(hidden.distance, free.distance);
    // On any normal, a twentieth of what the same surface would get facing the fire with no wall.
    const shaded = decorIrradiance(decorSurfaceLight(hidden, [0, 0, 0], [0, 0, 0], 1), [1, 0, 0]);
    close(shaded[0], free.fluence[0] * bounce / 4);
    assert.ok(bounce <= DECOR_LIGHT_BOUNCE);
  }
  // The near side keeps its full light and direction; a cell of the wall itself is shaded by it; a full solid receives nothing.
  const nearSide = decorGather([5, 10, 5], dims, block, cellSize, oneCluster(a, [5, 5, 5]), wall);
  assert.deepEqual(nearSide, decorGather([5, 10, 5], dims, block, cellSize, oneCluster(a, [5, 5, 5]), open));
  close(Math.hypot(...nearSide.direction), 1);
  assert.deepEqual(decorGather([8, 10, 5], dims, block, cellSize, oneCluster(a, [5, 5, 5]), wall).direction, [0, 0, 0]);
  // Half-hidden (a cell half transparent on the way): direct and bounce add up, k between 0 and 1.
  const veil = decorGather([12, 10, 5], dims, block, cellSize, oneCluster(a, [5, 5, 5]), (x) => (x === 8 ? 0.5 / block : 0));
  const clear = decorGather([12, 10, 5], dims, block, cellSize, oneCluster(a, [5, 5, 5]), open);
  const veilBounce = DECOR_LIGHT_BOUNCE * (Math.hypot(10.5, 0.5, 0.5) / DECOR_LIGHT_BOUNCE_REACH) ** 2; // light 10.5 cells away: counted at 12
  close(veil.fluence[0], clear.fluence[0] * (0.5 + veilBounce * 0.5));
  close(Math.hypot(...veil.direction), 0.5 / (0.5 + veilBounce * 0.5));
  // A receiver inside a solid is hidden by its own cell: the bounced share only, never a black hole.
  const buried = decorGather([5, 10, 5], dims, block, cellSize, oneCluster(a, [5, 5, 5]), (x, y, z) => (x === 5 && y === 10 && z === 5 ? 1 : 0));
  assert.ok(buried.fluence[0] > 0 && buried.fluence[0] <= DECOR_LIGHT_BOUNCE * nearSide.fluence[0]);
  assert.deepEqual(buried.direction, [0, 0, 0]);
  // Stored ceiling.
  const blinding = decorGather([2, 10, 5], dims, block, 10, oneCluster(a, [DECOR_LIGHT_MAX, DECOR_LIGHT_MAX, DECOR_LIGHT_MAX]), open);
  assert.ok(blinding.fluence.every((value) => value === DECOR_LIGHT_MAX));
});

test('C125 surface: Lambert under a point light inside the box, the same light continued outside it', () => {
  // A source of intensity P at s; the field at q is what the gather stores for one source.
  const P = 3, s = [0.1, 0.4, -0.05];
  const at = (q) => {
    const d = s.map((v, i) => v - q[i]), r = Math.hypot(...d);
    return { fluence: [P / r ** 2, 0.5 * P / r ** 2, 0], direction: d.map((v) => v / r), distance: r };
  };
  // Inside: read at the point itself.
  const p = [0.3, 0.1, 0.2];
  const inside = decorSurfaceLight(at(p), p, p, 1);
  const d = s.map((v, i) => v - p[i]), r = Math.hypot(...d);
  d.forEach((v, i) => close(inside.toLight[i], v / r));
  close(inside.direct[0], P / r ** 2); assert.ok(inside.ambient.every((value) => Math.abs(value) < 1e-12));
  const facing = decorIrradiance(inside, d.map((v) => v / r));
  close(facing[0], P / r ** 2); close(facing[1], 0.5 * P / r ** 2);
  assert.ok(decorIrradiance(inside, d.map((v) => -v / r)).every((value) => Math.abs(value) < 1e-12)); // back face: dark
  close(decorIrradiance(inside, [0, 1, 0])[0], P / r ** 2 * Math.max(0, d[1] / r));
  // Outside: the field is read at the nearest point of the box; the result is the same point light, exactly.
  for (const [outside, nearest] of [[[2.5, 0.1, 0.2], [0.45, 0.1, 0.2]], [[-3, 0, 4], [-0.45, 0, 0.45]], [[0.2, -1, 0.1], [0.2, 0, 0.1]]]) {
    const light = decorSurfaceLight(at(nearest), outside, nearest, 1);
    const v = s.map((value, i) => value - outside[i]), far = Math.hypot(...v);
    close(light.direct[0], P / far ** 2);
    v.forEach((value, i) => close(light.toLight[i], value / far));
  }
  // Continuous across a face of the box: a hair outside equals the face.
  const face = [0.45, 0.2, 0.1];
  const on = decorSurfaceLight(at(face), face, face, 1), off = decorSurfaceLight(at(face), [0.45 + 1e-7, 0.2, 0.1], face, 1);
  assert.ok(Math.abs(on.direct[0] - off.direct[0]) < 1e-5 * on.direct[0]);
  // Farther outside never gets brighter than the face.
  assert.ok(decorSurfaceLight(at(face), [3, 0.2, 0.1], face, 1).direct[0] < on.direct[0]);
  // The gain scales everything; 0 or a negative gain is dark.
  close(decorSurfaceLight(at(p), p, p, 2.5).direct[0], 2.5 * P / r ** 2);
  assert.deepEqual(decorSurfaceLight(at(p), p, p, 0).direct, [0, 0, 0]);
  assert.deepEqual(decorSurfaceLight(at(p), p, p, -1).direct, [0, 0, 0]);
  // Lit evenly from everywhere (k = 0): the irradiance of an isotropic radiance, F / 4, on any normal.
  const even = decorSurfaceLight({ fluence: [8, 8, 8], direction: [0, 0, 0], distance: 1 }, p, p, 1);
  assert.deepEqual(even.direct, [0, 0, 0]);
  for (const normal of [[0, 1, 0], [1, 0, 0], [0, 0, -1]]) assert.deepEqual(decorIrradiance(even, normal), [2, 2, 2]);
  // In between: a linear blend, never more than the fluence.
  const mixed = decorSurfaceLight({ fluence: [8, 8, 8], direction: [0, 0.5, 0], distance: 1 }, p, p, 1);
  close(decorIrradiance(mixed, [0, 1, 0])[0], 8 * (0.5 / 4 + 0.5));
  close(decorIrradiance(mixed, [0, -1, 0])[0], 8 * 0.5 / 4);
  // An empty field gives finite zeros (no NaN from the missing direction).
  const empty = decorSurfaceLight({ fluence: [0, 0, 0], direction: [0, 0, 0], distance: 0 }, [5, 5, 5], [0.45, 1.8, 0.45], 1);
  assert.ok([...empty.direct, ...empty.ambient, ...empty.toLight].every(Number.isFinite));
  assert.deepEqual(empty.direct, [0, 0, 0]);
  assert.equal(DECOR_LIGHT_NORMAL_BIAS, 1.5);
});

test('C125 the field owns seven textures and five dispatches of at most two storage outputs, disposed once', () => {
  const solver = { grid: { dims: [144, 64, 64], cellSize: 0.04 },
    bounds: { min: new THREE.Vector3(-2.88, 0, -1.28), size: new THREE.Vector3(5.76, 2.56, 2.56) },
    scalars: new THREE.Storage3DTexture(144, 64, 64), solidMask: new THREE.Data3DTexture() };
  const u = Object.fromEntries(['exposure', 'heatFloor', 'emissionGamma', 'sootExtinction', 'smokeAlbedo', 'gasGlow', 'kelvinBase', 'kelvinPerHeat']
    .map((key) => [key, uniform(DEFAULT_RENDER[key])]));
  const lut = new THREE.DataTexture(new Float32Array(4), 1, 1);
  const field = new DecorLightField({ solver, uniforms: u, blackbodyLut: lut });
  assert.deepEqual([field.block, field.cellDims, field.clusterDims], [5, [29, 13, 13], [8, 4, 4]]);
  close(field.blockWorld, 0.2);
  const names = ['core/decor-emission', 'core/decor-clusters', 'core/decor-lights', 'core/decor-visibility', 'core/decor-irradiance'];
  assert.deepEqual(field.passes.map((pass) => pass.name), names);
  // Wide and shallow: one invocation per block, per cluster, per (receiver, listed light), per receiver.
  assert.deepEqual(field.passes.map((pass) => pass.count), [29 * 13 * 13, 8 * 4 * 4, 8 * 4 * 4, 29 * 13 * 13 * DECOR_LIGHT_LIST, 29 * 13 * 13]);
  const textures = [field.emission, field.clusterPower, field.clusterCentre, field.lightList, field.visibility, field.irradiance, field.direction];
  assert.deepEqual(textures.map((texture) => [texture.image.width, texture.image.height, texture.image.depth]),
    [[29, 13, 13], [8, 4, 4], [8, 4, 4], [DECOR_LIGHT_LIST + 1, 1, 1], [29, 13, 13 * DECOR_LIGHT_LIST], [29, 13, 13], [29, 13, 13]]);
  for (const texture of textures) assert.deepEqual([texture.format, texture.type], [THREE.RGBAFormat, THREE.HalfFloatType]);
  // The decor reads the two receiver textures with filtering; the kernels load the others texel by texel.
  assert.deepEqual(textures.map((texture) => texture.magFilter),
    [THREE.NearestFilter, THREE.NearestFilter, THREE.NearestFilter, THREE.NearestFilter, THREE.NearestFilter, THREE.LinearFilter, THREE.LinearFilter]);
  const disposed = [], dispatched = [];
  for (const texture of textures) texture.addEventListener('dispose', () => disposed.push(texture.name));
  // One compute pass for the four dispatches (an array, like a solver step).
  field.compute({ compute: (passes) => { assert.ok(Array.isArray(passes)); dispatched.push(...passes.map((pass) => pass.name)); } });
  assert.deepEqual(dispatched, names);
  field.dispose(); field.dispose();
  assert.deepEqual(disposed.sort(), ['core/decor-cluster-centre', 'core/decor-cluster-power', 'core/decor-direction', 'core/decor-emission', 'core/decor-irradiance', 'core/decor-light-list', 'core/decor-visibility']);
  dispatched.length = 0; field.compute({ compute: (passes) => dispatched.push(...passes) });
  assert.equal(dispatched.length, 0); // nothing after dispose
  lut.dispose(); solver.scalars.dispose(); solver.solidMask.dispose();
});

test('C125 the renderer refreshes the decor light only when asked, after the light volume, at its stride, never for an export', () => {
  const calls = [], owned = [];
  const solver = { grid: { dims: [16, 32, 16], cellSize: 0.1 },
    bounds: { min: new THREE.Vector3(-0.8, 0, -0.8), size: new THREE.Vector3(1.6, 3.2, 1.6) },
    scalars: new THREE.Storage3DTexture(16, 32, 16), solidMask: new THREE.Data3DTexture(), noise: new THREE.Data3DTexture(),
    uniforms: { topOpen: uniform(1), sidesOpen: uniform(1) } };
  const volume = new FlameVolumeRenderer({ renderer: { compute: (pass) => calls.push(...(Array.isArray(pass) ? pass : [pass]).map((node) => node.name)) },
    solver, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() });
  volume.pipeline.render = () => calls.push('render');
  const decor = ['core/decor-emission', 'core/decor-clusters', 'core/decor-lights', 'core/decor-visibility', 'core/decor-irradiance'];
  const frame = ['core/occupancy-reduce', 'core/occupancy-dilate', 'core/light-volume'];
  for (const texture of [volume.decorLight.irradiance, volume.decorLight.direction]) texture.addEventListener('dispose', () => owned.push(texture.name));
  // Off by default: the dispatches of before, nothing else.
  assert.equal(volume.decorLightEnabled, false);
  volume.render(1); volume.render(1);
  assert.deepEqual(calls, [...frame, 'render', ...frame, 'render']);
  // On: the five dispatches, in order, between the light volume and the image, every frame.
  volume.setDecorLight(true); calls.length = 0;
  volume.render(1); volume.render(1);
  assert.deepEqual(calls, [...frame, ...decor, 'render', ...frame, ...decor, 'render']);
  // The same emission uniforms as the raymarch: one look, one light.
  assert.equal(volume.decorLight.options.uniforms.exposure, volume.u.exposure);
  // Stride 2: every other frame; a reset of the sequence refreshes at once (C72: same images after a reset).
  volume.setDecorLight(true, 2); volume.resetSequence(); calls.length = 0;
  for (let i = 0; i < 4; i += 1) volume.render(1);
  assert.deepEqual(calls.filter((name) => name === 'core/decor-irradiance').length, 2);
  assert.deepEqual(calls.slice(0, 9), [...frame, ...decor, 'render']);
  assert.deepEqual(calls.slice(9, 13), [...frame, 'render']);
  volume.resetSequence(); calls.length = 0; volume.render(1);
  assert.ok(calls.includes('core/decor-irradiance'));
  // Out-of-range strides are bounded; turned on again after a stop, the field is refreshed at once.
  volume.setDecorLight(false); calls.length = 0; volume.render(1);
  assert.deepEqual(calls, [...frame, 'render']);
  volume.setDecorLight(true, 99); calls.length = 0; volume.render(1); volume.render(1);
  assert.deepEqual(calls.filter((name) => name === 'core/decor-irradiance').length, 1);
  volume.setDecorLight(true, NaN); calls.length = 0; volume.render(1); volume.render(1);
  assert.deepEqual(calls.filter((name) => name === 'core/decor-irradiance').length, 2);
  // An export renders the fire alone: no decor light dispatch (computeFields is its only compute path).
  calls.length = 0; volume.computeFields();
  assert.deepEqual(calls, frame);
  volume.dispose(); volume.dispose(); calls.length = 0; volume.render(1);
  assert.deepEqual(owned.sort(), ['core/decor-direction', 'core/decor-irradiance']); assert.equal(calls.length, 0);
  solver.scalars.dispose(); solver.solidMask.dispose(); solver.noise.dispose();
});

test('C125 profiles: Basique and Fluide keep the point light; Équilibré refreshes the field every other frame, Détaillé and Ultra every frame', () => {
  assert.deepEqual(RENDER_PROFILE_IDS.map((id) => [id, RENDER_PROFILES[id].decorLight, RENDER_PROFILES[id].decorLightStride]),
    [['approx', 0, 1], ['fluid', 0, 1], ['balanced', 1, 2], ['detailed', 1, 1], ['ultra', 1, 1]]);
  // Not a render parameter: nothing of it in the profile patch, the scene document or the Rust export.
  for (const id of RENDER_PROFILE_IDS) assert.ok(!Object.keys(resolveProfileRenderPatch(id, DEFAULT_RENDER)).some((key) => /decor/i.test(key)));
  assert.ok(!Object.keys(DEFAULT_RENDER).some((key) => /decor/i.test(key)));
  assert.ok(!Object.keys(SCENE_PARAMETER_LIMITS.render).some((key) => /decor/i.test(key)));
  // Every recipe has a finite, non-negative gain (its own or the default).
  for (const preset of PRESETS) {
    const gain = preset.decorLight ?? DEFAULT_DECOR_LIGHT;
    assert.ok(Number.isFinite(gain) && gain >= 0, preset.id);
  }
});

test('C125 outside the box, the field is read where the ray to the fire leaves it, not at the nearest corner', () => {
  const min = [-0.4, 0.05, -0.4], max = [0.4, 1.75, 0.4];
  // Entry point of a segment: on the face it crosses, between the two ends.
  [0.4, 0.24, 0].forEach((value, i) => close(decorEntryPoint([2, 0, 0], [0, 0.3, 0], min, max, [0.4, 0.05, 0])[i], value));
  const entry = decorEntryPoint([2, 0.1, 0.1], [0, 0.5, 0], min, max, [0.4, 0.1, 0.1]);
  close(entry[0], 0.4); close(entry[1], 0.1 + 0.4 * 0.8); close(entry[2], 0.1 - 0.1 * 0.8);
  // From above, from a corner direction, and along an axis (zero components).
  close(decorEntryPoint([0.1, 5, 0.1], [0.1, 0.5, 0.1], min, max, [0.1, 1.75, 0.1])[1], 1.75);
  const corner = decorEntryPoint([3, 0.2, 3], [0, 0.2, 0], min, max, [0.4, 0.2, 0.4]);
  close(corner[0], 0.4); close(corner[2], 0.4);
  // A segment that misses the box, or stops before it, keeps the nearest point.
  assert.deepEqual(decorEntryPoint([2, 0.5, 0], [2, 3, 0], min, max, [0.4, 0.5, 0]), [0.4, 0.5, 0]);
  assert.deepEqual(decorEntryPoint([2, 0.5, 0], [1.5, 0.5, 0], min, max, [0.4, 0.5, 0]), [0.4, 0.5, 0]);
  // No light, no direction: no virtual source.
  assert.equal(decorVirtualSource({ fluence: [0, 0, 0], direction: [0, 0, 0], distance: 0 }, [0, 0, 0]), null);
  assert.deepEqual(decorVirtualSource({ fluence: [1, 1, 1], direction: [0, 0.5, 0], distance: 2 }, [1, 1, 1]), [1, 3, 1]);

  // A fire at s above a log that hides it from the low receivers of the box (y < 0.2): they are dark.
  const s = [0, 0.4, 0], P = 2;
  const read = (q) => {
    const d = s.map((v, i) => v - q[i]), r = Math.hypot(...d);
    const lit = q[1] >= 0.2 ? 1 : 0;
    return { fluence: [P * lit / r ** 2, 0, 0], direction: d.map((v) => v / r * lit), distance: r * lit };
  };
  // Inside the box: the field at the point itself.
  const inside = decorFieldRead([0.2, 0.5, 0.1], min, max, read);
  assert.deepEqual(inside.at, [0.2, 0.5, 0.1]);
  // Far on the floor: the nearest point of the box is in the shadow of the log, so the first read is
  // dark and has no source to aim at; the surface stays dark (its nearest corner is all it knows).
  const far = [3, 0, 0];
  assert.deepEqual(decorFieldRead(far, min, max, read).sample.fluence, [0, 0, 0]);
  // With a dim view of the fire from that corner (a source to aim at), the second read is taken where
  // the ray leaves the box, above the log: full light, and the exact point light at the far point.
  const dim = (q) => {
    const d = s.map((v, i) => v - q[i]), r = Math.hypot(...d);
    const lit = q[1] >= 0.2 ? 1 : 0.01;
    return { fluence: [P * lit / r ** 2, 0, 0], direction: d.map((v) => v / r), distance: r };
  };
  const exit = decorFieldRead(far, min, max, dim);
  assert.ok(exit.at[1] > 0.2 && Math.abs(exit.at[0] - 0.4) < 1e-12, String(exit.at));
  const light = decorSurfaceLight(exit.sample, far, exit.at, 1);
  close(light.direct[0], P / (3 ** 2 + 0.4 ** 2));
  // The nearest-corner read alone would have given the shadowed value, a hundred times less.
  const nearest = [0.4, 0.05, 0];
  assert.ok(decorSurfaceLight(dim(nearest), far, nearest, 1).direct[0] < light.direct[0] / 50);
  // Continuity at the face: a point a hair outside reads a hair away from itself.
  const hair = decorFieldRead([0.4 + 1e-9, 0.6, 0.1], min, max, dim);
  assert.ok(Math.hypot(hair.at[0] - 0.4, hair.at[1] - 0.6, hair.at[2] - 0.1) < 1e-8);
});

test('C125 light list: the brightest clusters first, a bounded number, the faint ones left out', () => {
  const clusters = (lumas) => (index) => ({ rgb: [lumas[index], lumas[index], lumas[index]], luma: lumas[index], centre: [0.5, 0.5, 0.5] });
  // Nothing burns: nothing listed. Everything under the absolute floor: nothing either.
  assert.deepEqual(decorLightList(8, clusters([0, 0, 0, 0, 0, 0, 0, 0])), []);
  assert.deepEqual(decorLightList(3, clusters([DECOR_LIGHT_CLUSTER_FLOOR, DECOR_LIGHT_CLUSTER_FLOOR / 2, 0])), []);
  // Decreasing luminance; equal clusters keep their index order; a cluster at or under the share of the brightest is out.
  assert.deepEqual(decorLightList(7, clusters([0.2, 5, 0, 5, 1, 5 * DECOR_LIGHT_SHARE, 5 * DECOR_LIGHT_SHARE * 1.01])), [1, 3, 4, 0, 6]);
  // More bright clusters than slots: the DECOR_LIGHT_LIST brightest, never an arbitrary subset.
  const many = Array.from({ length: 100 }, (_, index) => 1 + ((index * 37) % 100));
  const list = decorLightList(100, clusters(many));
  assert.equal(list.length, DECOR_LIGHT_LIST);
  assert.deepEqual(list.map((index) => many[index]), Array.from({ length: DECOR_LIGHT_LIST }, (_, k) => 100 - k));
  assert.equal(new Set(list).size, list.length);
  // All equal (a wide, even fire): the first indices, each once.
  assert.deepEqual(decorLightList(40, clusters(Array(40).fill(2))), Array.from({ length: DECOR_LIGHT_LIST }, (_, k) => k));
  // What the list leaves out is small: each dropped cluster is under 1 % of the brightest.
  assert.ok(DECOR_LIGHT_SHARE <= 0.01 && DECOR_LIGHT_LIST >= 16 && DECOR_LIGHT_LIST <= 32);
});

test('C125 the decor light is never older than its stride: a jump of simulated time, the end of an export, a look edit, a new mask refresh it at once', () => {
  const calls = [];
  const solver = { grid: { dims: [16, 32, 16], cellSize: 0.1 },
    bounds: { min: new THREE.Vector3(-0.8, 0, -0.8), size: new THREE.Vector3(1.6, 3.2, 1.6) },
    scalars: new THREE.Storage3DTexture(16, 32, 16), solidMask: new THREE.Data3DTexture(), noise: new THREE.Data3DTexture(),
    uniforms: { topOpen: uniform(1), sidesOpen: uniform(1) } };
  const volume = new FlameVolumeRenderer({ renderer: { compute: (pass) => calls.push(...(Array.isArray(pass) ? pass : [pass]).map((node) => node.name)) },
    solver, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() });
  volume.pipeline.render = () => {};
  let frames = 0;
  // One rendered frame at simulated time `time`; true when the field was refreshed for it.
  const refreshed = (time) => { calls.length = 0; volume.render(time); frames += 1; return calls.includes('core/decor-irradiance'); };
  // Renders at `time` until the next frame is one the stride alone would skip.
  const beforeSkippedFrame = (time) => { while (frames % 2 !== 1) refreshed(time); };
  volume.setDecorLight(true, 2, 1 / 60);
  // Ordinary loop, one step per frame: every other frame, as before.
  assert.deepEqual([0, 1, 2, 3].map((k) => refreshed(8 + k / 60)), [true, false, true, false]);
  // Simulated time jumped (an export ran its steps, steps were played without an image):
  // the frame the stride would skip is refreshed. Review: rendered at 8 s, asked again at 28 s.
  beforeSkippedFrame(8.05);
  assert.equal(refreshed(28), true, 'a jump of simulated time refreshes the field');
  // Simulated time went back (bench restore, reset without resetSequence): refreshed.
  beforeSkippedFrame(28);
  assert.equal(refreshed(3), true, 'a rewind refreshes the field');
  // Paused (same simulated time): still every other frame, so a change that does not move time is picked up…
  beforeSkippedFrame(3);
  assert.deepEqual([refreshed(3), refreshed(3), refreshed(3)], [false, true, false]);
  // …and at once when it is announced: end of an export, look edit, new obstacle mask.
  beforeSkippedFrame(3);
  volume.beginExport(16); volume.endExport();
  assert.equal(refreshed(3), true, 'the first frame after an export refreshes the field');
  beforeSkippedFrame(3);
  volume.setParams({ exposure: volume.params.exposure + 1 });
  assert.equal(refreshed(3), true, 'a look edit refreshes the field');
  beforeSkippedFrame(3);
  volume.setParams({ exposure: volume.params.exposure }); // a no-op patch (governor) does not
  assert.equal(refreshed(3), false);
  beforeSkippedFrame(3);
  volume.invalidateDecorLight();
  assert.equal(refreshed(3), true, 'a new obstacle mask refreshes the field');
  // Two steps per frame (catch-up): still one frame out of two, never two frames old.
  beforeSkippedFrame(3);
  assert.deepEqual([1, 2, 3, 4].map((k) => refreshed(3 + 2 * k / 60)), [false, true, false, true]);
  // Off: nothing is refreshed, whatever happened.
  volume.setDecorLight(false); volume.invalidateDecorLight();
  assert.equal(refreshed(99), false);
  volume.dispose();
  solver.scalars.dispose(); solver.solidMask.dispose(); solver.noise.dispose();
});

// ---------------------------------------------------------------------------
// C126 — heat haze. Mirror of the deviation march (HeatHazeField) and of the
// displaced lookup of the composition.

/** A view ray of the test camera: at the origin side of a 1 × 2 × 1 box, looking down −z. */
const hazeRay = (x, y, extra = {}) => ({
  origin: [x, y, 3], direction: [0, 0, -1], right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1],
  boxMin: [-0.5, 0, -0.5], boxSize: [1, 2, 1], cellSize: 1 / 64, sceneT: 100, ...extra,
});
/** Heat whose index contrast ν is `nu`: the inverse of hazeIndex. */
const heatOf = (nu) => nu * HAZE_AMBIENT / (1 - nu);

test('C126 index contrast: 1 − T₀/T of the simulated heat, 0 in cold air, bounded under 1', () => {
  assert.equal(hazeIndex(0), 0);
  assert.equal(hazeIndex(-3), 0);
  // 1 unit of heat is +1000 K over 293 K: T₀/T = 293 / 1293.
  close(hazeIndex(1), 1 - 293 / 1293);
  close(hazeIndex(HAZE_AMBIENT), 0.5);
  let previous = 0;
  for (const heat of [0.05, 0.3, 1, 2.5, 8]) { const nu = hazeIndex(heat); assert.ok(nu > previous && nu < 1); previous = nu; }
  // Most of the contrast is in the warm air, not in the flame: the first 300 K give half of it.
  assert.ok(hazeIndex(0.3) > 0.5 && hazeIndex(3) - hazeIndex(1.5) < 0.1);
  for (const nu of [0.1, 0.5, 0.8]) close(hazeIndex(heatOf(nu)), nu);
});

test('C126 deviation march: the integral of the index gradient across the ray, zero without a gradient', () => {
  // Cold air, then uniformly hot air: nothing to bend the ray.
  assert.deepEqual(hazeMarch(() => 0, hazeRay(0.1, 1)), { deviation: [0, 0], weight: 0, depthMoment: 0 });
  const uniform_ = hazeMarch(() => 1.2, hazeRay(0.1, 1));
  close(uniform_.deviation[0], 0); close(uniform_.deviation[1], 0); close(uniform_.weight, 0);
  // ν linear across the box (0.2 → 0.6 over 1 m along x): the central difference is exact, the
  // deviation is slope × path, on the right axis only.
  const ramp = (uvw) => heatOf(0.2 + 0.4 * Math.min(1, Math.max(0, uvw[0])));
  const across = hazeMarch(ramp, hazeRay(0, 1));
  close(across.deviation[0], 0.4 * 1, 1e-9); close(across.deviation[1], 0, 1e-12);
  close(across.weight, 0.4, 1e-9);
  // Mean view depth of the haze: the middle of the box (3 m from the eye).
  close(across.depthMoment / across.weight, 3, 1e-9);
  // Along y instead: the up axis.
  const rise = hazeMarch((uvw) => heatOf(0.1 + 0.3 * uvw[1]), hazeRay(0, 1));
  close(rise.deviation[0], 0, 1e-12); close(rise.deviation[1], 0.3 / 2 * 1, 1e-9);
  // A ray that misses the box, or a box wholly behind the scene, gives nothing.
  assert.deepEqual(hazeMarch(ramp, hazeRay(2, 1)).deviation, [0, 0]);
  assert.deepEqual(hazeMarch(ramp, hazeRay(0, 1, { sceneT: 2 })).deviation, [0, 0]);
  assert.equal(HAZE_STEPS, 24);
});

test('C126 a hot column bends the rays away from its axis, symmetrically, and the same at every scale', () => {
  const column = (scale) => (uvw) => {
    const x = (uvw[0] - 0.5) * scale, z = (uvw[2] - 0.5) * scale;
    return 1.4 * Math.exp(-(x * x + z * z) / (2 * (0.12 * scale) ** 2));
  };
  const left = hazeMarch(column(1), hazeRay(-0.15, 1)), right = hazeMarch(column(1), hazeRay(0.15, 1)), axis = hazeMarch(column(1), hazeRay(0, 1));
  // ν grows toward the axis: +x on the left, −x on the right, nothing on the axis or vertically.
  assert.ok(left.deviation[0] > 0.5 && right.deviation[0] < -0.5);
  close(left.deviation[0], -right.deviation[0], 1e-9);
  close(axis.deviation[0], 0, 1e-9); close(left.deviation[1], 0, 1e-12);
  // Far from the column the air is cold: no deviation.
  assert.ok(Math.abs(hazeMarch(column(1), hazeRay(-0.48, 1)).deviation[0]) < 0.02 * left.deviation[0]);
  // Dimensionless: a candle and a bonfire of the same shape bend the rays by the same angle.
  const s = 0.1;
  const small = hazeMarch(column(s), { ...hazeRay(-0.15 * s, 1 * s), origin: [-0.15 * s, 1 * s, 3 * s], boxMin: [-0.5 * s, 0, -0.5 * s], boxSize: [s, 2 * s, s], cellSize: s / 64 });
  close(small.deviation[0], left.deviation[0], 1e-9);
  // Less heat (a watered fire), less deviation; a plume laid over by the wind takes the deviation with it.
  const watered = hazeMarch((uvw) => column(1)(uvw) * 0.25, hazeRay(-0.15, 1));
  assert.ok(watered.deviation[0] > 0 && watered.deviation[0] < left.deviation[0] * 0.7);
  const leaning = (uvw) => column(1)([uvw[0] - 0.2 * uvw[1], uvw[1], uvw[2]]);
  const centre = (field, y) => { let sum = 0, moment = 0; for (let x = -0.45; x <= 0.45; x += 0.05) { const m = Math.abs(hazeMarch(field, hazeRay(x, y)).deviation[0]); sum += m; moment += m * x; } return moment / sum; };
  close(centre(column(1), 1.5), 0, 1e-9);
  close(centre(leaning, 1.5), 0.2 * 0.75, 0.02); // the plume leans by 0.2 box widths per box height: 15 cm at this height
});

test('C126 the march stops at the scene depth and fades at the contact of the surface seen through it', () => {
  const ramp = (uvw) => heatOf(0.2 + 0.4 * Math.min(1, Math.max(0, uvw[0])));
  const contact = HAZE_CONTACT_CELLS / 64;
  assert.equal(hazeContactWeight(1, 1, contact), 0);
  close(hazeContactWeight(1, 1 + contact / 2, contact), 0.5);
  assert.equal(hazeContactWeight(1, 1 + 2 * contact, contact), 1);
  assert.equal(hazeContactWeight(2, 1, contact), 0);
  const free = hazeMarch(ramp, hazeRay(0, 1)).deviation[0];
  // A surface in front of the box: nothing. Behind it, beyond the contact depth: everything.
  assert.equal(hazeMarch(ramp, hazeRay(0, 1, { sceneT: 2.4 })).deviation[0], 0);
  close(hazeMarch(ramp, hazeRay(0, 1, { sceneT: 3.5 + contact + 1e-9 })).deviation[0], free, 1e-9);
  // A surface inside the gas: only the gas in front of it counts, and what touches it is faded.
  const half = hazeMarch(ramp, hazeRay(0, 1, { sceneT: 3 })).deviation[0];
  assert.ok(half > 0 && half < free * 0.5, `${half}`);
  // No step when the surface enters the gas: continuous from zero.
  let previous = 0;
  for (let sceneT = 2.5; sceneT <= 3.7; sceneT += 0.01) {
    const now = hazeMarch(ramp, hazeRay(0, 1, { sceneT })).deviation[0];
    assert.ok(now >= previous - 1e-12 && now - previous < 0.4 * 0.011, `step at ${sceneT}: ${previous} → ${now}`);
    previous = now;
  }
  // The box span of an axis-parallel ray is finite (near-zero components take 1e-6).
  const span = hazeBoxSpan(hazeRay(0, 1));
  close(span.near, 2.5); close(span.far, 3.5);
});

test('C126 screen offset: toward the cold side, bounded, faded to zero on the borders of the image', () => {
  const projection = [1 / Math.tan(Math.PI / 9) * 900 / 1280, 1 / Math.tan(Math.PI / 9)], centre = [0.5, 0.5];
  // ν grows to the right and upward: the ray turns left and down, so the lookup moves left (−u) and down (+v).
  const offset = hazeOffset([2, 1], 1, projection, centre);
  close(offset[0], -0.5 * HAZE_AIR_REFRACTIVITY * 2 * projection[0]);
  close(offset[1], 0.5 * HAZE_AIR_REFRACTIVITY * 1 * projection[1]);
  // Linear in the gain and in the deviation while under the bound.
  const doubled = hazeOffset([2, 1], 2, projection, centre);
  close(doubled[0], 2 * offset[0]); close(doubled[1], 2 * offset[1]);
  assert.deepEqual(hazeOffset([2, 1], 0, projection, centre).map(Math.abs), [0, 0]);
  // Bounded to HAZE_MAX_OFFSET of the image height, direction kept.
  const huge = hazeOffset([300, -400], 3, projection, centre);
  close(hazePixels(huge, 1280, 900), HAZE_MAX_OFFSET * 900, 1e-9);
  close(huge[0] * 1280 / (huge[1] * 900), (300 * projection[0] * 1280) / (400 * projection[1] * 900), 1e-9);
  // Borders: nothing on the border itself, everything past the band, monotone in between.
  for (const border of [[0, 0.5], [1, 0.5], [0.5, 0], [0.5, 1], [0, 0]]) assert.equal(hazeEdgeFade(border), 0);
  assert.equal(hazeEdgeFade([HAZE_EDGE_BAND, 0.5]), 1); assert.equal(hazeEdgeFade(centre), 1);
  close(hazeEdgeFade([HAZE_EDGE_BAND / 2, 0.5]), 0.5);
  assert.deepEqual(hazeOffset([300, -400], 3, projection, [0.5, 0]).map(Math.abs), [0, 0]);
  const fade = [0.01, 0.02, 0.03, 0.04].map((u) => hazePixels(hazeOffset([2, 1], 1, projection, [u, 0.5]), 1280, 900));
  for (let i = 1; i < fade.length; i += 1) assert.ok(fade[i] > fade[i - 1]);
  // Real air (gain 1) on a real plume (deviation of order 1): about a pixel at 900 px, not tens.
  const pixels = hazePixels(hazeOffset([4, 0], 1, projection, centre), 1280, 900);
  assert.ok(pixels > 0.5 && pixels < 3, `${pixels}`);
});

test('C126 displaced lookup: nothing in front of the haze moves, and nothing in front is pulled behind', () => {
  const projection = [2, 2.75], uv = [0.5, 0.5], contact = 0.1;
  const sample = { deviation: [3, 0], weight: 1, depthMoment: 3 }; // haze 3 m away
  const offset = hazeOffset(sample.deviation, 2, projection, uv);
  assert.ok(offset[0] < 0);
  // A wall behind the haze: the full offset.
  const behind = hazeLookup(sample, 2, projection, uv, () => 4, contact);
  close(behind[0], uv[0] + offset[0]); close(behind[1], uv[1]);
  // A gain of 0 is the lookup of before.
  assert.deepEqual(hazeLookup(sample, 0, projection, uv, () => 4, contact), uv);
  // The pixel shows an object in front of the fire (2 m): not displaced.
  assert.deepEqual(hazeLookup(sample, 2, projection, uv, () => 2, contact), uv);
  // The pixel shows the wall, but its displaced lookup would land on an object in front: refused.
  const foreground = (at) => (at[0] < uv[0] + offset[0] / 2 ? 2 : 4);
  assert.deepEqual(hazeLookup(sample, 2, projection, uv, foreground, contact), uv);
  // The guard ramps over the contact depth in front of the haze.
  assert.equal(hazeDepthGuard(3, 3, contact), 1); assert.equal(hazeDepthGuard(2.9, 3, contact), 0);
  close(hazeDepthGuard(2.95, 3, contact), 0.5); assert.equal(hazeDepthGuard(50, 3, contact), 1);
  // A pixel without haze has no mean depth: its lookup is its own coordinate.
  assert.deepEqual(hazeLookup({ deviation: [0, 0], weight: 0, depthMoment: 0 }, 2, projection, uv, () => 4, contact), uv);
});

test('C126 the renderer builds the haze when its gain leaves 0, and releases it with the output of before when it returns to 0', () => {
  const calls = [];
  const solver = { grid: { dims: [16, 32, 16], cellSize: 0.1 },
    bounds: { min: new THREE.Vector3(-0.8, 0, -0.8), size: new THREE.Vector3(1.6, 3.2, 1.6) },
    scalars: new THREE.Storage3DTexture(16, 32, 16), solidMask: new THREE.Data3DTexture(), noise: new THREE.Data3DTexture(),
    uniforms: { topOpen: uniform(1), sidesOpen: uniform(1) } };
  const camera = new THREE.PerspectiveCamera(40, 1280 / 900, 0.01, 100);
  camera.position.set(0, 1, 4); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  const volume = new FlameVolumeRenderer({ renderer: { compute: (pass) => calls.push(...(Array.isArray(pass) ? pass : [pass]).map((node) => node.name)) },
    solver, scene: new THREE.Scene(), camera });
  volume.pipeline.render = () => calls.push('render');
  const plain = volume.pipeline.outputNode;
  // Off by default: no pass, no target, no material; the output graph is the one the constructor built.
  assert.equal(volume.heatHazeField, null); assert.equal(volume.heatHazeGain, 0);
  volume.pipeline.needsUpdate = false;
  volume.setHeatHaze(0); volume.setHeatHaze(NaN); volume.setHeatHaze(-2);
  assert.equal(volume.heatHazeField, null); assert.equal(volume.pipeline.outputNode, plain); assert.equal(volume.pipeline.needsUpdate, false);
  volume.render(1);
  // On: the pass exists, at a quarter of the image per axis, and the output node changed once.
  volume.setHeatHaze(1.5);
  const haze = volume.heatHazeField;
  assert.ok(haze instanceof HeatHazeField);
  assert.equal(volume.heatHazeGain, 1.5);
  assert.notEqual(volume.pipeline.outputNode, plain); assert.equal(volume.pipeline.needsUpdate, true);
  assert.equal(haze.pass.getResolutionScale(), HAZE_RESOLUTION_SCALE);
  assert.equal(haze.scene.name, HEAT_HAZE_PASS_NAME);
  close(haze.contact, HAZE_CONTACT_CELLS * 0.1);
  const mesh = haze.scene.children[0];
  assert.deepEqual([mesh.material.blending, mesh.material.depthTest, mesh.material.depthWrite, mesh.material.side], [THREE.NoBlending, false, false, THREE.BackSide]);
  // No compute dispatch of its own (a render pass, no storage texture), and the camera axes follow the camera.
  calls.length = 0; volume.render(1);
  assert.deepEqual(calls, ['core/occupancy-reduce', 'core/occupancy-dilate', 'core/light-volume', 'render']);
  assert.deepEqual(haze.cameraRight.value.toArray(), [1, 0, 0]); assert.deepEqual(haze.cameraUp.value.toArray(), [0, 1, 0]);
  camera.rotation.set(0, Math.PI / 2, 0); camera.updateMatrixWorld(); volume.render(1);
  haze.cameraRight.value.toArray().forEach((value, i) => close(value, [0, 0, -1][i], 1e-12));
  close(volume.hazeProjection.value.y, 1 / Math.tan(Math.PI / 9), 1e-6);
  // The composition runs under the pipeline's quad camera: the scene depth is decoded with the scene camera's own planes.
  assert.deepEqual(volume.hazeClip.value.toArray(), [camera.near, camera.far]);
  const hazedSource = readFileSync(new URL('../src/core/render/FlameVolumeRenderer.ts', import.meta.url), 'utf8');
  const composition = hazedSource.slice(hazedSource.indexOf('private throughHaze'), hazedSource.indexOf('C77×C79: a pass sizes itself'));
  assert.ok(composition.length > 500 && composition.length < 5000);
  assert.ok(/hazeClip\.x, this\.hazeClip\.y/.test(composition) && !/cameraNear|cameraFar|this\.sceneViewZ\b(?!,)/.test(composition.replace(/sceneViewZ: this\.sceneViewZ/, '')),
    'the hazed composition never decodes the depth with the quad camera');
  const lensSource = readFileSync(new URL('../src/core/render/LensNode.ts', import.meta.url), 'utf8');
  assert.ok(/clip\.x, this\.u\.clip\.y/.test(lensSource) && !/cameraNear|cameraFar/.test(lensSource), 'C244: nor does the lens');
  // A new gain is a uniform: no rebuild, no new output.
  const hazed = volume.pipeline.outputNode; volume.pipeline.needsUpdate = false;
  volume.setHeatHaze(3);
  assert.equal(volume.pipeline.outputNode, hazed); assert.equal(volume.pipeline.needsUpdate, false); assert.equal(volume.heatHazeField, haze);
  // Back to 0: the very output node of before, so the image of before, and the pass is released at once:
  // its target, its material and its geometry, each once (Détaillé → Équilibré leaves nothing allocated).
  const released = [];
  const watch = (field, log) => {
    const [box] = field.scene.children;
    box.geometry.addEventListener('dispose', () => log.push('geometry'));
    box.material.addEventListener('dispose', () => log.push('material'));
    field.pass.renderTarget.addEventListener('dispose', () => log.push('target'));
  };
  watch(haze, released);
  volume.setHeatHaze(0);
  assert.equal(volume.pipeline.outputNode, plain); assert.equal(volume.pipeline.needsUpdate, true); assert.equal(volume.heatHazeGain, 0);
  assert.equal(volume.heatHazeField, null);
  assert.deepEqual(released.sort(), ['geometry', 'material', 'target']);
  assert.equal(haze.scene.children.length, 0);
  // Nothing more at 0, and a render without haze touches no haze state.
  volume.pipeline.needsUpdate = false; volume.setHeatHaze(0); volume.render(1);
  assert.deepEqual([volume.pipeline.needsUpdate, volume.heatHazeField, released.length], [false, null, 3]);
  // On again: a new pass and a new composition, at the same size and name.
  volume.setHeatHaze(1);
  const second = volume.heatHazeField;
  assert.ok(second instanceof HeatHazeField && second !== haze);
  assert.notEqual(volume.pipeline.outputNode, plain); assert.notEqual(volume.pipeline.outputNode, hazed); assert.equal(volume.pipeline.needsUpdate, true);
  assert.equal(second.pass.getResolutionScale(), HAZE_RESOLUTION_SCALE); assert.equal(second.scene.name, HEAT_HAZE_PASS_NAME);
  volume.render(1);
  second.cameraRight.value.toArray().forEach((value, i) => close(value, [0, 0, -1][i], 1e-12));
  // Forty switches (Détaillé ↔ Équilibré): every pass built is released exactly once, never two alive.
  const built = [second], log = [];
  watch(second, log);
  for (let k = 0; k < 40; k += 1) {
    volume.setHeatHaze(0);
    assert.equal(volume.heatHazeField, null);
    assert.equal(log.length, 3 * built.length, `switch ${k}: ${built.length} passes built, ${log.length / 3} released`);
    volume.setHeatHaze(2);
    assert.ok(!built.includes(volume.heatHazeField));
    built.push(volume.heatHazeField); watch(volume.heatHazeField, log);
    volume.render(1);
  }
  assert.equal(built.length, 41);
  assert.deepEqual([log.filter((kind) => kind === 'target').length, log.filter((kind) => kind === 'material').length, log.filter((kind) => kind === 'geometry').length], [40, 40, 40]);
  for (const field of built.slice(0, -1)) assert.equal(field.scene.children.length, 0);
  // Lifecycle: the live pass is disposed with the renderer, once; nothing is built afterwards.
  const last = built.at(-1), disposed = [];
  watch(last, disposed);
  volume.dispose(); volume.dispose(); last.dispose();
  assert.deepEqual(disposed.sort(), ['geometry', 'geometry', 'material', 'material', 'target', 'target'].filter((_, i) => i % 2 === 0));
  assert.equal(last.scene.children.length, 0);
  volume.setHeatHaze(2);
  assert.equal(volume.heatHazeGain, 2, 'a disposed renderer ignores the call');
  solver.scalars.dispose(); solver.solidMask.dispose(); solver.noise.dispose();
});

test('C126 an export never reads the haze: its graph is built from the resolved volume alone', () => {
  const source = readFileSync(new URL('../src/core/render/FlameVolumeRenderer.ts', import.meta.url), 'utf8');
  const exportClass = source.slice(source.indexOf('class VolumeExport'));
  assert.ok(!/haze/i.test(exportClass), 'VolumeExport holds no reference to the haze');
  const renderExport = source.slice(source.indexOf('renderExport(time'), source.indexOf('async readExport'));
  assert.ok(!/haze|pipeline\.render/i.test(renderExport), 'renderExport draws neither the haze nor the composition');
});

test('C126 profiles and recipes: haze in Détaillé and Ultra only; a candle barely, a brazier clearly', () => {
  assert.deepEqual(RENDER_PROFILE_IDS.map((id) => [id, RENDER_PROFILES[id].heatHaze]),
    [['approx', 0], ['fluid', 0], ['balanced', 0], ['detailed', 1], ['ultra', 1]]);
  // Not a render parameter: nothing of it in the profile patch, the scene document or the Rust export.
  for (const id of RENDER_PROFILE_IDS) assert.ok(!Object.keys(resolveProfileRenderPatch(id, DEFAULT_RENDER)).some((key) => /haze/i.test(key)));
  assert.ok(!Object.keys(DEFAULT_RENDER).some((key) => /haze/i.test(key)));
  assert.ok(!Object.keys(SCENE_PARAMETER_LIMITS.render).some((key) => /haze/i.test(key)));
  for (const preset of PRESETS) {
    const gain = preset.heatHaze ?? DEFAULT_HEAT_HAZE;
    assert.ok(Number.isFinite(gain) && gain >= 0 && gain <= 8, preset.id);
  }
  assert.equal(DEFAULT_HEAT_HAZE, 1);
  assert.ok(getPreset('bougie').heatHaze < getPreset('bois').heatHaze && getPreset('bois').heatHaze < getPreset('brasier').heatHaze);
});

// ---------------------------------------------------------------------------
// C126 — verdict of the GPU/mirror parity check (scripts/refonte/c126-heat-haze-verdict.mjs).
// A readback built by the mirror itself, rounded to half floats like the real one, must pass;
// every corruption of it must fail. No browser: the verdict is a pure function.

/** What the parity campaign reads back, built on CPU: a plume in a 1 × 2 × 1 box, a wall cutting the gas on the lower rows. */
function hazeReadback({ plumeWidth = 3, size = [80, 56], ignoreScene = false } = {}) {
  const dims = [24, 48, 24], cellSize = 1 / 24, boxMin = [-0.5, 0, -0.5], boxSize = [1, 2, 1], [w, h] = size;
  const heat = new Array(dims[0] * dims[1] * dims[2]);
  for (let z = 0; z < dims[2]; z += 1) for (let y = 0; y < dims[1]; y += 1) for (let x = 0; x < dims[0]; x += 1) {
    const height = (y + 0.5) / dims[1], width = plumeWidth * (0.6 + height), dx = x + 0.5 - dims[0] / 2, dz = z + 0.5 - dims[2] / 2;
    heat[(z * dims[1] + y) * dims[0] + x] = Math.f16round(1.5 * (1 - 0.6 * height) * Math.exp(-(dx * dx + dz * dz) / (2 * width * width)));
  }
  const camera = new THREE.PerspectiveCamera(40, w / h, 0.01, 100);
  camera.position.set(0.3, 1.1, 4); camera.lookAt(0, 1, 0); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  const view = { world: camera.matrixWorld.toArray(), projection: camera.projectionMatrix.toArray() };
  const { origin, right, up, forward, directions } = hazeRays(view, w, h);
  const sample = hazeGridSampler((x, y, z) => heat[(z * dims[1] + y) * dims[0] + x], dims);
  const field = new Array(w * h * 4).fill(0), march = new Array(w * h * 4).fill(0);
  for (let i = 0; i < w * h; i += 1) {
    const direction = [directions[i * 3], directions[i * 3 + 1], directions[i * 3 + 2]];
    // A wall at z = −0.1 on the lower half of the image: the march is cut inside the gas there.
    // (`ignoreScene`: a pass that would march through everything, consistently with its own bench output.)
    const sceneT = Math.f16round(ignoreScene ? 10000 : Math.floor(i / w) >= h / 2 ? (-0.1 - origin[2]) / direction[2] : 100);
    const ray = { origin, direction, right, up, forward, boxMin, boxSize, cellSize, sceneT };
    const span = hazeBoxSpan(ray);
    if (!(span.far > span.near)) continue;
    const cosine = direction[0] * forward[0] + direction[1] * forward[1] + direction[2] * forward[2];
    [sceneT, span.near, span.far, cosine].forEach((value, k) => { march[i * 4 + k] = Math.f16round(value); });
    const m = hazeMarch(sample, ray);
    [m.deviation[0], m.deviation[1], m.depthMoment, m.weight].forEach((value, k) => { field[i * 4 + k] = Math.f16round(value); });
  }
  return { field: { size: [w, h, 1], values: field }, march: { size: [w, h, 1], values: march }, heat: { size: [...dims, 1].slice(0, 3), values: heat },
    dims, cellSize, boxMin, boxSize, camera: view, simulationTime: 8,
    // The camera's planes and a floor far below: what the scene distance is bounded with.
    scene: { near: camera.near, far: camera.far, floorY: -5, floorRadius: 50, floorVisible: true } };
}
const corrupt = (readback, change) => { const copy = structuredClone(readback); change(copy); return copy; };
const refused = (result, reason) => { assert.equal(result.pass, false, `accepted: ${JSON.stringify(result.failures)}`); assert.ok(result.failures.some((failure) => reason.test(failure)), `${result.failures.join(' ; ')} ≠ ${reason}`); };

test('C126 parity verdict: a mirror-built readback passes, with budgets taken on the mirror\'s active pixels', () => {
  const readback = hazeReadback(), result = compareHaze(readback);
  assert.deepEqual(result.failures, []); assert.equal(result.pass, true);
  // The mirror alone counts the rays in the box, and it agrees with the drawn mask.
  assert.ok(result.inBox > 500 && result.inBox === result.drawn && result.coverageDisagreeing === 0 && result.spanDisagreeing === 0);
  assert.ok(result.active > 300 && result.active < result.inBox && result.deviationMax > 0.5);
  assert.equal(result.budget, Math.ceil(result.active * ACTIVE_SHARE));
  assert.ok(result.moments.weighted > 200 && result.moments.disagreeing === 0 && result.moments.depthWorstCells < 0.1);
  assert.deepEqual(result.finite, { heat: true, field: true, march: true });
  // Half-float storage alone: a handful of the pixels cut by the wall at most, far under the budget.
  assert.ok(result.disagreeing <= 2 && result.worstRelative < 0.02, `${result.disagreeing} ${result.worstRelative}`);
  // A budget that follows the active pixels: one wrong pixel too many fails, the budget itself passes.
  const actives = [];
  for (let i = 0; i < result.pixels && actives.length <= result.budget; i += 1) {
    if (Math.hypot(readback.field.values[i * 4], readback.field.values[i * 4 + 1]) > 0.2 * result.deviationMax) actives.push(i);
  }
  const spoil = (count) => corrupt(readback, (copy) => { for (const i of actives.slice(0, count)) copy.field.values[i * 4] *= -1; });
  assert.ok(result.budget - result.disagreeing >= 2);
  assert.equal(compareHaze(spoil(result.budget - result.disagreeing)).pass, true);
  refused(compareHaze(spoil(result.budget + 1)), /déviations en désaccord/);
});

test('C126 parity verdict: corrupted readbacks fail (zeroed field, shrunk mask, non-finite, inverted or scaled moments)', () => {
  const readback = hazeReadback(), pixels = readback.field.size[0] * readback.field.size[1];
  const drawn = (copy, i) => copy.march.values[i * 4 + 3] !== 0;
  // The review's case: the whole deviation zeroed, one ray kept in the bench output.
  refused(compareHaze(corrupt(readback, (copy) => {
    let kept = false;
    for (let i = 0; i < pixels; i += 1) {
      copy.field.values[i * 4] = copy.field.values[i * 4 + 1] = 0;
      if (drawn(copy, i) && !kept) { kept = true; continue; }
      for (let k = 0; k < 4; k += 1) copy.march.values[i * 4 + k] = 0;
    }
  })), /rayons en désaccord sur la boîte/);
  // The deviation zeroed, the bench output left intact.
  refused(compareHaze(corrupt(readback, (copy) => { for (let i = 0; i < pixels; i += 1) copy.field.values[i * 4] = copy.field.values[i * 4 + 1] = 0; })), /déviations en désaccord/);
  // The mask shrunk to the upper half of the image, field and bench output alike.
  refused(compareHaze(corrupt(readback, (copy) => { for (let i = pixels / 2; i < pixels; i += 1) for (let k = 0; k < 4; k += 1) copy.field.values[i * 4 + k] = copy.march.values[i * 4 + k] = 0; })),
    /rayons en désaccord sur la boîte/);
  // One non-finite value anywhere: a heat cell no ray samples (a bottom corner), the target outside the box, the bench output.
  for (const value of [NaN, Infinity]) {
    refused(compareHaze(corrupt(readback, (copy) => { copy.heat.values[0] = value; })), /chaleur non finie/);
    refused(compareHaze(corrupt(readback, (copy) => { copy.field.values[1] = value; })), /cible de déviation non finie/);
    refused(compareHaze(corrupt(readback, (copy) => { copy.march.values[2] = value; })), /sortie de banc non finie/);
  }
  assert.equal(readback.march.values[3], 0, 'pixel 0 lies outside the box in this fixture');
  // Both moments negated: their ratio, the mean depth, is unchanged.
  refused(compareHaze(corrupt(readback, (copy) => { for (let i = 0; i < pixels; i += 1) { copy.field.values[i * 4 + 2] *= -1; copy.field.values[i * 4 + 3] *= -1; } })), /moment négatif/);
  // Both moments halved (ratio kept), the depth moment alone scaled (mean depth wrong).
  refused(compareHaze(corrupt(readback, (copy) => { for (let i = 0; i < pixels; i += 1) { copy.field.values[i * 4 + 2] *= 0.5; copy.field.values[i * 4 + 3] *= 0.5; } })), /moments en désaccord/);
  refused(compareHaze(corrupt(readback, (copy) => { for (let i = 0; i < pixels; i += 1) copy.field.values[i * 4 + 2] *= 1.5; })), /moments en désaccord/);
  // The deviation scaled by a tenth, mirrored, or with its two axes exchanged.
  refused(compareHaze(corrupt(readback, (copy) => { for (let i = 0; i < pixels; i += 1) { copy.field.values[i * 4] *= 1.1; copy.field.values[i * 4 + 1] *= 1.1; } })), /déviations en désaccord/);
  refused(compareHaze(corrupt(readback, (copy) => { for (let i = 0; i < pixels; i += 1) copy.field.values[i * 4] *= -1; })), /déviations en désaccord/);
  refused(compareHaze(corrupt(readback, (copy) => { for (let i = 0; i < pixels; i += 1) [copy.field.values[i * 4], copy.field.values[i * 4 + 1]] = [copy.field.values[i * 4 + 1], copy.field.values[i * 4]]; })), /déviations en désaccord/);
  // The box entry moved by a twentieth; the bench output not drawn (the deviation target read in its place).
  refused(compareHaze(corrupt(readback, (copy) => { for (let i = 0; i < pixels; i += 1) copy.march.values[i * 4 + 1] *= 1.05; })), /sorties de banc en désaccord/);
  refused(compareHaze(corrupt(readback, (copy) => { copy.march.values = copy.field.values.slice(); })), /mode de banc non dessiné|rayons en désaccord/);
  // A truncated readback, an empty one.
  refused(compareHaze(corrupt(readback, (copy) => { copy.field.values.length -= 4; })), /tailles incohérentes/);
  refused(compareHaze(corrupt(readback, (copy) => { copy.heat.values.pop(); })), /tailles incohérentes/);
  refused(compareHaze(corrupt(readback, (copy) => { copy.heat.values.fill(0); copy.field.values.fill(0); })), /aucune déviation dans le miroir/);
});

test('C126 parity verdict: the raw depth moment and the bench cosine are judged everywhere, not only where the weight is large', () => {
  const readback = hazeReadback(), pixels = readback.field.size[0] * readback.field.size[1];
  const weightMax = readback.field.values.reduce((max, value, i) => (i % 4 === 3 ? Math.max(max, value) : max), 0);
  // Second review: the depth moment replaced by 1024 wherever the weight is positive but under 5 % of its
  // maximum. The first hardened verdict only divided B by A above that floor, and let this pass.
  let faint = 0;
  const spoiled = corrupt(readback, (copy) => {
    for (let i = 0; i < pixels; i += 1) {
      const weight = copy.field.values[i * 4 + 3];
      if (weight > 0 && weight < 0.05 * weightMax) { copy.field.values[i * 4 + 2] = 1024; faint += 1; }
    }
  });
  assert.ok(faint > 50, `${faint} faint pixels`);
  refused(compareHaze(spoiled), /moments en désaccord/);
  // The same on pixels of zero weight inside the box, and a moment merely doubled on the faint ones.
  refused(compareHaze(corrupt(readback, (copy) => { for (let i = 0; i < pixels; i += 1) if (copy.march.values[i * 4 + 3] !== 0 && copy.field.values[i * 4 + 3] === 0) copy.field.values[i * 4 + 2] = 1024; })),
    /moments en désaccord|aucun pixel/);
  refused(compareHaze(corrupt(readback, (copy) => { for (let i = 0; i < pixels; i += 1) if (copy.field.values[i * 4 + 3] < 0.05 * weightMax) copy.field.values[i * 4 + 2] *= 2; })), /moments en désaccord/);
  // The cosine of the bench output, wrong by a tenth but still a plausible cosine.
  refused(compareHaze(corrupt(readback, (copy) => { for (let i = 0; i < pixels; i += 1) copy.march.values[i * 4 + 3] *= 0.9; })), /sorties de banc en désaccord/);
});

test('C126 parity verdict: the scene distance, taken from the pass, is bounded without it (camera planes, studio floor)', () => {
  const readback = hazeReadback(), result = compareHaze(readback);
  assert.equal(result.pass, true); assert.equal(result.scene.outOfBounds, 0);
  // A pass that ignores the scene, in full agreement with itself: field, moments and bench output all say 10 km.
  const blind = hazeReadback({ ignoreScene: true });
  const judged = compareHaze(blind);
  assert.deepEqual([judged.disagreeing, judged.moments.disagreeing, judged.coverageDisagreeing, judged.spanDisagreeing], [0, 0, 0, 0], 'nothing else can tell');
  refused(judged, /distances de scène hors des plans de la caméra ou au-delà du sol/);
  // The studio floor at y = 0: the lower rows of this fixture claim a wall beyond it.
  const floored = compareHaze(corrupt(readback, (copy) => { copy.scene.floorY = 0; }));
  assert.ok(floored.scene.raysOverFloor > 100);
  refused(floored, /au-delà du sol/);
  // A decor scene that hides the studio floor (the candle on its table) is bounded by the planes alone.
  const hidden = compareHaze(corrupt(readback, (copy) => { copy.scene.floorY = 0; copy.scene.floorVisible = false; }));
  assert.deepEqual([hidden.pass, hidden.scene.floorDrawn, hidden.scene.raysOverFloor], [true, false, 0]);
  refused(compareHaze(corrupt(readback, (copy) => { delete copy.scene.floorVisible; })), /la distance de scène ne peut pas être bornée/);
  // A scene distance in front of the near plane; no planes or floor at all.
  refused(compareHaze(corrupt(readback, (copy) => { for (let i = 0; i < copy.march.values.length / 4; i += 1) if (copy.march.values[i * 4 + 3] !== 0) copy.march.values[i * 4] = 0.001; })), /distances de scène hors/);
  refused(compareHaze(corrupt(readback, (copy) => { delete copy.scene; })), /la distance de scène ne peut pas être bornée/);
});

test('C126 parity verdict: a haze of a few dozen pixels cannot hide behind the size of the image', () => {
  // A thin plume: its haze covers under 3 % of the image.
  const readback = hazeReadback({ plumeWidth: 0.2, size: [160, 112] });
  const result = compareHaze(readback), pixels = readback.field.size[0] * readback.field.size[1];
  assert.equal(result.pass, true, result.failures.join(' ; '));
  assert.ok(result.active > 100 && result.active < 0.03 * pixels, `${result.active}`);
  // The first verdict allowed 0.2 % of the IMAGE to disagree: 36 pixels here. The budget is now 2 % of the active pixels.
  const former = Math.ceil(pixels * 2e-3);
  assert.ok(result.budget < former / 3, `${result.budget} against ${former}`);
  refused(compareHaze(corrupt(readback, (copy) => { for (let i = 0; i < pixels; i += 1) copy.field.values[i * 4] = copy.field.values[i * 4 + 1] = 0; })), /déviations en désaccord/);
  // As many wrong pixels as the first verdict accepted, among the active ones: refused now.
  refused(compareHaze(corrupt(readback, (copy) => {
    let spoiled = 0;
    for (let i = 0; i < pixels && spoiled < former; i += 1) {
      if (Math.hypot(copy.field.values[i * 4], copy.field.values[i * 4 + 1]) > 0.2 * result.deviationMax) { copy.field.values[i * 4] *= -1; copy.field.values[i * 4 + 1] *= -1; spoiled += 1; }
    }
    assert.equal(spoiled, former);
  })), /déviations en désaccord/);
});

// ---------------------------------------------------------------------------
// C125 — verdict of the decor light field's parity check (scripts/refonte/c125-decor-light-verdict.mjs),
// hardened at the C126 review: the same mirror-built readback and corrupted copies, on CPU.

/**
 * Everything downstream of the emission, rebuilt by the mirrors from `readback.emission` and `readback.cover`
 * and rounded to half floats: clusters, list, visibility, gather. `recolour` edits the stored clusters first.
 */
function decorDownstream(readback, recolour = () => {}) {
  const { cellDims, block, cellSize } = readback, n = DECOR_LIGHT_CLUSTER, clusterDims = decorClusterDims(cellDims), r = Math.f16round;
  const [e0, e1, e2] = cellDims, cells = e0 * e1 * e2, at = (x, y, z) => (z * e1 + y) * e0 + x;
  const emissionAt = (x, y, z) => (x < e0 && y < e1 && z < e2 ? [0, 1, 2].map((a) => readback.emission[at(x, y, z) * 3 + a]) : null);
  const solid = (x, y, z) => readback.cover[at(x, y, z)];
  const count = clusterDims[0] * clusterDims[1] * clusterDims[2];
  const origin = (index) => [index % clusterDims[0], Math.floor(index / clusterDims[0]) % clusterDims[1], Math.floor(index / (clusterDims[0] * clusterDims[1]))];
  const stored = [];
  for (let index = 0; index < count; index += 1) {
    const o = origin(index), c = decorCluster((x, y, z) => emissionAt(o[0] * n + x, o[1] * n + y, o[2] * n + z));
    stored.push({ rgb: c.rgb.map(r), luma: r(c.luma), centre: c.centre.map(r) });
  }
  recolour(stored);
  const listed = decorLightList(count, (index) => stored[index]);
  const list = new Array(DECOR_LIGHT_LIST + 1).fill(0); list[0] = listed.length; listed.forEach((index, slot) => { list[1 + slot] = index; });
  const visibility = new Array(cells * DECOR_LIGHT_LIST).fill(0), irradiance = [], direction = [];
  listed.forEach((index, slot) => {
    const o = origin(index), to = o.map((v, a) => (v + stored[index].centre[a]) * n);
    for (let z = 0; z < e2; z += 1) for (let y = 0; y < e1; y += 1) for (let x = 0; x < e0; x += 1) {
      visibility[((z + slot * e2) * e1 + y) * e0 + x] = r(decorVisibility(solid, [x + 0.5, y + 0.5, z + 0.5], to, cellDims, block));
    }
  });
  for (let z = 0; z < e2; z += 1) for (let y = 0; y < e1; y += 1) for (let x = 0; x < e0; x += 1) {
    const g = decorGather([x, y, z], cellDims, block, cellSize, (index) => stored[index], solid, listed);
    irradiance.push(...g.fluence.map(r), r(g.distance)); direction.push(...g.direction.map(r));
  }
  Object.assign(readback, { clusterDims, power: stored.flatMap((c) => [...c.rgb, c.luma]), centre: stored.flatMap((c) => c.centre), list, visibility, irradiance, direction });
  return readback;
}

/**
 * What the light-field parity campaign reads back, built on CPU from solver fields: two fires of different
 * heat (a deep red one, a yellow one), smoke over the first, a faint ember, a wall between the fires. Half floats throughout.
 */
function decorReadback() {
  const cellDims = [8, 8, 8], block = 4, cellSize = 0.02, dims = [32, 32, 32], r = Math.f16round, fineCells = 32 ** 3;
  const heat = new Array(fineCells).fill(0), soot = new Array(fineCells).fill(0), solid = new Array(fineCells).fill(0);
  const fine = (x, y, z) => (z * 32 + y) * 32 + x;
  const blob = ([cx, cy, cz], radius, peak, smoke) => {
    for (let z = 0; z < 32; z += 1) for (let y = 0; y < 32; y += 1) for (let x = 0; x < 32; x += 1) {
      const d2 = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 + (z + 0.5 - cz) ** 2, w = Math.exp(-d2 / (2 * radius * radius));
      heat[fine(x, y, z)] = r(Math.max(heat[fine(x, y, z)], peak * w)); soot[fine(x, y, z)] = r(soot[fine(x, y, z)] + smoke * w);
    }
  };
  blob([7, 6, 6], 3, 1.1, 0.6); blob([25, 26, 25], 2.5, 2.4, 0.05);
  // A third, barely glowing: a cluster under 1e-3 of luminance, the level the first verdicts stopped at.
  blob([24, 6, 8], 1.2, 0.85, 0);
  // A wall one fine cell thick at x = 16, open above y = 24.
  for (let z = 0; z < 32; z += 1) for (let y = 0; y < 24; y += 1) solid[fine(16, y, z)] = 1;
  const params = { ...DEFAULT_RENDER };
  const emission = [], cover = [];
  for (let z = 0; z < 8; z += 1) for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) {
    const cells = [];
    for (let k = 0; k < 4; k += 1) for (let j = 0; j < 4; j += 1) for (let i = 0; i < 4; i += 1) { const at = fine(x * 4 + i, y * 4 + j, z * 4 + k); cells.push({ heat: heat[at], soot: soot[at], solid: solid[at] }); }
    const cell = decorEmissionStored(cells, block * cellSize, params);
    emission.push(...cell.rgb.map(r)); cover.push(r(cell.solid));
  }
  return decorDownstream({ block, cellDims, cellSize, fine: { dims, heat, soot, solid }, params, emission, cover });
}

test('C125 parity verdict: a mirror-built field passes; direction, distance and every texture\'s finiteness are part of it', () => {
  const readback = decorReadback(), result = compareDecorField(readback);
  assert.deepEqual(result.failures, []); assert.equal(result.pass, true);
  assert.ok(result.list.listed >= 2 && result.list.same === true, `${result.list.listed} lights`);
  assert.equal(result.visibility.pairs, 512 * result.list.listed);
  assert.ok(result.visibility.hidden > 50 && result.visibility.lit > 500 && result.visibility.differing === 0);
  // The emission kernel is part of the check: every emitting cell against the mirror fed with the solver's fields,
  // and the three colour components of every cluster, bright or faint.
  assert.ok(result.emission.emitting > 20 && result.emission.differing === 0 && result.emission.coverDiffering === 0, JSON.stringify(result.emission));
  assert.ok(result.clusters.differing === 0 && result.clusters.bright >= 2 && result.clusters.colourWorstRelative < 2e-3);
  assert.ok(result.gather.lit === 512 && result.gather.fluenceDiffering === 0 && result.gather.directionOver === 0 && result.gather.distanceOver === 0);
  assert.ok(result.gather.fluenceWorstRelative < 2e-3, `${result.gather.fluenceWorstRelative}`);
  // Half-float storage: direction within 2⁻¹⁰, distance within 2 · 2⁻¹⁰ relative.
  assert.ok(result.gather.directionWorst < 1e-3 && result.gather.distanceWorstRelative < 2e-3, `${result.gather.directionWorst} ${result.gather.distanceWorstRelative}`);
  assert.ok(Object.values(result.finiteBy).every(Boolean) && Object.keys(result.finiteBy).length === 11);
});

test('C125 emission mirror as stored: the scale of decorEmissionCell, the colour of the table the kernel reads', () => {
  // The table read at its texel centres returns its entries; between two, their mean; outside, the edge.
  const lut = generateBlackbodyLut();
  for (const index of [0, 1, 97, 255]) blackbodyLutSample((index + 0.5) / 256).forEach((value, a) => close(value, lut[index * 4 + a], 1e-12));
  blackbodyLutSample(98 / 256).forEach((value, a) => close(value, (lut[97 * 4 + a] + lut[98 * 4 + a]) / 2, 1e-12));
  assert.deepEqual(blackbodyLutSample(-1), blackbodyLutSample(0)); assert.deepEqual(blackbodyLutSample(2), blackbodyLutSample(1));
  // Every read has a luminance of 1, like the blackbody itself: the luminance of a cell is its scale.
  for (let k = 0; k <= 50; k += 1) close(decorLuma(blackbodyLutSample(k / 50)), 1, 1e-6);
  const blockWorld = 0.08;
  let worst = [0, 0, 0];
  for (const heatValue of [0.6, 0.8, 1.1, 1.6, 2.4, 4]) for (const sootValue of [0, 0.3, 2]) {
    const cells = [{ heat: heatValue, soot: sootValue, solid: 0 }, { heat: heatValue * 0.8, soot: sootValue, solid: 0.25 }, { heat: 0.2, soot: 1, solid: 1 }];
    const exact = decorEmissionCell(cells, blockWorld, DEFAULT_RENDER), stored = decorEmissionStored(cells, blockWorld, DEFAULT_RENDER);
    // Same solid cover, same luminance (the escape and the emission are those of the mirror of src)…
    assert.equal(stored.solid, exact.solid);
    close(decorLuma(stored.rgb), decorLuma(exact.rgb), 1e-6);
    // …and a colour that differs only as the table differs from the blackbody: the table is read half a texel off
    // (u · 256 − 0.5 where its entries sit at u · 255), 11 K at most.
    const scale = decorLuma(exact.rgb);
    worst = worst.map((value, a) => Math.max(value, Math.abs(stored.rgb[a] - exact.rgb[a]) / scale));
  }
  assert.ok(worst[0] < 0.035 && worst[1] < 0.01 && worst[2] < 0.002, `${worst}`);
  // Nothing emits: both are black; the filter step of the table is small against any colour but the faintest blue.
  assert.deepEqual(decorEmissionStored([{ heat: 0.1, soot: 3, solid: 0 }], blockWorld, DEFAULT_RENDER).rgb, [0, 0, 0]);
  assert.ok(LUT_FILTER_STEP[0] < 3e-4 && LUT_FILTER_STEP[1] < 1e-4 && LUT_FILTER_STEP[2] < 3e-5 && LUT_FILTER_STEP.every((step) => step > 0));
});

test('C125 parity verdict: corrupted fields fail (non-finite inputs, wrong direction or distance, lost occlusion, short list)', () => {
  const readback = decorReadback(), cells = 512;
  // One non-finite value in any of the textures: the first verdict only looked at three of them.
  for (const [name, index] of [['emission', 3 * 300], ['cover', 7], ['power', 4 * 3 + 3], ['centre', 5], ['list', 20], ['visibility', cells * 5], ['irradiance', 9], ['direction', 4]]) {
    refused(compareDecorField(corrupt(readback, (copy) => { copy[name][index] = NaN; })), new RegExp(`valeurs non finies : .*${name}`));
  }
  // …and in the solver fields the emission is recomputed from; without them, nothing can be judged.
  for (const name of ['heat', 'soot', 'solid']) refused(compareDecorField(corrupt(readback, (copy) => { copy.fine[name][12345] = NaN; })), new RegExp(`valeurs non finies : .*${name}`));
  refused(compareDecorField(corrupt(readback, (copy) => { delete copy.fine; })), /champs du solveur absents/);
  refused(compareDecorField(corrupt(readback, (copy) => { delete copy.params; })), /champs du solveur absents/);
  // The direction of the light mirrored, its distance stretched by a twentieth: neither was judged before.
  refused(compareDecorField(corrupt(readback, (copy) => { copy.direction = copy.direction.map((v) => -v); })), /direction/);
  refused(compareDecorField(corrupt(readback, (copy) => { for (let i = 0; i < cells; i += 1) copy.irradiance[i * 4 + 3] *= 1.05; })), /distance/);
  // The fluence zeroed; the wall forgotten by the visibility; the list cut to its first light; a truncated texture.
  refused(compareDecorField(corrupt(readback, (copy) => { for (let i = 0; i < cells; i += 1) copy.irradiance[i * 4] = copy.irradiance[i * 4 + 1] = copy.irradiance[i * 4 + 2] = 0; })), /fluence/);
  refused(compareDecorField(corrupt(readback, (copy) => { for (let i = 0; i < cells * 2; i += 1) copy.visibility[i] = 1; })), /visibilité/);
  refused(compareDecorField(corrupt(readback, (copy) => { copy.list[0] = 1; })), /liste des lumières/);
  refused(compareDecorField(corrupt(readback, (copy) => { copy.direction.length -= 3; })), /tailles incohérentes/);
  // A cluster the mirror finds dark, stored bright: it would enter the list of a wrong field.
  refused(compareDecorField(corrupt(readback, (copy) => { copy.power[4 * 3 + 3] = 5; })), /amas en désaccord/);
});

test('C125 parity verdict: nothing stored is its own reference (cluster colours, faint clusters, emission, solid cover)', () => {
  const readback = decorReadback();
  const swap = (values, stride) => { for (let i = 0; i < values.length; i += stride) [values[i], values[i + 2]] = [values[i + 2], values[i]]; };
  // Second review: red and blue exchanged at the output of the clusters, then the light received recomputed
  // from those clusters. Luminance, centres, list, visibility and gather all agree with one another.
  const recoloured = decorDownstream(structuredClone(readback), (clusters) => { for (const cluster of clusters) [cluster.rgb[0], cluster.rgb[2]] = [cluster.rgb[2], cluster.rgb[0]]; });
  assert.ok(recoloured.irradiance[0] < recoloured.irradiance[2] && readback.irradiance[0] > readback.irradiance[2], 'the light received turned from orange to blue');
  refused(compareDecorField(recoloured), /amas en désaccord/);
  // The same one stage earlier: the emission itself recoloured, everything downstream rebuilt from it.
  const emission = decorDownstream(corrupt(readback, (copy) => { swap(copy.emission, 3); }));
  assert.deepEqual(compareDecorField(emission).clusters.differing, 0, 'the clusters agree with the recoloured emission');
  refused(compareDecorField(emission), /émission : \d+ cellules en désaccord/);
  // The emission dimmed by a tenth, or computed with another look (a higher heat floor): downstream consistent, refused.
  refused(compareDecorField(decorDownstream(corrupt(readback, (copy) => { copy.emission = copy.emission.map((v) => Math.f16round(v * 0.9)); }))), /émission/);
  refused(compareDecorField(corrupt(readback, (copy) => { copy.params.heatFloor += 0.1; })), /émission/);
  // The wall forgotten by the stored cover, the visibility and the gather rebuilt without it.
  const open = decorDownstream(corrupt(readback, (copy) => { copy.cover.fill(0); }));
  assert.deepEqual(compareDecorField(open).visibility.differing, 0);
  refused(compareDecorField(open), /couverture solide/);
  // A faint cluster (under the 1e-3 of luminance the first verdicts stopped at): its colour and its centre are judged too.
  const count = readback.power.length / 4, faint = [];
  for (let index = 0; index < count; index += 1) if (readback.power[index * 4 + 3] > 0 && readback.power[index * 4 + 3] < 1e-3) faint.push(index);
  assert.ok(faint.length > 0, 'the fixture has faint clusters');
  refused(compareDecorField(corrupt(readback, (copy) => { copy.centre[faint[0] * 3] = Math.f16round(copy.centre[faint[0] * 3] > 0.5 ? 0.1 : 0.9); })), /amas en désaccord/);
  // (Its red: the blue of so faint a deep red is under the resolution of a half float, where nothing can be told apart.)
  refused(compareDecorField(corrupt(readback, (copy) => { copy.power[faint[0] * 4] *= 1.5; })), /amas en désaccord/);
  // The fluence off by 0.8 %: under the 1 % the first verdicts allowed, eight times what half floats explain.
  refused(compareDecorField(corrupt(readback, (copy) => { for (let i = 0; i < copy.irradiance.length; i += 4) for (let a = 0; a < 3; a += 1) copy.irradiance[i + a] *= 1.008; })), /fluence/);
  // The list stored with a fractional count or index: it is compared as stored, not rounded.
  refused(compareDecorField(corrupt(readback, (copy) => { copy.list[0] += 0.25; })), /liste des lumières/);
  refused(compareDecorField(corrupt(readback, (copy) => { copy.list[1] += 0.25; })), /liste des lumières/);
});

// ---------------------------------------------------------------------------
// C127 — detail noise read in its lattices. The kernel of the raymarch (latticeDetail) is mirrored by
// sampleNoiseLattices; the read it replaces (the 64³ volume through the sampler) by sampleNoiseTexture.

/** Deterministic coordinates: inside the period, far outside it, and negative. */
function noiseCoordinates(count) {
  let state = 20261201;
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
  return Array.from({ length: count }, (_, i) => {
    const span = i % 3 === 0 ? 1 : i % 3 === 1 ? 40 : 900;
    return [(random() - 0.5) * 2 * span, (random() - 0.5) * 2 * span, (random() - 0.5) * 2 * span];
  });
}

/** Largest difference, over the three channels, between a candidate read and the read of the volume. */
function noiseDeviation(read, volume, coordinates) {
  let max = 0;
  for (const uvw of coordinates) {
    const a = read(uvw), b = sampleNoiseTexture(volume, NOISE_SIZE, uvw);
    for (let c = 0; c < 3; c += 1) max = Math.max(max, Math.abs(a[c] - b[c]));
  }
  return max;
}

test('C127: the lattices are those of the noise volume, and their mirror reads what the volume holds', () => {
  const volume = createNoiseVolumeData(), lattices = createNoiseLatticeData();
  assert.deepEqual([...NOISE_FBM_PERIODS], [8, 16]); near(NOISE_FBM_WEIGHTS[0] + NOISE_FBM_WEIGHTS[1], 1);
  assert.equal(lattices.low.length, 8 ** 3 * 4); assert.equal(lattices.high.length, 16 ** 3 * 4);
  assert.deepEqual(createNoiseLatticeData(), lattices, 'deterministic');
  assert.notDeepEqual(createNoiseLatticeData(7).low, lattices.low, 'another seed, other lattices');
  // The volume itself did not change with the lot: same bytes as before (fingerprint of 37b3ca0).
  assert.equal(createHash('sha256').update(volume).digest('hex'), '6470ffcf7ca05d4662c8a2111315603282caf4965bdebbe4a33bbba314086d9e');
  // One 8-bit rounding of the volume and one of the lattices (convex combinations): 1/255 at most, everywhere.
  const rounding = 1 / 255 + 1e-9;
  // At every texel centre of the volume the sampler returns the texel: the mirror of the lattices must give it.
  let atTexels = 0;
  for (let z = 0; z < NOISE_SIZE; z += 1) for (let y = 0; y < NOISE_SIZE; y += 1) for (let x = 0; x < NOISE_SIZE; x += 1) {
    const value = sampleNoiseLattices(lattices, [(x + 0.5) / NOISE_SIZE, (y + 0.5) / NOISE_SIZE, (z + 0.5) / NOISE_SIZE]);
    const texel = 4 * (x + NOISE_SIZE * (y + NOISE_SIZE * z));
    for (let c = 0; c < 3; c += 1) atTexels = Math.max(atTexels, Math.abs(value[c] - volume[texel + c] / 255));
  }
  assert.ok(atTexels <= rounding, `texel centres: ${atTexels * 255}/255`);
  // Between the texels, where the sampler interpolates: still the same value, at 30 000 coordinates in and out of the period.
  const coordinates = noiseCoordinates(30000);
  const between = noiseDeviation((uvw) => sampleNoiseLattices(lattices, uvw), volume, coordinates);
  assert.ok(between <= rounding, `between texels: ${between * 255}/255`);
  // The mirror of the sampler returns the texel at its centre and tiles with the texture.
  const centre = [(5 + 0.5) / NOISE_SIZE, (9 + 0.5) / NOISE_SIZE, (60 + 0.5) / NOISE_SIZE], texel = 4 * (5 + NOISE_SIZE * (9 + NOISE_SIZE * 60));
  for (let c = 0; c < 3; c += 1) near(sampleNoiseTexture(volume, NOISE_SIZE, centre)[c], volume[texel + c] / 255);
  for (const uvw of coordinates.slice(0, 200)) {
    const moved = [uvw[0] + 3, uvw[1] - 2, uvw[2] + 7], a = sampleNoiseLattices(lattices, uvw), b = sampleNoiseLattices(lattices, moved);
    for (let c = 0; c < 3; c += 1) assert.ok(Math.abs(a[c] - b[c]) < 1e-6, 'the lattice read tiles like the volume');
  }

  // Negative controls: the bound is not loose. Each wrong kernel is the mirror with one thing changed.
  const kernel = ({ fade = latticeFade, shift = 0.5 / NOISE_SIZE, weights = NOISE_FBM_WEIGHTS }) => (uvw) => {
    const out = [0, 0, 0];
    [lattices.low, lattices.high].forEach((data, band) => {
      const period = NOISE_FBM_PERIODS[band];
      const at = uvw.map((coordinate) => {
        const x = (coordinate - shift - Math.floor(coordinate - shift)) * period, cell = Math.floor(x);
        return (cell + fade(x - cell, period) + 0.5) / period;
      });
      const value = sampleNoiseTexture(data, period, at);
      for (let c = 0; c < 3; c += 1) out[c] += weights[band] * value[c];
    });
    return out;
  };
  const sample = coordinates.slice(0, 6000);
  assert.ok(noiseDeviation(kernel({}), volume, sample) <= rounding, 'the control kernel is the mirror');
  const quintic = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const wrong = {
    'the smooth quintic instead of the volume\'s piecewise one': kernel({ fade: quintic }),
    'no fade (the sampler\'s plain linear filter)': kernel({ fade: (t) => t }),
    'the volume\'s half texel forgotten': kernel({ shift: 0 }),
    'a half texel of the lattice instead': kernel({ shift: 0.5 / 16 }),
    'the weights of the two bands exchanged': kernel({ weights: [NOISE_FBM_WEIGHTS[1], NOISE_FBM_WEIGHTS[0]] }),
  };
  for (const [name, read] of Object.entries(wrong)) {
    const deviation = noiseDeviation(read, volume, sample);
    assert.ok(deviation > 3 * rounding, `${name}: ${(deviation * 255).toFixed(2)}/255 must exceed the bound`);
  }
  // Lattices of another seed: another noise altogether.
  const other = createNoiseLatticeData(7);
  assert.ok(noiseDeviation((uvw) => sampleNoiseLattices(other, uvw), volume, sample) > 0.2);
});

test('C127: the fade and the lookup of the lattice kernel', () => {
  const quintic = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  for (const period of NOISE_FBM_PERIODS) {
    const samples = NOISE_SIZE / period;
    // The volume holds the quintic at `samples` points per cell, and a line between two of them.
    for (let k = 0; k <= samples; k += 1) near(latticeFade(Math.min(k / samples, 1 - 1e-12), period), quintic(k / samples), 1e-9);
    for (let k = 0; k < samples; k += 1) {
      const a = k / samples, b = (k + 1) / samples;
      near(latticeFade((a + b) / 2, period), (quintic(a) + quintic(b)) / 2, 1e-12);
      near(latticeFade(a + 0.25 / samples, period), 0.75 * quintic(a) + 0.25 * quintic(b), 1e-12);
    }
    // Not the smooth quintic: the two differ inside a segment.
    assert.ok(Math.abs(latticeFade(0.5 / samples, period) - quintic(0.5 / samples)) > 1e-3);
    // The lookup stays between the centres of the two texels of its cell, and wraps with the period.
    for (const coordinate of [0, 0.013, 0.49, 0.999, -0.3, 17.25, -812.6]) {
      const lookup = latticeLookup(coordinate, period), x = (coordinate - 0.5 / NOISE_SIZE - Math.floor(coordinate - 0.5 / NOISE_SIZE)) * period, cell = Math.floor(x);
      assert.ok(lookup >= (cell + 0.5) / period - 1e-12 && lookup <= (cell + 1.5) / period + 1e-12);
      near(latticeLookup(coordinate + 5, period), lookup, 1e-9);
    }
    // At a texel centre of the volume that is a lattice point, the lookup is the centre of the lattice texel.
    near(latticeLookup((3 * samples + 0.5) / NOISE_SIZE, period), (3 + 0.5) / period, 1e-12);
  }
  // The second octave is read at the coordinate the kernel builds (frequency and offset), in either source.
  // A shift of 100 whole periods also wraps the 2.13-frequency octave.
  for (const drift of [-0.125, 0, 0.375]) {
    for (const shift of [-233300, 233300]) {
      near(detailPhase(drift + shift), detailPhase(drift));
      near(detailPhase(drift + shift, DETAIL_OCTAVE2_FREQ, 0.19), detailPhase(drift, DETAIL_OCTAVE2_FREQ, 0.19));
    }
  }
  assert.deepEqual(detailOctave2Coordinate([0, 0, 0]), [...DETAIL_OCTAVE2_OFFSET]);
  near(detailOctave2Coordinate([1, -2, 0.5])[1], -2 * DETAIL_OCTAVE2_FREQ + DETAIL_OCTAVE2_OFFSET[1]);
  // Both octaves through the mirrors: the displacement of the lookup is the same from the lattices and from the volume.
  const volume = createNoiseVolumeData(), lattices = createNoiseLatticeData();
  let displacement = 0;
  for (const uvw of noiseCoordinates(3000)) {
    const hi = detailOctave2Coordinate(uvw);
    const centred = (v) => [v[0] - 0.5, v[1] - 0.5, v[2] - 0.5];
    const fromLattices = combineDetailOctaves(centred(sampleNoiseLattices(lattices, uvw)), centred(sampleNoiseLattices(lattices, hi)), 2);
    const fromVolume = combineDetailOctaves(centred(sampleNoiseTexture(volume, NOISE_SIZE, uvw)), centred(sampleNoiseTexture(volume, NOISE_SIZE, hi)), 2);
    for (let c = 0; c < 3; c += 1) displacement = Math.max(displacement, Math.abs(fromLattices[c] - fromVolume[c]));
  }
  assert.ok(displacement <= (1 + DETAIL_OCTAVE2_WEIGHT) / 255 + 1e-9, `displacement: ${displacement * 255}/255 of a cell at amplitude 1`);
});

const c127Solver = () => ({ grid: { dims: [16, 32, 16], cellSize: 0.1 },
  bounds: { min: new THREE.Vector3(-0.8, 0, -0.8), size: new THREE.Vector3(1.6, 3.2, 1.6) },
  scalars: new THREE.Storage3DTexture(16, 32, 16), solidMask: new THREE.Data3DTexture(), noise: new THREE.Data3DTexture(),
  uniforms: { topOpen: uniform(1), sidesOpen: uniform(1) } });
const c127Volume = (options = {}) => new FlameVolumeRenderer({ ...options, renderer: { compute: () => {} }, solver: c127Solver(), scene: new THREE.Scene(),
  camera: new THREE.PerspectiveCamera(40, 1280 / 900, 0.01, 100) });

test('Torche: both noise sources upload the wrapped phases after a long session', () => {
  const volume = c127Volume({ stableDetailPhase: 'all' });
  const time = 28800.125;
  volume.solver.flow = { wind: [-0.5, 0.25, 0.125] };
  try {
    for (const lattice of [false, true, false]) {
      volume.setDetailLattice(lattice);
      volume.syncFrame(time, 0, { ...volume.params, detailOctaves: 2, detailRise: 1.4, detailScale: 26 });
      const shifts = [0.5, -1.65, -0.125].map(v => v * time * 26);
      assert.deepEqual(volume.u.phaseLow.value.toArray(), shifts.map(value => detailPhase(value)));
      assert.deepEqual(volume.u.phaseHigh.value.toArray(), shifts.map((value, axis) =>
        detailPhase(value, DETAIL_OCTAVE2_FREQ, DETAIL_OCTAVE2_OFFSET[axis])));
      volume.u.phaseLow.value.set(-1, -1, -1);
      volume.u.phaseHigh.value.set(-1, -1, -1);
    }
  } finally { volume.dispose(); }
});

test('C127: in single precision the lattice kernel keeps the volume\'s half texel at any coordinate', () => {
  const volume = createNoiseVolumeData(), lattices = createNoiseLatticeData(), f = Math.fround;
  // The lookup, step by step in single precision: into the period first, the half texel after, wrapped again.
  const expected = (coordinate, period) => {
    const inPeriod = f(coordinate) - Math.floor(f(coordinate)), shifted = f(inPeriod - f(0.5 / NOISE_SIZE));
    const x = f(f(shifted - Math.floor(shifted)) * period), cell = Math.floor(x);
    return f(f(cell + latticeFade(f(x - cell), period, NOISE_SIZE, f) + 0.5) / period);
  };
  for (const period of NOISE_FBM_PERIODS) for (const coordinate of [0.3, -812.6, 2 ** 17 + 0.296875, -(2 ** 18) - 0.4375, 2 ** 19 + 0.8125]) {
    assert.equal(latticeLookup(coordinate, period, NOISE_SIZE, f), expected(coordinate, period), `period ${period}, coordinate ${coordinate}`);
  }
  // Signed coordinates up to 2¹⁹ (the sweep of the GPU check): the mirror in single precision still gives the volume's noise.
  const sweep = sweepCoordinates(96), triples = Array.from({ length: sweep.length / 3 }, (_, i) => sweep.slice(3 * i, 3 * i + 3));
  assert.ok(triples.some((uvw) => Math.max(...uvw.map(Math.abs)) > 2 ** 18) && triples.some((uvw) => uvw.some((c) => c < -(2 ** 17))));
  const rounding = 1 / 255 + 1e-6;
  const single = noiseDeviation((uvw) => sampleNoiseLattices(lattices, uvw, NOISE_SIZE, f), volume, triples);
  assert.ok(single <= rounding, `single precision, up to 2^19: ${(single * 255).toFixed(2)}/255`);
  // The order first delivered (half texel subtracted before the wrap) loses it from 2¹⁷ on: caught here, fine below.
  const large = triples.filter((uvw) => Math.max(...uvw.map(Math.abs)) >= 2 ** 17), small = triples.filter((uvw) => Math.max(...uvw.map(Math.abs)) < 2 ** 16);
  assert.ok(noiseDeviation((uvw) => legacyNoiseLattices(lattices, uvw), volume, large) > 20 / 255);
  assert.ok(noiseDeviation((uvw) => legacyNoiseLattices(lattices, uvw), volume, small) <= rounding);
  // The kernel itself wraps before it subtracts (the GPU check measures it; this guards the text).
  const kernel = readFileSync(new URL('../src/core/render/detailLattice.ts', import.meta.url), 'utf8');
  assert.match(kernel, /const inPeriod = fract\(coordinate\)\.toVar\(\);/);
  assert.match(kernel, /fract\(inPeriod\.sub\(0\.5 \/ NOISE_SIZE\)\)\.mul\(period\)/);
  assert.doesNotMatch(kernel, /fract\(coordinate\.sub\(/);
  const renderer = readFileSync(new URL('../src/core/render/FlameVolumeRenderer.ts', import.meta.url), 'utf8');
  assert.match(renderer, /lattice \? latticeDetailNode\(this\.detailLattices!?, coordinate\) : texture3D\(solver\.noise, coordinate, 0\)\.xyz\.sub\(0\.5\)/);
});

test('C127: the verdict of the GPU check of the detail noise', () => {
  const readback = mirrorReadback();
  const judged = judgeDetailNoise(readback);
  assert.deepEqual([judged.ok, judged.failures, judged.coordinates, judged.near >= 200, judged.large >= 200], [true, [], 2048, true, true]);
  assert.equal(judged.bands.length, 8);
  // The control is caught only where it must be: fine up to 2¹⁷, wrong beyond.
  assert.ok(judged.bands.slice(0, 6).every((band) => band.legacyVsVolumeNoise < 1.5) && judged.bands.slice(6).every((band) => band.legacyVsVolumeNoise > 20));
  const refused = (corrupted, pattern) => {
    const verdict = judgeDetailNoise(corrupted);
    assert.equal(verdict.ok, false); assert.match(verdict.failures.join('\n'), pattern);
  };
  // The corruptions the bench applies to what the GPU returned, on the mirror's readback: all refused.
  const patterns = [/treillis : .* au bruit du volume/, /treillis/, /treillis/, /non finie/, /grandes coordonnées/, /témoin/, /relevé douteux/];
  Object.values(DETAIL_NOISE_CORRUPTIONS).forEach((corrupt, i) => refused(corrupt(structuredClone(readback)), patterns[i]));
  assert.equal(Object.keys(DETAIL_NOISE_CORRUPTIONS).length, patterns.length);
  // More: a list of the wrong length, nothing at all, large coordinates of one sign, a coordinate that is not single precision.
  refused({ ...readback, lattice: readback.lattice.slice(3) }, /valeurs pour/);
  refused({}, /valeurs pour|absentes/); refused(undefined, /valeurs pour|absentes/);
  const positive = mirrorReadback(readback.coordinates.map((c) => Math.abs(c)));
  refused(positive, /un seul signe/);
  refused({ ...readback, coordinates: readback.coordinates.map((c, i) => i === 0 ? c + 1e-12 : c) }, /hors simple précision/);
  // A lattice kernel off by 1.2/255 everywhere is caught by its own mirror, whatever the volume's rounding hides.
  refused({ ...readback, lattice: readback.lattice.map((v) => v + 1.2 / 255) }, /miroir en simple précision/);
  // The volume read is measured, not judged, at large coordinates: a drift there is reported, the kernel stays accepted.
  const drifting = structuredClone(readback);
  for (let i = 0; i < drifting.coordinates.length / 3; i += 1) if (Math.abs(drifting.coordinates[3 * i]) >= 2 ** 17) drifting.volume[3 * i] += 0.1;
  const reported = judgeDetailNoise(drifting);
  assert.equal(reported.ok, true); assert.ok(reported.bands.at(-1).volumeVsMirror > 20);
});

test('C127: a profile that reads the volume allocates nothing; the lattices and their material live with the request', () => {
  const volume = c127Volume();
  let histories = 0;
  const reset = volume.temporalPass.resetHistory.bind(volume.temporalPass);
  volume.temporalPass.resetHistory = () => { histories += 1; reset(); };
  const before = volume.mesh.material, output = volume.pipeline.outputNode;
  // By default the mesh draws the material of before; neither lattices nor a second material exist.
  assert.equal(volume.detailLattice, false);
  assert.equal(before, volume.marchMaterials.volume); assert.equal(before.name, 'core/flame-volume');
  assert.equal(volume.marchMaterials.lattice, null); assert.equal(volume.detailLattices, null);
  // What the neutral profiles ask (the volume) allocates nothing either, as often as they ask.
  volume.setDetailLattice(false); volume.setDetailLattice(false);
  assert.equal(volume.marchMaterials.lattice, null); assert.equal(volume.detailLattices, null); assert.equal(histories, 0);
  // The first request for the lattices builds them and the material that reads them; a repeat is a no-op.
  volume.setDetailLattice(true);
  const lattice = volume.marchMaterials.lattice, textures = volume.detailLattices;
  assert.ok(lattice && lattice !== before); assert.equal(volume.mesh.material, lattice); assert.equal(lattice.name, 'core/flame-volume-lattice');
  assert.equal(volume.detailLattice, true); assert.equal(histories, 1);
  assert.deepEqual(textures.map((t) => [t.image.width, t.image.height, t.image.depth]), [[8, 8, 8], [16, 16, 16]]);
  for (const texture of textures) {
    assert.deepEqual([texture.magFilter, texture.minFilter, texture.wrapS, texture.wrapT, texture.wrapR],
      [THREE.LinearFilter, THREE.LinearFilter, THREE.RepeatWrapping, THREE.RepeatWrapping, THREE.RepeatWrapping]);
    assert.equal(texture.generateMipmaps, false);
  }
  assert.deepEqual(textures[0].image.data, createNoiseLatticeData().low); assert.deepEqual(textures[1].image.data, createNoiseLatticeData().high);
  volume.setDetailLattice(true); assert.equal(histories, 1); assert.equal(volume.marchMaterials.lattice, lattice); assert.equal(volume.detailLattices, textures);
  // Same blending and culling as the material of before: only the read of the noise differs.
  for (const key of ['side', 'transparent', 'depthWrite', 'depthTest', 'blending', 'blendSrc', 'blendDst', 'blendSrcAlpha', 'blendDstAlpha', 'fog', 'toneMapped']) assert.equal(lattice[key], before[key], key);
  // Back to the volume: the very material of before, and the lattice material and its two textures are released.
  let released = 0;
  for (const owned of [lattice, ...textures]) owned.addEventListener('dispose', () => { released += 1; });
  volume.setDetailLattice(false);
  assert.equal(volume.mesh.material, before); assert.equal(volume.detailLattice, false); assert.equal(histories, 2);
  assert.equal(released, 3); assert.equal(volume.marchMaterials.lattice, null); assert.equal(volume.detailLattices, null);
  // Asked again: new ones; the composition never changes.
  volume.setDetailLattice(true);
  assert.ok(volume.marchMaterials.lattice && volume.marchMaterials.lattice !== lattice); assert.notEqual(volume.detailLattices, textures); assert.equal(histories, 3);
  assert.equal(volume.pipeline.outputNode, output, 'the composition does not change');
  // Released with the renderer; nothing switches after.
  let disposed = 0;
  for (const owned of [before, volume.marchMaterials.lattice, ...volume.detailLattices]) owned.addEventListener('dispose', () => { disposed += 1; });
  volume.dispose(); volume.dispose();
  assert.equal(disposed, 4); assert.equal(volume.marchMaterials.lattice, null); assert.equal(volume.detailLattices, null);
  volume.setDetailLattice(true); assert.equal(volume.marchMaterials.lattice, null); assert.equal(volume.detailLattices, null);
});

test('C127: an export keeps the march material it began with; the request made meanwhile applies at its end', () => {
  // Asked for the lattices during an export from the volume: nothing changes until the export ends.
  const volume = c127Volume(), before = volume.mesh.material;
  volume.beginExport(16);
  volume.setDetailLattice(true);
  assert.equal(volume.mesh.material, before); assert.equal(volume.detailLattice, false);
  assert.equal(volume.marchMaterials.lattice, null); assert.equal(volume.detailLattices, null);
  volume.endExport();
  assert.equal(volume.detailLattice, true); assert.equal(volume.mesh.material, volume.marchMaterials.lattice);
  // The other way, and the last request wins: lattices, then volume, then lattices again during one export.
  const lattice = volume.mesh.material;
  volume.beginExport(16);
  volume.setDetailLattice(false);
  assert.equal(volume.mesh.material, lattice); assert.equal(volume.detailLattice, true);
  volume.setDetailLattice(true); volume.setDetailLattice(false);
  assert.equal(volume.mesh.material, lattice);
  volume.endExport(); volume.endExport();
  assert.equal(volume.mesh.material, before); assert.equal(volume.detailLattice, false); assert.equal(volume.marchMaterials.lattice, null);
  // A request that returns to the source of the export changes nothing at its end.
  volume.beginExport(16);
  volume.setDetailLattice(true); volume.setDetailLattice(false);
  volume.endExport();
  assert.equal(volume.mesh.material, before); assert.equal(volume.marchMaterials.lattice, null);
  // A new export while one runs ends the first: the pending request applies before the new one begins, then holds.
  volume.beginExport(16);
  volume.setDetailLattice(true);
  volume.beginExport(16);
  const held = volume.mesh.material;
  assert.equal(volume.detailLattice, true);
  volume.setDetailLattice(false);
  assert.equal(volume.mesh.material, held);
  // Released during an export with a request pending: nothing is built for a renderer that goes away.
  volume.setDetailLattice(true); volume.setDetailLattice(false);
  const fresh = c127Volume();
  fresh.beginExport(16); fresh.setDetailLattice(true);
  fresh.dispose();
  assert.equal(fresh.marchMaterials.lattice, null); assert.equal(fresh.detailLattices, null);
  volume.dispose();
  // Final review: the device is lost during an export with a request pending. Nothing is built for it, the
  // march keeps its material; an ordinary cancellation (above) still applies its request.
  const lost = c127Volume(), kept = lost.mesh.material;
  lost.beginExport(16); lost.setDetailLattice(true);
  lost.endExport(true);
  assert.equal(lost.mesh.material, kept); assert.equal(lost.detailLattice, false);
  assert.equal(lost.marchMaterials.lattice, null); assert.equal(lost.detailLattices, null);
  // The dropped request does not come back at the next export either.
  lost.beginExport(16); lost.endExport();
  assert.equal(lost.marchMaterials.lattice, null); assert.equal(lost.detailLattices, null);
  lost.dispose();
  const core = readFileSync(new URL('../src/core/FlameCore.ts', import.meta.url), 'utf8');
  assert.match(core, /volume\.endExport\(this\.deviceLost\);/);
  // The source guard: the request is only applied outside an export, and endExport() applies it.
  const source = readFileSync(new URL('../src/core/render/FlameVolumeRenderer.ts', import.meta.url), 'utf8');
  assert.match(source, /if \(!this\.exportTarget\) this\.applyDetailLattice\(\);/);
});

test('C127: image differences and the equivalence verdict', () => {
  const image = (pixels) => ({ width: pixels.length, height: 1, data: Uint8Array.from(pixels.flatMap((p) => [...p, 255])) });
  const a = image([[0, 0, 0], [100, 100, 100], [200, 50, 10], [3, 3, 3]]);
  const same = compareImages(a, a);
  assert.deepEqual([same.mean, same.litMean, same.over2, same.max, same.channels, same.litChannels], [0, 0, 0, 0, 12, 6]);
  // One lit channel 3 apart, one dark channel 1 apart, one dark pixel lit in the other image only.
  const b = image([[1, 0, 0], [100, 103, 100], [200, 50, 10], [40, 40, 40]]);
  const d = compareImages(a, b);
  assert.deepEqual([d.max, d.over2, d.litOver2, d.channels, d.litChannels], [37, 4, 4, 12, 9]);
  near(d.mean, (1 + 3 + 3 * 37) / 12); near(d.litMean, (3 + 3 * 37) / 9);
  assert.deepEqual(compareImages(b, a), d, 'symmetric');
  assert.throws(() => compareImages(a, image([[0, 0, 0]])), /tailles différentes/);
  assert.deepEqual([...differenceImage(a, b, 32).data.slice(0, 8)], [32, 0, 0, 255, 0, 96, 0, 255]);
  assert.equal(differenceImage(a, b, 32).data[12], 255, 'clamped');

  // The verdict, on the shape of the tool's rows. Reference numbers: the close-up of the Brasier in Ultra.
  const row = (id, profile, against, values, detailNoise, detailOctaves) => ({ id, time: 8, profile, against, ...values, detailNoise, detailOctaves });
  const capture = (id, profile, candidate, { repeat = { max: 0, identical: true, litMean: 0, over2: 0 }, without = { litMean: 0.6153, max: 53, over2: 77461 },
    candidateNoise = ['volume', 'lattice'], candidateOctaves = [2, 2] } = {}) => [
    row(id, profile, 'volume-bis', repeat, ['volume', 'volume'], [2, 2]),
    row(id, profile, 'treillis', candidate, candidateNoise, candidateOctaves),
    row(id, profile, '1oct', without, ['volume', 'volume'], [2, 1]),
  ];
  const delivered = { litMean: 0.0254, max: 3, over2: 1 };
  const good = [...capture('bois', 'ultra', { litMean: 0.0201, max: 2, over2: 0 }), ...capture('brasier', 'ultra', delivered)];
  const both = ['bois 8 s ultra', 'brasier 8 s ultra'];
  assert.equal(captureKey({ id: 'bois', time: 8, profile: 'ultra' }), both[0]);
  assert.deepEqual(equivalenceVerdict(good, { expected: both }), { ok: true, captures: 2, failures: [] });
  const refused = (rows, pattern, expected = [...new Set((rows ?? []).map(captureKey))]) => {
    const verdict = equivalenceVerdict(rows, { expected });
    assert.equal(verdict.ok, false); assert.match(verdict.failures.join('\n'), pattern);
  };
  // Review of C127: no verdict without the list of the captures expected, and none on a part of them.
  assert.equal(equivalenceVerdict(good).ok, false); assert.match(equivalenceVerdict(good).failures.join(), /captures attendues absente/);
  assert.equal(equivalenceVerdict(capture('bois', 'ultra', delivered)).ok, false, 'a single capture kept, nothing expected');
  assert.equal(equivalenceVerdict(good, { expected: [] }).ok, false);
  refused(capture('bois', 'ultra', delivered), /brasier 8 s ultra : capture attendue absente/, both);
  refused(good, /brasier 8 s ultra : capture inattendue/, ['bois 8 s ultra']);
  refused(good, /en double/, ['bois 8 s ultra', 'bois 8 s ultra', 'brasier 8 s ultra']);
  refused([...good, ...capture('bois', 'ultra', delivered)], /en double/, both);
  // Review of C127: a « candidate » that reads the volume again agrees to the bit; it is not the lattices.
  refused(capture('bois', 'ultra', { litMean: 0, max: 0, over2: 0, identical: true }, { candidateNoise: ['volume', 'volume'] }), /« treillis » a lu \["volume","volume"\]/);
  refused(capture('bois', 'ultra', delivered, { candidateNoise: null }), /« treillis » a lu null/);
  refused(capture('bois', 'ultra', delivered, { candidateOctaves: [2, 1] }), /« treillis » a \[2,1\] octaves/);
  refused(capture('bois', 'ultra', delivered).map((r) => r.against === '1oct' ? { ...r, detailOctaves: [2, 2] } : r), /« 1oct » a \[2,2\] octaves/);
  refused(capture('bois', 'ultra', delivered).map((r) => r.against === 'volume-bis' ? { ...r, detailNoise: ['lattice', 'lattice'] } : r), /« volume-bis » a lu/);
  refused(capture('bois', 'ultra', delivered).map((r) => ({ ...r, detailNoise: [r.detailNoise[0] === 'volume' ? 'lattice' : 'volume', r.detailNoise[1]] })), /a lu/);
  // What was measured for the kernels that were not kept (journal C127, « Pistes »): each is refused.
  refused(capture('brasier', 'ultra', { litMean: 0.0818, max: 10, over2: 544 }), /écart moyen|écart maximal/); // smooth quintic
  refused(capture('brasier', 'ultra', { litMean: 0.1907, max: 22, over2: 7113 }), /fois plus proche/); // linear 16³ copy
  refused(capture('brasier', 'ultra', { litMean: 0.5663, max: 52, over2: 66678 }), /fois plus proche/); // every other step
  // The image without the second octave passed off as the candidate; the kernel first delivered an hour later (Torche, 30/255).
  refused(capture('brasier', 'ultra', { litMean: 0.6153, max: 53, over2: 77461 }), /fois plus proche/);
  refused(capture('torche', 'detaille', { litMean: 0.03, max: 30, over2: 737 }), /écart maximal|canaux au-delà/);
  // Each bound alone.
  refused(capture('bois', 'ultra', { ...delivered, max: EQUIVALENCE.max + 1 }), /écart maximal/);
  refused(capture('bois', 'ultra', { ...delivered, over2: EQUIVALENCE.over2 + 1 }), /canaux au-delà/);
  refused(capture('bois', 'ultra', { ...delivered, litMean: EQUIVALENCE.litMean + 0.001 }), /écart moyen/);
  refused(capture('bois', 'ultra', { litMean: 0.04, max: 3, over2: 1 }, { without: { litMean: 0.3, max: 30, over2: 9000 } }), /fois plus proche/);
  // A capture that does not repeat, one that shows no second octave, missing rows, non-finite values, nothing at all.
  refused(capture('bois', 'ultra', delivered, { repeat: { max: 1, identical: false, litMean: 0.001, over2: 0 } }), /ne se répète pas/);
  refused(capture('bois', 'ultra', delivered, { repeat: { max: 0, identical: false, litMean: 0, over2: 0 } }), /ne se répète pas/);
  refused(capture('bois', 'ultra', { litMean: 0.0001, max: 1, over2: 0 }, { without: { litMean: 0.01, max: 2, over2: 0 } }), /ne se voit pas/);
  for (const missing of ['volume-bis', 'treillis', '1oct']) refused(good.filter((r) => !(r.id === 'bois' && r.against === missing)), /comparaison incomplète/, both);
  refused(capture('bois', 'ultra', { litMean: NaN, max: 3, over2: 1 }), /non finie/);
  refused([], /aucune capture/, both); refused(undefined, /aucune capture/, both);
  // One bad capture among good ones is enough.
  refused([...good, ...capture('bois', 'detaille', { litMean: 0.2, max: 30, over2: 9000 })], /bois 8 s detaille/);

  // The campaign: every specification, each with its verdict.
  const ok = { ok: true, captures: 2, failures: [] };
  assert.deepEqual(campaignVerdict({ a: ok, b: { ...ok, captures: 4 } }, ['a', 'b']), { ok: true, specifications: 2, captures: 6, failures: [] });
  const campaignRefused = (perSpec, names, pattern) => { const v = campaignVerdict(perSpec, names); assert.equal(v.ok, false); assert.match(v.failures.join('\n'), pattern); };
  campaignRefused({ a: ok }, ['a', 'b'], /b : captures absentes/);
  campaignRefused({ a: ok, b: null }, ['a', 'b'], /b : captures absentes/);
  campaignRefused({ a: ok, b: { ok: false, captures: 1, failures: ['x 8 s ultra : écart maximal 30/255 > 6'] } }, ['a', 'b'], /b : x 8 s ultra : écart maximal/);
  campaignRefused({ a: ok, b: { captures: 1 } }, ['a', 'b'], /b : verdict absent/);
  campaignRefused({ a: ok, c: ok }, ['a'], /c : spécification inattendue/);
  campaignRefused({ a: ok }, [], /spécifications attendues absente/); campaignRefused({ a: ok }, undefined, /spécifications attendues absente/);
  // The lot's own campaign: the four views of the first delivery and the three long-session ones.
  assert.deepEqual(imageSpecNames().sort(), ['gros-plan-bois', 'gros-plan-brasier', 'phase-bois', 'phase-brasier', 'temps-long-bois', 'temps-long-brasier', 'temps-long-torche']);
  for (const name of ['temps-long-bois', 'temps-long-brasier', 'temps-long-torche']) assert.ok(lookSpecs()[name].renderTimeOffset >= 3700, name);
});

test('C127: the fingerprints of a recipes check against those of another', () => {
  const frames = (hashes) => hashes.map((sha256, i) => ({ time: i + 1, sha256 }));
  const reference = { bois: { frames: frames(['a', 'b', 'c']).map((f) => ({ time: f.time, image: { sha256: f.sha256 } })) },
    fumee: { frames: [{ time: 1, image: { sha256: 'x' } }] } };
  const ids = ['bois', 'fumee'];
  const same = [{ id: 'bois', round: 1, frames: frames(['a', 'b', 'c']) }, { id: 'fumee', round: 1, frames: frames(['x']) }];
  const identical = compareFingerprints(same, reference, { expectedIds: ids });
  assert.deepEqual(identical.totals, { references: 4, identical: 4, different: 0, missing: 0, unreferenced: 0 });
  assert.deepEqual([identical.ok, identical.recipes, identical.failures], [true, 2, []]);
  // An image without a reference (the instant 0 s of a check) is counted apart and refuses nothing.
  const extra = [{ id: 'bois', round: 1, frames: [{ time: 0, sha256: 'z' }, ...frames(['a', 'b', 'c'])] }, same[1]];
  assert.deepEqual([compareFingerprints(extra, reference, { expectedIds: ids }).ok, compareFingerprints(extra, reference, { expectedIds: ids }).totals.unreferenced], [true, 1]);
  const refused = (runs, pattern, options = { expectedIds: ids }) => { const v = compareFingerprints(runs, reference, options); assert.equal(v.ok, false); assert.match(v.failures.join('\n'), pattern); };
  // Review of C127: one recipe of the six, all its images identical, is not the control.
  refused([same[0]], /fumee : 0 capture/);
  assert.equal(compareFingerprints(same, reference).ok, false); assert.match(compareFingerprints([same[0]], reference).failures.join(), /recettes attendues absente/);
  refused([...same, same[0]], /bois : 2 capture/);
  refused([...same, { id: 'torche', round: 1, frames: frames(['a']) }], /torche : recette inattendue/);
  refused(same, /torche : 0 capture/, { expectedIds: [...ids, 'torche'] });
  // A recipe captured but without any reference image (a control compared with one that lacks it).
  const lacking = compareFingerprints(same, { bois: reference.bois, fumee: { frames: [] } }, { expectedIds: ids });
  assert.equal(lacking.ok, false); assert.match(lacking.failures.join(), /fumee : aucune image de référence/);
  assert.equal(compareFingerprints(same, { bois: reference.bois }, { expectedIds: ids }).ok, false);
  // One byte of one image, an image not captured, nothing captured.
  const changed = compareFingerprints([{ id: 'bois', round: 1, frames: frames(['a', 'B', 'c']) }, same[1]], reference, { expectedIds: ids });
  assert.deepEqual([changed.ok, changed.totals.different, changed.rows[0].different], [false, 1, 1]);
  refused([{ id: 'bois', round: 1, frames: frames(['a', 'b']) }, same[1]], /non capturée/);
  refused([], /0 capture/); refused(undefined, /0 capture/);
  // A control that is incomplete, or whose sources moved, on either side.
  refused(same, /contrôle incomplet/, { expectedIds: ids, complete: false });
  refused(same, /sources modifiées pendant le contrôle/, { expectedIds: ids, sourceUnchanged: false });
  refused(same, /comparaison incomplet/, { expectedIds: ids, against: { complete: false, sourceUnchanged: true } });
  refused(same, /contrôle de comparaison/, { expectedIds: ids, against: { complete: true, sourceUnchanged: undefined } });
});

test('C127: the march that reads the volume is compared byte for byte with another checkout\'s', () => {
  const code = (fragment, vertex = 'fn main() {}') => ({ volume: { material: 'core/flame-volume', fragment, vertex } });
  const fragment = 'let detail = textureSampleLevel( noise, sampler, coord, 0.0 ).xyz - 0.5;';
  assert.deepEqual(sameMarch(code(fragment), code(fragment)), { ok: true, failures: [] });
  // One character, in either stage; a code that is absent; one that reads no texture at all.
  assert.match(sameMarch(code(fragment), code(fragment.replace('0.5', '0.50'))).failures.join(), /fragment de la marche du volume différent/);
  assert.match(sameMarch(code(fragment), code(fragment, 'fn main() { }')).failures.join(), /vertex de la marche du volume différent/);
  assert.equal(sameMarch(code(''), code('')).ok, false);
  assert.equal(sameMarch({}, code(fragment)).ok, false); assert.equal(sameMarch(code(fragment), {}).ok, false); assert.equal(sameMarch(undefined, undefined).ok, false);
  assert.match(sameMarch(code('let x = 1.0;'), code('let x = 1.0;')).failures.join(), /aucune lecture de texture/);
});

test('C167: flowmap detail phases stay bounded, blend without a jump and keep their offset for a whole cycle', () => {
  const T = DETAIL_FLOW_PERIOD;
  for (const time of [0, 0.01, T / 4, T / 2, T * 0.999, T, 7.3, 1e4 + 0.123, 4.5 * 3600 + 0.37, 1e7 + 0.2]) {
    const f = detailFlowPhases(time);
    for (const age of f.ages) assert.ok(age >= 0 && age < T, `age ${age} at ${time}`);
    assert.ok(Math.abs(f.weights[0] + f.weights[1] - 1) < 1e-12);
    assert.ok(f.norm >= 1 - 1e-12 && f.norm <= Math.SQRT2 + 1e-12);
    for (const o of f.offsets) for (const x of o) assert.ok(x >= 0 && x < 1);
    // The variance of one read is kept: (w0² + w1²)·norm² = 1.
    assert.ok(Math.abs((f.weights[0] ** 2 + f.weights[1] ** 2) * f.norm ** 2 - 1) < 1e-12);
  }
  // A phase restarts only when its weight is zero: its offset and age jump, its contribution does not.
  for (let cycle = 0; cycle < 50; cycle++) {
    for (const k of [0, 1]) {
      const restart = (cycle + (k ? 0.5 : 0)) * T;
      const before = detailFlowPhases(restart - 1e-9), after = detailFlowPhases(restart + 1e-9);
      assert.ok(before.weights[k] < 1e-6 && after.weights[k] < 1e-6, `phase ${k} restarts at weight 0`);
      // The other phase is continuous through the restart.
      const o = 1 - k;
      assert.deepEqual(before.offsets[o], after.offsets[o]);
      assert.ok(Math.abs(before.ages[o] - after.ages[o]) < 1e-6);
    }
  }
  // Same cycle, same offset; consecutive cycles differ; the two phases differ.
  assert.deepEqual(detailFlowPhases(0.05).offsets[0], detailFlowPhases(0.55).offsets[0]);
  assert.notDeepEqual(detailFlowOffset(3, 0), detailFlowOffset(4, 0));
  assert.notDeepEqual(detailFlowOffset(3, 0), detailFlowOffset(3, 1));
  assert.throws(() => detailFlowPhases(Number.NaN), RangeError);
  assert.throws(() => detailFlowPhases(1, 0), RangeError);
  assert.throws(() => detailFlowPhases(1, Infinity), RangeError);
  assert.throws(() => detailFlowPhases(1e300, 1e-300), RangeError);
});

test('C167: flowmap detail coordinate and blend (mirror of the march)', () => {
  assert.deepEqual(clampFlowVelocity([0, 1, 0]), [0, 1, 0]);
  const fast = clampFlowVelocity([0, 30, 40]);
  assert.ok(Math.abs(Math.hypot(...fast) - DETAIL_FLOW_MAX_SPEED) < 1e-12);
  // Age 0: the noise is read at the ordinary place plus the cycle offset; then it moves back along v.
  assert.deepEqual(detailFlowCoordinate([0.1, 0.2, 0.3], [0, 2, 0], 0, [0, 0, 0], 9), [0.1 * 9, 0.2 * 9, 0.3 * 9]);
  const aged = detailFlowCoordinate([0, 0, 0], [0, 2, 0], 0.5, [0.25, 0, 0], 9);
  assert.deepEqual(aged, [0.25, -9, 0]);
  // The blend never leaves the reach the empty-space skip halo was sized for. At t = T/4 the
  // weights are (½, ½) and the normalisation √2: unbounded, equal reads of ±0.5 would give ±0.707.
  const f = detailFlowPhases(DETAIL_FLOW_PERIOD / 4);
  assert.ok(Math.abs(f.norm - Math.SQRT2) < 1e-12);
  const reach = 0.5;
  const blended = blendFlowDetail([0.5, -0.5, 0.2], [0.5, -0.5, 0.2], f, reach);
  assert.deepEqual(blended.slice(0, 2), [0.5, -0.5]);
  assert.ok(Math.abs(blended[2] - 0.2 * Math.SQRT2) < 1e-12);
  // Two octaves: the carried first octave (≤ 0.5) plus the ordinary second one keep the ordinary reach 0.5·(1 + W).
  const total = flowDetailWithFineOctave(blended, [0.5, -0.5, 0.5], DETAIL_OCTAVE2_WEIGHT);
  for (const x of total) assert.ok(Math.abs(x) <= 0.5 * (1 + DETAIL_OCTAVE2_WEIGHT) + 1e-12);
  assert.deepEqual(flowDetailWithFineOctave(blended, null, DETAIL_OCTAVE2_WEIGHT), blended);
  assert.deepEqual(blendFlowDetail([0.1, 0, 0], [0.3, 0, 0], { weights: [1, 0], norm: 1, ages: [0, 0], offsets: [[0, 0, 0], [0, 0, 0]] }, reach), [0.1, 0, 0]);
});

test('C167: the march gates the flowmap behind its uniform and the renderer follows the export rules', () => {
  const source = readFileSync(new URL('../src/core/render/FlameVolumeRenderer.ts', import.meta.url), 'utf8');
  assert.match(source, /If\(u\.detailFlow\.greaterThan\(0\.5\)/);
  // One octave per phase: the phase read is a single noise read, the fine octave is read once outside the phases.
  assert.match(source, /const phaseRead = \(age: Node, offset: Node\): Node => read\(/);
  assert.match(source, /setDetailFlow\(on: boolean\): void \{[\s\S]*?if \(!this\.exportTarget\) this\.applyDetailFlow\(\);/);
  assert.match(source, /this\.applyDetailLattice\(\);\s*\/\/ C167[^\n]*\n\s*this\.applyDetailFlow\(\);/);
});

test('C178: the rim light stands behind the plume from every side, and follows the recipe light', () => {
  for (const azimuth of [0, 1, 2.5, 4, 6]) {
    const right = [Math.cos(azimuth), 0, -Math.sin(azimuth)], d = rimDirection(right);
    // Camera at `right` × up looks along (right.z, 0, −right.x): the light is ahead of it, above, off axis.
    assert.ok(Math.abs(Math.hypot(...d) - 1) < 1e-12);
    assert.ok(d[0] * right[2] + d[2] * -right[0] > 0.5); assert.ok(d[1] > 0.3); assert.ok(d[0] * right[0] + d[2] * right[2] > 0.3);
  }
  assert.ok(rimDirection([0, 0, 0]).every(Number.isFinite));
  assert.deepEqual(rimColour([0, 0, 0], 3), [0, 0, 0]); assert.deepEqual(rimColour([1, 1, 1], 0), [0, 0, 0]);
  const night = rimColour([0.05, 0.05, 0.06], 2), day = rimColour([0.9, 0.85, 0.8], 2);
  assert.ok(night[2] < day[2] / 10); assert.ok(day[2] > day[0], 'cold');
});

test('C178: tears only remove density, leave the flame and the thick smoke, and are off at 0', () => {
  for (const noise of [-0.5, -0.05, 0, 0.1, 0.5]) for (const sigma of [0, 0.5, 8, 80]) for (const cool of [0, 0.4, 1]) {
    const f = tearFactor(noise, sigma, 0.02, cool, SMOKE_LOOK.tears);
    assert.ok(f >= 0 && f <= 1); assert.equal(tearFactor(noise, sigma, 0.02, cool, 0), 1);
    if (cool === 0) assert.equal(f, 1);
  }
  assert.ok(tearFactor(0.5, 0.5, 0.02, 1, 1) < 0.1, 'a thin edge tears'); assert.ok(tearFactor(0.5, 80, 0.02, 1, 1) > 0.99, 'the body stays');
  assert.equal(smokeCoolness(0, 0.55), 1); assert.equal(smokeCoolness(1, 0.55), 0);
  // The phase stays on the period whatever the session length, and a period of it changes nothing.
  for (const t of [0, 12.5, 1e5]) assert.ok(tearPhase(t, 5.5, 0.9, [1, 0, -2]).every((x) => x >= 0 && x < 1));
  const period = 1 / (5.5 * 0.9 * TEAR_FREQUENCY[1]);
  assert.ok(Math.abs(tearPhase(0.3, 5.5, 0.9, [0, 0, 0])[1] - tearPhase(0.3 + period, 5.5, 0.9, [0, 0, 0])[1]) < 1e-9);
});

test('C178: openness, scattering tone and shoulder: bounds, neutral values, constant hue', () => {
  assert.ok(Math.abs(OPENNESS_PATHS.reduce((sum, p) => sum + p.weight, 0) - 1) < 1e-12);
  assert.ok(Math.abs(OPENNESS_SAMPLES.reduce((sum, p) => sum + p.span, 0) - 1) < 1e-12);
  for (const path of OPENNESS_PATHS) assert.ok(Math.abs(Math.hypot(...path.direction) - 1) < 1e-12);
  assert.ok(Math.abs(skyOpenness(() => 0, 1) - 1) < 1e-12); assert.ok(Math.abs(skyOpenness(() => 2, 0.5) - Math.exp(-1)) < 1e-12);
  assert.ok(skyOpenness((p) => (p === 0 ? 1e3 : 0), 1) > 0.7, 'one blocked path is not night');
  for (const heat of [0, 0.3, 2]) assert.ok(Math.abs(scatterAlbedo(heat, 0.55, 0.65, 0) - 0.65) < 1e-12);
  assert.ok(scatterAlbedo(0, 0.55, 0.65, 1) > 0.65 && scatterAlbedo(0, 0.55, 0.65, 1) <= 1); assert.ok(scatterAlbedo(1, 0.55, 0.65, 1) < 0.65);
  assert.deepEqual(shoulderColour([9, 4, 1], 0), [9, 4, 1]); assert.deepEqual(shoulderColour([SHOULDER_KNEE, 0.5, 0.1], 1), [SHOULDER_KNEE, 0.5, 0.1]);
  let last = 0;
  for (const k of [1, 1.2, 2, 5, 50]) {
    const [r, g, b] = shoulderColour([k, k * 0.5, k * 0.1], SMOKE_LOOK.shoulder);
    assert.ok(r > last && r <= k); last = r; assert.ok(Math.abs(g / r - 0.5) < 1e-12 && Math.abs(b / r - 0.1) < 1e-12);
  }
});

test('C188: a skin thinner than the step is averaged exactly, whatever the steps', () => {
  const { heat, width } = FLAME_SHEETS;
  for (const [h0, h1] of [[0, 2], [2, 0], [0.7, 0.9], [0.8, 0.8001], [0.78, 0.79], [0, 0.1], [3, 3]]) {
    let sum = 0; const n = 20000;
    for (let i = 0; i < n; i += 1) sum += Math.exp(-(((h0 + (h1 - h0) * (i + 0.5) / n - heat) / width) ** 2));
    assert.ok(Math.abs(sheetMean(h0, h1, heat, width) - sum / n) < 6e-3, `${h0} → ${h1}`);
    assert.ok(Math.abs(sheetMean(h0, h1, heat, width) - sheetMean(h1, h0, heat, width)) < 1e-12, 'même peau dans les deux sens');
  }
  // A skin of one centimetre crossed by steps of three: where the samples fall hardly matters, unlike a plain read.
  const front = (x) => 2 * Math.min(1, Math.max(0, x / 0.05)), ds = 0.03;
  const across = (shift, read) => {
    let total = 0, before = 0;
    for (let x = -0.1 + shift * ds; x < 0.2; x += ds) { const h = front(x); total += read(before, h) * ds; before = h; }
    return total;
  };
  const swing = (read) => { const v = Array.from({ length: 10 }, (_, i) => across(i / 10, read)); return (Math.max(...v) - Math.min(...v)) / Math.max(...v); };
  const plain = swing((_, h) => Math.exp(-(((h - heat) / width) ** 2))), averaged = swing((a, b) => sheetMean(a, b, heat, width));
  assert.ok(plain > 0.9 && averaged < 0.5 * plain, `${averaged} contre ${plain}`);
  assert.equal(sheetEmission(0.8, 0.8, 0, 0), 0, 'sans suie, pas de lumière : le pied bleu reste bleu');
  assert.ok(sheetEmission(0.8, 0.8, 1, 1) < 0.01 * sheetEmission(0.8, 0.8, 1, 0), 'le gaz non brûlé contre le bois reste sombre');
  assert.equal(sheetEmission(0.8, 0.8, 1, 0), FLAME_SHEETS.strength / (1 + FLAME_SHEETS.soot));
  assert.deepEqual(['bougie', 'chalumeau', 'bois', 'torche', 'brasier'].map((id) => sheetsSuit({ id })), [false, false, true, true, true]);
});

test('C188: a recipe may set its own sheets; the Torch keeps the whole of its clear core', () => {
  for (const preset of PRESETS) { const p = recipeSheets(preset); assert.deepEqual(Object.keys(p), Object.keys(FLAME_SHEETS)); assert.ok(Object.values(p).every(Number.isFinite) && p.strength > 0 && p.width > 0 && p.body >= 0 && p.body <= 1); }
  const torch = PRESETS.find((preset) => preset.id === 'torche'), own = recipeSheets(torch);
  // C210: the film of the wood fires.
  const wood = PRESETS.find((preset) => preset.id === 'bois');
  for (const film of [recipeSheets(foyerPreset(wood, 'buches')), ...['bois', 'brasier', 'cabane'].map((id) => recipeSheets(PRESETS.find((preset) => preset.id === id)))]) {
    const near = (x, y, e, text) => assert.ok(Math.abs(x - y) <= e, `${text} : ${x} ≠ ${y}`);
    assert.equal(FLAME_SHEETS.contrast, 0, 'neutre pour les autres recettes'); assert.deepEqual(filmFire([0.7, 0.3, 0.1], FLAME_SHEETS), [0.7, 0.3, 0.1]);
    for (const grey of [0, 0.02, 0.4, 3]) assert.deepEqual(filmFire([grey, grey, grey], film), [grey, grey, grey], 'la fumée grise ne change pas');
    let past = -1; for (let l = 0; l < 6; l += 0.01) { const now = filmFire([l, l * 0.3, l * 0.02], film); assert.ok(now.every((v) => Number.isFinite(v) && v >= 0) && now[0] >= past, 'toujours croissant, jamais négatif'); assert.ok(now[0] <= l * FILM_GAIN[1] + 1e-9); past = now[0]; }
    const [dim, bright] = [0.2, 1.6].map((l) => filmFire([l * film.pivot, l * film.pivot * 0.3, 0], film)[0] / (l * film.pivot)); assert.ok(dim < 0.3 && bright > 1.4, 'creux sombres, peaux vives');
    // Between flame and smoke, no line darker than both.
    for (let k = 0; k <= 50; k += 1) { const m = k / 50, mixed = filmFire([0.9 * m + 0.12, 0.3 * m + 0.12, 0.02 * m + 0.12], film); assert.ok(Math.max(...mixed) >= 0.12 - 1e-9, 'pas de liseré noir'); }
    const seen = filmFire([1, 0.3, 0.02], film); assert.ok(film.blue >= 1 ? seen[2] <= 0.02 * 1.0001 : seen[2] < 0.75 * 0.02 * seen[0], 'moins de bleu, ou le pied bleu des bûches tel quel (C243)');
  }
  assert.equal(own.body, 1, 'le cœur n’est pas assombri'); assert.ok(own.strength < FLAME_SHEETS.strength); assert.equal(sheetEmission(1, 1, 0, 0, own), 0, 'pied bleu gardé');
  assert.deepEqual(recipeSheets(PRESETS.find((preset) => preset.id === 'fumee')), { ...FLAME_SHEETS });
  // Settings given while off, as at the build of a recipe: nothing is drawn, the button then uses them.
  const volume = c127Volume(); volume.setFlameSheets(false, own);
  assert.equal(volume.flameSheets, false); assert.equal(volume.sheetUniforms.body.value, 1);
  volume.setFlameSheets(true); assert.deepEqual(Object.fromEntries(Object.entries(volume.sheetUniforms).map(([k, u]) => [k, u.value])), own);
  volume.dispose();
});

test('C243: the film keeps the same skins on every grid, smeared by the shutter, never past the halo of the skip', () => {
  const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
  // Eight reads whose mean is the place itself, whatever the gas does; the cube is whole.
  for (let k = 0; k < 3; k += 1) assert.ok(Math.abs(mean(SOFT_TAPS.map((tap) => tap.corner[k]))) < 1e-12);
  assert.equal(new Set(SOFT_TAPS.map((tap) => tap.corner.join())).size, 8); assert.ok(Math.abs(mean(SOFT_TAPS.map((tap) => tap.along))) < 1e-12);
  assert.ok(SOFT_REACH <= OCCUPANCY_BLOCK - 1, 'dans le halo du saut des vides');
  for (const velocity of [[0, 0, 0], [0.3, 1.2, -0.2], [0, 3, 0], [9, 40, 5]]) for (const [radius, cell] of [[1, 0.007], [0.57, 0.014]]) {
    const reads = softReads(velocity, radius, cell);
    for (let k = 0; k < 3; k += 1) { assert.ok(Math.abs(mean(reads.map((r) => r[k]))) < 1e-9, 'rien ne se déplace'); assert.ok(reads.every((r) => Math.abs(r[k]) <= SOFT_REACH + 1e-9), 'portée bornée'); }
  }
  // Slow gas: the streak is the path covered while the shutter is open.
  const slow = softReads([0, 0.6, 0], 0, 0.014).map((r) => r[1]); assert.ok(Math.abs(Math.max(...slow) - Math.min(...slow) - 0.6 * FILM_SHUTTER / 0.014) < 1e-9);
  // Whole on the fine grids, slight on the coarse ones, absent when not asked.
  assert.equal(filmSoftness(0, 0.007), 0); assert.equal(filmSoftness(0.008, 0.007), 1); assert.ok(filmSoftness(0.008, 0.014) < 0.6);
  assert.equal(filmStrength(17, 0, 1), 17); assert.equal(filmStrength(17, 1, 0), 17, 'les autres feux ne changent pas'); assert.equal(filmStrength(17, filmSoftness(0.008, 1.8 / 128), 1), 17, 'réglé en M'); assert.ok(filmStrength(17, 1, 1) > 17 * 1.7 && filmStrength(17, 1, 1) < 17 * 1.8, 'grille fine : peaux plus minces, même éclat');
  // A ripple of two cells goes; a tongue of sixteen stays.
  const kept = (period) => { const reads = softReads([0, 0, 0], 1, 0.007); return Math.abs(mean(reads.map((r) => Math.cos(2 * Math.PI * r[0] / period) * Math.cos(2 * Math.PI * r[1] / period)))); };
  assert.ok(kept(4) < 0.05 && kept(16) > 0.8, `${kept(4)} ${kept(16)}`);
  // The renderer: light pass each image while it is read, nothing without the film, back to 0 when off.
  const volume = c127Volume(), u = volume.sheetUniforms, own = recipeSheets(PRESETS.find((preset) => preset.id === 'bois'));
  volume.setFlameSheets(true, own); assert.equal(u.soften.value, filmSoftness(own.soften, volume.solver.grid.cellSize)); assert.ok(u.soften.value > 0); assert.equal(u.strength.value, filmStrength(own.strength, u.soften.value, own.even));
  volume.setFlameSheets(true, { contrast: 0 }); assert.equal(u.soften.value, 0, 'sans film, l’image d’avant');
  volume.setFlameSheets(false, own); assert.equal(u.soften.value, 0);
  volume.dispose();
  // Filmed recipes keep the smoke glow they ask for in Détaillé and Ultra.
  for (const id of ['detailed', 'ultra']) {
    const logs = foyerPreset(PRESETS.find((preset) => preset.id === 'bois'), 'buches'), base = { ...DEFAULT_RENDER, ...logs.render }, patch = resolveUltraRenderPatch(id, 'XL', logs, base);
    assert.equal(patch.pyroGlow, base.pyroGlow); assert.ok(!('multiScatter' in patch));
  }
});

test('C188: the sheets are uniforms only; an export keeps its own', () => {
  const volume = c127Volume(), material = volume.mesh.material, u = volume.sheetUniforms;
  assert.equal(volume.flameSheets, false); assert.equal(u.strength.value, 0);
  volume.syncFrame(1, 0);
  const before = [volume.u.detailAmplitude.value, volume.u.detailOctaves.value];
  assert.deepEqual(before, [volume.params.detailAmplitude, volume.params.detailOctaves]);
  volume.setFlameSheets(true); volume.syncFrame(1, 0);
  assert.equal(volume.flameSheets, true); assert.equal(volume.mesh.material, material);
  assert.deepEqual([u.strength.value, u.heat.value, u.width.value, u.soot.value, u.fuel.value, u.body.value], [FLAME_SHEETS.strength, FLAME_SHEETS.heat, FLAME_SHEETS.width, FLAME_SHEETS.soot, FLAME_SHEETS.fuel, FLAME_SHEETS.body]);
  assert.deepEqual([volume.u.detailAmplitude.value, volume.u.detailOctaves.value], [0, 0], 'le bruit du feu n’est plus lu');
  volume.setSmokeLook(true); volume.syncFrame(1, 0);
  assert.equal(volume.u.detailOctaves.value, before[1], 'la fumée sculptée garde son bruit'); assert.equal(volume.u.detailAmplitude.value, 0);
  volume.setSmokeLook(false); volume.setFlameSheets(false); volume.syncFrame(1, 0);
  assert.equal(volume.flameSheets, false); assert.deepEqual([volume.u.detailAmplitude.value, volume.u.detailOctaves.value], before);
  // C210: the film leaves the sharpening of C76 out; without the film it comes back.
  volume.setParams({ sharpen: 1 });
  for (const [on, contrast, sharpen] of [[true, 0, 1], [true, 1.4, 0], [false, 1.4, 1]]) { volume.setFlameSheets(on, { contrast }); volume.syncFrame(1, 0); assert.equal(volume.u.sharpen.value, sharpen); assert.equal(u.contrast.value, on ? contrast : 0); }
  volume.setFlameSheets(false, { contrast: 0 });
  volume.exportTarget = { dispose() {}, output: null, size: 1 };
  volume.setFlameSheets(true); assert.equal(volume.flameSheets, false);
  volume.endExport(); assert.equal(volume.flameSheets, true);
  volume.exportTarget = { dispose() {}, output: null, size: 1 };
  volume.setFlameSheets(false); volume.endExport(true); assert.equal(volume.flameSheets, true, 'demande oubliée après une perte de la carte');
  volume.dispose(); volume.setFlameSheets(false); assert.equal(volume.flameSheets, true);
});

test('C178: off allocates nothing; on owns a light volume, its pass and a material, all released with it', () => {
  const volume = c127Volume();
  const before = volume.mesh.material, output = volume.pipeline.outputNode;
  volume.setSmokeLook(false);
  assert.equal(volume.smokeLook, false); assert.equal(volume.smokeLight, null); assert.equal(volume.smokeComputePass, null); assert.equal(volume.marchMaterials.smoke, null);
  volume.setSmokeLook(true);
  const first = volume.marchMaterials.smoke, light = volume.smokeLight;
  assert.equal(volume.mesh.material, first); assert.equal(first.name, 'core/flame-volume-smoke'); assert.equal(volume.detailLattice, false);
  assert.deepEqual([light.texture.image.width, light.texture.image.height, light.texture.image.depth], volume.lightDims);
  let released = 0;
  first.addEventListener('dispose', () => { released += 1; });
  // The noise source changes under the look: a new smoke material, the same light volume.
  volume.setDetailLattice(true);
  assert.equal(released, 1); assert.equal(volume.detailLattice, true); assert.equal(volume.mesh.material, volume.marchMaterials.smoke); assert.equal(volume.smokeLight, light);
  volume.setDetailLattice(false);
  assert.equal(volume.detailLattice, false); assert.equal(volume.mesh.material, volume.marchMaterials.smoke); assert.equal(volume.marchMaterials.lattice, null);
  const second = volume.marchMaterials.smoke;
  second.addEventListener('dispose', () => { released += 1; }); light.texture.addEventListener('dispose', () => { released += 1; });
  volume.setSmokeLook(false);
  assert.equal(released, 3); assert.equal(volume.mesh.material, before); assert.equal(volume.smokeLight, null); assert.equal(volume.smokeUniforms.shoulder.value, 0);
  assert.equal(volume.pipeline.outputNode, output, 'the composition graph does not change');
  // On with the lattices then off: back to the lattice march.
  volume.setDetailLattice(true); volume.setSmokeLook(true); volume.setSmokeLook(false); assert.equal(volume.mesh.material, volume.marchMaterials.lattice);
  volume.setSmokeLook(true);
  const owned = [volume.marchMaterials.smoke, volume.smokeLight.texture]; let gone = 0;
  for (const o of owned) o.addEventListener('dispose', () => { gone += 1; });
  volume.dispose(); volume.dispose(); assert.equal(gone, 2); assert.equal(volume.smokeLight, null);
  volume.setSmokeLook(true); assert.equal(volume.smokeLight, null);
});

/** What forestPack.ts delivers, with blank pictures and one triangle per scan. */
const blankForest = (dispose = () => undefined) => {
  const maps = new Proxy({}, { get: () => new THREE.Texture() }), shapes = new Map();
  for (const [name, count] of [['branche', 3], ['ecorce', 4], ['fougere', 4], ['herbe', 5]]) for (let k = 1; k <= count; k += 1) shapes.set(`${name}-${k}`, new THREE.PlaneGeometry());
  for (const name of ['pit', 'tronc', 'souche']) shapes.set(name, new THREE.PlaneGeometry());
  return { color: maps, relief: maps, sky: new THREE.Texture(), shapes, dispose };
};
const forestSettled = async (group) => { while (group.userData.forest === 'loading') await new Promise((resolve) => { setTimeout(resolve, 20); }); return group.userData.forest; };

test('C241: the clearing keeps the hearth flat and bare, and its trees away from the camera', () => {
  for (let k = 0; k < 400; k += 1) { const a = k * 2.4, r = CLEARING.flat * (k / 400); assert.equal(groundHeight(Math.cos(a) * r, Math.sin(a) * r), 0); }
  const layout = forestLayout(); assert.deepEqual(layout, forestLayout()); assert.ok(layout.trunks.length >= 10 && layout.ferns.length > 8 && layout.tufts.length > 8);
  const spots = layout.trunks; const away = (p) => Math.hypot(p.x, p.z) / SCAN_HEIGHT;
  spots.forEach((a, i) => {
    assert.ok(away(a) >= CLEARING.trees - 1e-9, `${away(a)}`);
    for (const b of spots.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 0.9, 'two trunks in one another');
    const p = pineTrunk(a).getAttribute('position'), n = pineTrunk(a).getAttribute('normal'); assert.ok(p.count > 0 && p.array.every(Number.isFinite) && n.array.every(Number.isFinite) && n.count === p.count);
  });
  for (const p of [...layout.ferns, ...layout.tufts, ...layout.branches, ...layout.debris, layout.log, layout.stump]) assert.ok(away(p) > 0.4 && Number.isFinite(p.turn) && p.scale > 0, 'nothing lies in the fire');
  assert.ok(PIT_TOPS.every((top) => top > 0 && top < 0.4)); assert.ok(treePlaces(5, 4, 8, 3).every((p) => Math.hypot(p.x, p.z) >= 4 - 1e-9));
});

test('C241: the scanned forest comes after the fire, replaces the drawn stones and is given back', async () => {
  const make = (source) => {
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x0b0b0e);
    const bed = new THREE.Group(), stones = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshStandardNodeMaterial()); bed.name = 'core/ember-bed'; stones.name = 'core/stones'; bed.add(stones); scene.add(bed);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 8), new THREE.MeshStandardNodeMaterial()), weather = new Weather();
    return { scene, stones, weather, ambience: new Ambience(scene, floor, weather, source) };
  };
  let released = 0, asked = 0; const pack = blankForest();
  const source = { forest: () => { asked += 1; return Promise.resolve(pack); }, dispose: () => { released += 1; } };
  const { ambience, stones, weather } = make(source), group = ambience.group, part = (name) => group.getObjectByName(`core/clearing-${name}`);
  ambience.apply('clairiere', 1.8, { hearthCenter: [0, 0] });
  assert.ok(part('ground') && !part('trunks'), 'the fire is lit in a bare night'); assert.equal(await forestSettled(group), 'ready');
  for (const name of ['ground', 'sky', 'pit', 'trunks', 'log', 'stump', 'branches', 'bark', 'ferns', 'tufts', 'needles', 'moonlight', 'skylight']) assert.ok(part(name), name);
  assert.equal(stones.visible, false, 'the scanned ring replaces the drawn one');
  const owned = new Set(); let gone = 0; const lent = new Set(pack.shapes.values());
  group.traverse((o) => { if (o.geometry && !lent.has(o.geometry)) owned.add(o.geometry); if (o.material) owned.add(o.material); });
  for (const item of owned) item.addEventListener('dispose', () => { gone += 1; }); for (const shape of lent) shape.addEventListener('dispose', () => { assert.fail('the pack outlives the décor'); });
  ambience.apply('studio', 1.8); assert.equal(gone, owned.size); assert.equal(stones.visible, true); assert.equal(released, 0);
  // Left before it is there: nothing arrives in the next décor.
  ambience.apply('clairiere', 1.8, { hearthCenter: [0, 0] }); ambience.apply('studio', 1.8); await new Promise((resolve) => { setTimeout(resolve, 80); });
  assert.equal(group.children.length, 0); assert.equal(asked, 2); ambience.dispose(); assert.equal(released, 1); weather.dispose();
  // No file: the drawn stones come back, the misty night stays.
  const warn = console.warn; console.warn = () => undefined;
  const lost = make({ forest: () => Promise.reject(new Error('404')), dispose: () => undefined });
  lost.ambience.apply('clairiere', 1.8, { hearthCenter: [0, 0] }); assert.equal(await forestSettled(lost.ambience.group), 'absent'); console.warn = warn;
  assert.equal(lost.stones.visible, true); assert.ok(lost.ambience.group.getObjectByName('core/clearing-ground')); lost.ambience.dispose(); lost.weather.dispose();
});

test('C241: the Basis transcoder works where code made from strings is refused', async () => {
  const code = readFileSync(new URL('../public/basis/basis_transcoder.js', import.meta.url), 'utf8');
  assert.equal(code, transcoder(), 'regenerate with scripts/refonte/c241-basis.mjs'); assert.ok(!/newFunc|eval\(/.test(code));
  const wasmBinary = readFileSync(new URL('../public/basis/basis_transcoder.wasm', import.meta.url));
  const context = vm.createContext({ WebAssembly, console, performance, TextDecoder, setTimeout, URL }, { codeGeneration: { strings: false } });
  assert.throws(() => vm.runInContext('new Function("return 1")', context));
  vm.runInContext(code + '; globalThis.make = BASIS;', context); const basis = await new Promise((resolve) => { const module = { wasmBinary, onRuntimeInitialized: () => resolve(module) }; context.make(module); });
  basis.initializeBasis();
  for (const [name, alpha] of [['buche-couleur', true], ['sol-relief', false], ['fougere-couleur', true]]) {
    const file = new basis.KTX2File(vm.runInContext('(n) => new Uint8Array(n)', context)(0).constructor.from(readFileSync(new URL(`../public/scene-library/foret/${name}.ktx2`, import.meta.url))));
    assert.ok(file.isValid(), name); assert.ok(file.getWidth() >= 512 && file.getLevels() > 5); assert.equal(Boolean(file.getHasAlpha()), alpha, name); assert.ok(file.startTranscoding());
    const size = file.getImageTranscodedSizeInBytes(3, 0, 0, 13), out = vm.runInContext('(n) => new Uint8Array(n)', context)(size); // RGBA32, a small level
    assert.ok(file.transcodeImage(out, 3, 0, 0, 13, 0, -1, -1), name); assert.ok(new Set(out).size > 8, 'a picture, not a flat colour'); file.close(); file.delete();
  }
});

test('C217: the plain and the quarry leave the scene and the camera free', () => {
  for (let k = 0; k < 400; k += 1) { const a = k * 2.4, r = 2 * (k / 400); assert.ok(plainHeight(Math.cos(a) * r, Math.sin(a) * r) === 0); }
  for (let k = 0; k < 400; k += 1) assert.ok(Math.abs(plainHeight(Math.cos(k) * k * 0.1, Math.sin(k) * k * 0.1)) < 0.2, 'no hill hides the horizon');
  const p = quarryGeometry().getAttribute('position'), again = quarryGeometry().getAttribute('position'); assert.deepEqual(p.array, again.array); assert.ok(p.array.every(Number.isFinite));
  let top = 0; for (let i = 0; i < p.count; i += 1) { const r = Math.hypot(p.getX(i), p.getZ(i)); if (r < 2.9) assert.equal(p.getY(i), 0, 'the floor is flat where the boards land'); if (r < 7) top = Math.max(top, p.getY(i)); if (r < 3) assert.ok(p.getY(i) < 0.15, 'no wall inside the turn of the camera'); }
  assert.ok(top > 1.4 && top < 2.6, `${top}`);
  // Every face of the ground looks up or inwards: none is seen from behind from the middle of the pit.
  const n = quarryGeometry().getAttribute('normal'); let back = 0; for (let i = 0; i < p.count; i += 3) if (n.getX(i) * -p.getX(i) + n.getY(i) * (0.4 - p.getY(i)) + n.getZ(i) * -p.getZ(i) < -0.2 * Math.hypot(p.getX(i), p.getZ(i)) && Math.hypot(p.getX(i), p.getZ(i)) < 4) back += 1;
  assert.ok(back < p.count / 3 * 0.02, `${back}`);
  assert.equal(blockPlaces().length, QUARRY.blocks); for (const b of blockPlaces()) { const r = Math.hypot(b.x, b.z); assert.ok(Number.isFinite(b.turn) && r > 1.8 && r < QUARRY.floor - 0.4 && b.x + b.z < 1, 'behind the crate, clear of it'); }
});

test('C201: the clearing replaces the studio floor, then gives everything back', () => {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x0b0b0e);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 8), new THREE.MeshStandardNodeMaterial()), weather = new Weather(), ambience = new Ambience(scene, floor, weather);
  assert.ok(AMBIENCES.some((entry) => entry.id === 'clairiere')); assert.equal(AMBIENCES[0].id, 'studio', 'le fond noir reste le premier choix');
  assert.deepEqual(AMBIENCES.map((entry) => entry.id), ['studio', 'clairiere', 'plaine', 'carriere', 'lune', 'forge', 'mouille']);
  for (const [id, least] of [['plaine', 6], ['carriere', 8]]) { // C217: the same contract for the two open places.
    ambience.apply(id, 4); assert.equal(floor.visible, false); assert.ok(scene.fog && scene.background.equals(scene.fog.color));
    const kept = new Set(); let gone = 0; ambience.group.traverse((o) => { if (o.geometry) { kept.add(o.geometry); kept.add(o.material); } }); assert.ok(kept.size >= least, `${id} ${kept.size}`);
    for (const item of kept) item.addEventListener('dispose', () => { gone += 1; }); ambience.apply('studio', 4); assert.equal(gone, kept.size, id); assert.equal(floor.visible, true);
  }
  ambience.apply('clairiere', 1.8);
  assert.equal(floor.visible, false); assert.ok(scene.fog);
  const owned = new Set(); let released = 0;
  ambience.group.traverse((o) => { if (o.geometry) { owned.add(o.geometry); owned.add(o.material); } });
  assert.ok(owned.size >= 2); for (const item of owned) item.addEventListener('dispose', () => { released += 1; });
  // A new recipe rebuilds the décor at its size: nothing of the former one is left.
  ambience.apply('clairiere', 3.6); assert.equal(released, owned.size);
  ambience.apply('studio', 1.8);
  assert.equal(floor.visible, true); assert.equal(scene.fog, null); assert.equal(ambience.group.children.length, 0); assert.equal(scene.background.getHex(), 0x0b0b0e);
  ambience.apply('clairiere', 1.8); ambience.dispose(); assert.equal(floor.visible, true); assert.equal(scene.children.includes(ambience.group), false);
  weather.dispose();
});

test('C221: pyroclastic smoke glow is neutral at 0, bounded, and deepens from orange to crimson-brown', () => {
  assert.equal(DEFAULT_RENDER.pyroGlow, 0);
  assert.ok(TSL_ONLY_RENDER_KEYS.includes('pyroGlow'));
  const off = { ...DEFAULT_RENDER, pyroGlow: 0 };
  assert.deepEqual(pyroSmokeSource(3, 0.2, 0.5, 0.4, off), [0, 0, 0]);
  const on = { ...DEFAULT_RENDER, fireGlow: 0, pyroGlow: 1.4, sootExtinction: 14, smokeAlbedo: 0.36 };
  assert.deepEqual(pyroSmokeSource(0, 0.2, 0.5, 0.4, on), [0, 0, 0]);
  assert.deepEqual(pyroSmokeSource(3, 0.2, 0, 0.4, on), [0, 0, 0]);
  // Orange near strong fire glow & moderate soot -> deeper red-brown in thick/dim billowing soot.
  const nearFire = pyroSmokeSource(3, 0.2, 0.12, 0.2, on);
  const deepSmoke = pyroSmokeSource(0.4, 0.2, 0.9, 0.2, on);
  assert.ok(nearFire[0] > nearFire[1] && nearFire[1] > nearFire[2] && nearFire[0] > 0);
  assert.ok(deepSmoke[0] > deepSmoke[1] && deepSmoke[1] > deepSmoke[2] && deepSmoke[0] > 0);
  assert.ok(nearFire[1] / nearFire[0] > deepSmoke[1] / deepSmoke[0], 'deep smoke must shift toward red-brown');
  // Hot flame core does not receive pyroclastic smoke glow.
  assert.equal(pyroSmokeMask(0, on.heatFloor), 1);
  assert.equal(pyroSmokeMask(on.heatFloor + 0.6, on.heatFloor), 0);
  // Billow carving stays in [0, 1] and multi-scatter boost stays bounded.
  for (const nx of [-0.5, 0, 0.5]) for (const ny of [-0.5, 0, 0.5]) {
    const billow = pyroBillowFactor(nx, ny);
    assert.ok(billow >= 0 && billow <= 1);
    const carve = pyroCarveMultiplier(billow, 6, 0.02, 1, 1.5);
    assert.ok(carve >= 1 - PYRO_BILLOW_CARVE - 1e-12 && carve <= 1 + 1e-12);
  }
  assert.equal(pyroEffectiveMultiScatter(0, 0), 0);
  assert.ok(pyroEffectiveMultiScatter(0, 1.4) > 0.5 && pyroEffectiveMultiScatter(0, 3) <= 1);
  // fireGlowGather activates when pyroGlow > 0 even if fireGlow === 0.
  const field = (p) => ({ heat: 2, soot: 0.2, inside: Math.abs(p[0] - 8) < 20 });
  assert.equal(fireGlowGather(field, [8, 8, 8], off), 0);
  assert.ok(fireGlowGather(field, [8, 8, 8], on) > 0);
});

test('C218b: ultraProfile stays neutral on low/balanced tiers and scales pyroGlow, multiScatter, XL steps and C189 smoke', () => {
  const bois = getPreset('bois');
  const brasier = getPreset('brasier');
  const cabane = getPreset('cabane');
  const bougie = getPreset('bougie');
  const fumee = getPreset('fumee');
  const chalumeau = getPreset('chalumeau');
  const baseBois = { ...DEFAULT_RENDER, ...bois.render };
  for (const id of ['approx', 'fluid', 'balanced']) {
    assert.deepEqual(resolveUltraRenderPatch(id, 'M', bois, baseBois), {
      pyroGlow: baseBois.pyroGlow,
      fireGlowRadius: baseBois.fireGlowRadius,
    });
    assert.equal(ULTRA_PROFILES[id].shadowMapSize, 0);
  }
  assert.equal(tierGlowRadiusScale('S'), 1);
  assert.equal(tierGlowRadiusScale('M'), 1);
  assert.ok(tierGlowRadiusScale('L') > 1 && tierGlowRadiusScale('XL') > tierGlowRadiusScale('L'));
  // C243: the filmed recipes keep their own glow (test above); the factors serve the others.
  const plain = { ...bois, flameSheets: true };
  const detailedL = resolveUltraRenderPatch('detailed', 'L', plain, baseBois);
  const ultraXL = resolveUltraRenderPatch('ultra', 'XL', plain, baseBois);
  assert.ok(detailedL.pyroGlow > baseBois.pyroGlow);
  assert.ok(ultraXL.pyroGlow > detailedL.pyroGlow);
  assert.ok(ultraXL.multiScatter >= 0.85 && detailedL.multiScatter >= 0.5);
  assert.ok(ultraXL.fireGlowRadius > detailedL.fireGlowRadius && detailedL.fireGlowRadius > baseBois.fireGlowRadius);
  assert.equal(ultraXL.raySteps, 160);
  assert.equal(resolveUltraRenderPatch('ultra', 'XL', brasier, { ...DEFAULT_RENDER, ...brasier.render }).raySteps, 128);
  // Cabane has no preset pyroGlow yet gains the profile floor in Détaillé/Ultra.
  const cabaneUltra = resolveUltraRenderPatch('ultra', 'XL', cabane, { ...DEFAULT_RENDER, ...cabane.render });
  assert.equal(cabaneUltra.pyroGlow, ULTRA_PROFILES.ultra.pyroGlowFloor);
  assert.equal(resolveUltraRenderPatch('ultra', 'XL', bougie, { ...DEFAULT_RENDER, ...bougie.render }).pyroGlow, undefined);
  assert.equal(resolveUltraRenderPatch('ultra', 'XL', chalumeau, { ...DEFAULT_RENDER, ...chalumeau.render }).pyroGlow, undefined);
  // Sculpted smoke policy respects explicit choice, keeps SMOKE_LOOK on fumee, skips bougie/chalumeau.
  assert.equal(resolveProfileSmokeLook('ultra', bois, false).enabled, false);
  assert.equal(resolveProfileSmokeLook('balanced', bois, true).enabled, true);
  assert.deepEqual(resolveProfileSmokeLook('ultra', fumee, null).params, SMOKE_LOOK);
  assert.equal(resolveProfileSmokeLook('balanced', bois, null).enabled, false);
  assert.equal(resolveProfileSmokeLook('ultra', bois, null).enabled, true);
  assert.equal(resolveProfileSmokeLook('ultra', cabane, null).enabled, true);
  assert.equal(resolveProfileSmokeLook('ultra', bougie, null).enabled, false);
  assert.equal(resolveProfileSmokeLook('ultra', chalumeau, null).enabled, false);
  assert.ok(resolveProfileSmokeLook('ultra', bois, null).params.rim < SMOKE_LOOK.rim, 'wood fire rim stays subtle');
});

test('C218b: fireShadowMap config, origin sway and FireFieldLight.disposeShadow are bounded and idempotent', () => {
  const bois = getPreset('bois');
  const cabane = getPreset('cabane');
  const bougie = getPreset('bougie');
  assert.equal(fireShadowConfig('balanced', bois, false).enabled, false);
  assert.equal(fireShadowConfig('fluid', bois, false).enabled, false);
  assert.equal(fireShadowConfig('ultra', bougie, false).enabled, false);
  assert.equal(fireShadowConfig('ultra', bois, true).enabled, false);
  const d = fireShadowConfig('detailed', bois, false);
  const u = fireShadowConfig('ultra', bois, false);
  assert.deepEqual([d.enabled, d.mapSize, u.enabled, u.mapSize], [true, 512, true, 1024]);
  assert.ok(d.near > 0 && d.far > d.near && u.shadowFloor > 0 && u.shadowFloor < d.shadowFloor);
  // Origin stays finite, clamped above near, still at activity 0, leans with wind.
  const idle0 = fireShadowOrigin(bois, [0.1, -0.05], 0, [5, 0, 0], 0, d.near);
  const idle1 = fireShadowOrigin(bois, [0.1, -0.05], 12.3, [5, 0, 0], 0, d.near);
  assert.deepEqual(idle0, idle1);
  const windy = fireShadowOrigin(bois, [0, 0], 4, [10, 0, -10], 1, d.near);
  assert.ok(windy.every(Number.isFinite) && windy[1] >= d.near * 1.6);
  assert.ok(windy[0] > 0.1 && windy[2] < -0.1);
  const cabinPos = fireShadowOrigin(cabane, [-0.32, 0.55], 2, [0, 0, 0], 1, u.near);
  assert.ok(cabinPos[0] > -0.4 && cabinPos[0] < -0.15 && cabinPos[2] > 0.35 && cabinPos[1] > 0.25);
  // FireFieldLight shadow disposal is idempotent.
  const light = new FireFieldLight({}, 1);
  assert.ok(light.shadow && light.distance === 0);
  light.disposeShadow();
  light.disposeShadow();
});

test('C239: fireShadowOrigin overrideY and showcaseLook slot/heat helpers', () => {
  const brasier = getPreset('brasier');
  const d = fireShadowConfig('detailed', brasier, false);
  const autoY = fireShadowOrigin(brasier, [0, 0], 0, [0, 0, 0], 0, d.near);
  const override = fireShadowOrigin(brasier, [0, 0], 0, [0, 0, 0], 0, d.near, 0.92);
  assert.equal(override[1], 0.92);
  assert.notEqual(override[1], autoY[1]);
  assert.equal(fireShadowOrigin(brasier, [0, 0], 0, [0, 0, 0], 0, d.near, null)[1], autoY[1]);
  assert.equal(showcaseSlotForMesh('Arbre_tronc'), 'bark');
  assert.equal(showcaseSlotForMesh('Arbre_rameaux'), 'bark');
  assert.equal(showcaseSlotForMesh('Arbre_feuillage'), 'oakLeaf');
  assert.equal(showcaseSlotForMesh('Ruine_pierre'), 'stone');
  assert.equal(showcaseSlotForMesh('Ruine_bois'), 'timber');
  assert.equal(showcaseSlotForMesh('Ruine_charpente'), 'timber');
  assert.equal(showcaseSlotForMesh('Ruine_ferraille'), 'iron');
  assert.equal(showcaseSlotForMesh('Unknown'), null);
  assert.ok(showcaseHeatProfile('oakLeaf').translucency > 0 && showcaseHeatProfile('oakLeaf').ember > 1);
  assert.ok(showcaseHeatProfile('bark').ember > showcaseHeatProfile('stone').ember);
});

test('C240: polar shadows, length-preserving wind bend, needles and hearth stone layout', () => {
  // Polar UV <-> point round-trip across angles including seam around ±π.
  for (const [dx, dz] of [[0.5, 0], [-0.5, 0.001], [-0.5, -0.001], [0.8, 1.4], [-2.1, -0.9], [0, -3.5]]) {
    const [u, v] = polarShadowUv(dx, dz, 0.23, 6.5);
    assert.ok(u >= 0 && u < 1 && v >= 0 && v <= 1, `uv bounds ${u},${v}`);
    const [rx, rz] = polarShadowPoint(u, v, 0.23, 6.5);
    assert.ok(Math.hypot(rx - dx, rz - dz) < 1e-6, `round-trip ${dx},${dz} -> ${rx},${rz}`);
  }
  const occ = { x: 0.9, y: 0.08, z: 0, rx: 0.14, ry: 0.1, rz: 0.18, yaw: 0.2 };
  // Point between fire and stone stays fully lit; point behind stone is shadowed and softens with distance.
  const front = seenPastOccluder(0.45, 0, 0, 0, 0.28, 0, 0.12, occ);
  const behindNear = seenPastOccluder(1.28, 0, 0, 0, 0.28, 0, 0.12, occ);
  const behindFar = seenPastOccluder(2.8, 0, 0, 0, 0.28, 0, 0.12, occ);
  assert.equal(front, 1, 'front of stone must not be shadowed');
  assert.ok(behindNear < 0.35, `behind stone near=${behindNear}`);
  assert.ok(behindFar > behindNear, `shadow must soften with distance: ${behindNear} -> ${behindFar}`);
  assert.ok(stoneContactAo(occ.x + 0.16, occ.z, [occ]) < 0.95);
  assert.equal(stoneContactAo(5, 5, [occ]), 1);

  const bytes = buildPolarShadowData({
    center: [0, 0], lampY: 0.28, lampRadius: 0.12, near: 0.24, far: 5.0, occluders: [occ], width: 128, height: 32,
  });
  assert.equal(bytes.length, 128 * 32 * 4);
  const minVis = Math.floor(POLAR_SHADOW.minVisibility * 255);
  let minSeen = 255;
  for (let i = 0; i < bytes.length; i += 4) {
    assert.ok(bytes[i] >= minVis, `minVisibility violated: ${bytes[i]} < ${minVis}`);
    minSeen = Math.min(minSeen, bytes[i]);
  }
  assert.ok(minSeen < 160, `expected shadowed texels in polar map, minSeen=${minSeen}`);

  // Length-preserving wind bend keeps roots pinned, preserves length exactly and returns identity on zero wind.
  assert.deepEqual(windBendMain([0, 0, 0], [1, -0.5], 0.8), [0, 0, 0]);
  assert.deepEqual(windBendMain([0.1, 0.5, -0.05], [0, 0], 0.8), [0.1, 0.5, -0.05]);
  for (const p of [[0.02, 0.4, 0.01], [-0.08, 0.9, 0.12], [0, 1.4, 0]]) {
    const bent = windBendMain(p, [0.45, -0.22], 0.65);
    assert.ok(Math.abs(Math.hypot(...bent) - Math.hypot(...p)) < 1e-6, `length changed: ${p} -> ${bent}`);
    assert.ok(bent[0] > p[0] && bent[2] < p[2]);
  }
  assert.ok(windTriangleWave(0.5) === 1 && windSmoothCurve(0.5) === 0.5);
  const fl = windDetailFlutter([0, 1, 0], 1.23, [0.4, 0.9], [0.02, 0.01]);
  assert.ok(fl.every(Number.isFinite) && Math.hypot(...fl) <= 0.031);

  // Hearth stones & needles are deterministic and valid.
  const stones = hearthStonePlaces([0.05, -0.02]);
  assert.equal(stones.length, 14);
  assert.deepEqual(stones, hearthStonePlaces([0.05, -0.02]));
  assert.ok(stones.every((s) => s.rx > 0 && s.ry > 0 && s.rz > 0 && Number.isFinite(s.rotY)));
  const needles = needlePlaces();
  assert.equal(needles.length, CLEARING.needles);
  assert.ok(needles.every((n) => Math.hypot(n.x, n.z) >= 0.29 - 1e-9 && n.len > 0 && Number.isFinite(n.pitch)));

  // Ambience accepts hearthStones + setShadowMapActive and disposes polar map + needles cleanly.
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x0b0b0e);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 8), new THREE.MeshStandardNodeMaterial());
  const weather = new Weather();
  const ambience = new Ambience(scene, floor, weather);
  ambience.apply('clairiere', 1.8, {
    hearthCenter: [0, 0],
  });
  ambience.setShadowMapActive(true);
  ambience.setShadowMapActive(false);
  const owned = new Set(); let released = 0;
  ambience.group.traverse((o) => { if (o.geometry) { owned.add(o.geometry); owned.add(o.material); } });
  for (const item of owned) item.addEventListener('dispose', () => { released += 1; });
  ambience.apply('studio', 1.8);
  assert.equal(released, owned.size);
  ambience.dispose(); weather.dispose();
});
