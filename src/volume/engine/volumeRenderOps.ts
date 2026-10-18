/**
 * Volume material, post-process and diagnostic slice rendering.
 * Attached to VolumeFireEngine prototype (`this` = engine).
 */
import * as THREE from 'three/webgpu';
import { installVolumeBackgroundIsolation } from '../render/volumeBackgroundIsolation';
import {
  Fn,
  If,
  Loop,
  cameraPosition,
  float,
  fract,
  hue,
  interleavedGradientNoise,
  max,
  min,
  mix,
  pass,
  positionWorld,
  renderOutput,
  saturation,
  screenCoordinate,
  screenUV,
  select,
  smoothstep,
  texture,
  texture3D,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { VolumeTemporalMeanNode } from '../render/VolumeTemporalMeanNode';
import { prefersReducedMotion } from '../prefersReducedMotion';
import { bilateralBlur } from 'three/addons/tsl/display/BilateralBlurNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import { sharpen } from 'three/addons/tsl/display/SharpenNode.js';
import { snoise } from 'three/addons/tsl/math/curlNoise.js';
import {
  BLUE_NOISE_TILE_SIZE,
  createBlueNoiseTexture,
} from '../blueNoise';
import {
  BLACKBODY_COOLING_START,
  BLACKBODY_COOLING_END,
  BLACKBODY_LUT_SIZE,
  BLACKBODY_TEMPERATURE_MAX_K,
  BLACKBODY_TEMPERATURE_MIN_K,
  generateBlackbodyLut,
} from '../blackbody';
import {
  FIRE_FOOT_BAND_END,
  FIRE_FOOT_BAND_START,
  FIRE_FOOT_FLOOR_GAIN,
  FIRE_FOOT_HOT_END,
  FIRE_FOOT_HOT_START,
  FIRE_FOOT_INTENSITY_END,
  FIRE_FOOT_INTENSITY_START,
  FIRE_TEMPERATURE_SOFT_KNEE,
  FIRE_TONGUE_INTENSITY_END,
  FIRE_TONGUE_INTENSITY_START,
  FIRE_TONGUE_LOOK_OPEN,
  FIRE_TONGUE_LOOK_START,
  FIRE_TONGUE_MEET,
  SMOKE_COLUMN_FLOOR_GAIN,
  SMOKE_COLUMN_GAP_END,
  SMOKE_COLUMN_GAP_START,
  SMOKE_COLUMN_HOT_END,
  SMOKE_COLUMN_HOT_START,
  SMOKE_COLUMN_INTENSITY_END,
  SMOKE_COLUMN_INTENSITY_START,
} from '../fireEmissionTransfer';
import { safeDispose } from '../volumeEngineHelpers';
import { VOLUMETRIC_LAYER } from '../volumeEngineConstants';
import { FlameVolumeMaterial } from '../render/FlameVolumetricLightingModel';
import type {
  FlameVolumeMaterialHost,
  TslNode,
  VolumeRenderHost,
  VolumeRenderOpsCtor,
} from './volumeEngineHost';
import type { VolumeControls, VolumeDebugView as SceneDebugView, VolumeSliceAxis } from '../../types';
type VolumeDebugView = SceneDebugView | 'flame' | 'vorticity';
import { resolveVolumeShadowsEnabled } from '../volumeShadows';
import { bilateralDenoiseSettings } from '../spatialDenoise';
import { prepareEmissionReconstruction } from './volumeEmissionReconstructionOps';
import { sampleFlameTrilinear } from './volumeFlameOps';
import { refreshFlameOpticalState } from './volumeFlameOpticalOps';
import { createFlameDetailNoiseTexture } from '../flameDetailNoise';
import { FLAME_DETAIL_SCALE, FLAME_DETAIL_RISE, sanitizeFlameDetail } from '../flameDetailModel';
import { FLAME_BLUE_RADIANCE } from '../flameColorModel';
import { flameBlueMaskNode, flameDarkConeGainNode, flameGammaGainNode, flameSootAlbedoNode, flameSootMaskNode } from '../flameColorNodes';
import { sampleFlameQuadratic } from './volumeFlameReconstructionOps';
import {addSteamAppearanceNode} from './volumeSteamAppearance';

/** Safe ray-start jitter as a fraction of stepSize. Full-step (1) is grainy. */
export const SAFE_SPATIAL_JITTER = 0.4;

/** Look-only. Hot cores on the floor lose radiance; cold samples stay at 1. */
function hotCoreFloorGain(
  host: { uVolumeCenter: TslNode; uVolumeWorldSize: TslNode },
  positionRay: TslNode,
  temperature: TslNode,
  fireIntensity: TslNode,
) {
  const temperaturePositive = max(temperature, float(0));
  const temperatureLook = temperaturePositive.div(
    temperaturePositive.add(FIRE_TEMPERATURE_SOFT_KNEE),
  );
  const floorY = host.uVolumeCenter.y.sub(host.uVolumeWorldSize.y.mul(0.5));
  const heightAboveFloor = positionRay.y.sub(floorY);
  const footBand = smoothstep(FIRE_FOOT_BAND_START, FIRE_FOOT_BAND_END, heightAboveFloor);
  const hotCore = smoothstep(FIRE_FOOT_HOT_START, FIRE_FOOT_HOT_END, temperatureLook);
  const fire = smoothstep(FIRE_FOOT_INTENSITY_START, FIRE_FOOT_INTENSITY_END, fireIntensity);
  return mix(float(1), mix(float(FIRE_FOOT_FLOOR_GAIN), float(1), footBand), hotCore.mul(fire));
}

/**
 * Look-only. A cooling tongue keeps a linear shoulder up to FIRE_TONGUE_MEET.
 * Hotter samples stay on look^power. Rollback: drop the shoulder (max of crushed only).
 */
function fireTongueRadiance(
  temperatureLook: TslNode,
  power: TslNode,
  fireIntensity: TslNode,
) {
  const look = temperatureLook.clamp(0, 1);
  const crushed = look.pow(power);
  const window = smoothstep(FIRE_TONGUE_LOOK_START, FIRE_TONGUE_LOOK_OPEN, look);
  const intensity = smoothstep(
    FIRE_TONGUE_INTENSITY_START,
    FIRE_TONGUE_INTENSITY_END,
    fireIntensity,
  );
  const shoulder = look.mul(float(FIRE_TONGUE_MEET).pow(power.sub(1))).mul(window).mul(intensity);
  return max(crushed, shoulder);
}

/** Look-only. Hot unlit smoke thins on the plate. Lit fire and cold sheets stay. */
function buoyantSmokeFloorGain(
  host: { uVolumeCenter: TslNode; uVolumeWorldSize: TslNode },
  positionRay: TslNode,
  temperature: TslNode,
  fireIntensity: TslNode,
) {
  const temperaturePositive = max(temperature, float(0));
  const temperatureLook = temperaturePositive.div(
    temperaturePositive.add(FIRE_TEMPERATURE_SOFT_KNEE),
  );
  const floorY = host.uVolumeCenter.y.sub(host.uVolumeWorldSize.y.mul(0.5));
  const heightAboveFloor = positionRay.y.sub(floorY);
  const band = smoothstep(SMOKE_COLUMN_GAP_START, SMOKE_COLUMN_GAP_END, heightAboveFloor);
  const hot = smoothstep(SMOKE_COLUMN_HOT_START, SMOKE_COLUMN_HOT_END, temperatureLook);
  const unlit = float(1).sub(smoothstep(
    SMOKE_COLUMN_INTENSITY_START,
    SMOKE_COLUMN_INTENSITY_END,
    fireIntensity,
  ));
  return mix(
    float(1),
    mix(float(SMOKE_COLUMN_FLOOR_GAIN), float(1), band),
    hot.mul(unlit),
  );
}

/** r185 `Fn` overloads treat tuple-destructure as NodeBuilder. */
const tslFn = Fn as unknown as (
  impl: (...args: TslNode[]) => TslNode,
) => TslNode & { setLayout: (layout: object) => TslNode };

function createVolumeMaterial(host: VolumeRenderHost): void {
    // TSL requires setLayout when an inline Fn returns a value (Three r185+).
    // Named functions must receive uniforms as explicit inputs: capturing the
    // color uniforms lets r185 reuse WGSL with bindings from another material.
    const fireRamp = tslFn(([temperature, endColor, midColor, startColor]: TslNode[]) => {
      const color = vec3(0).toVar();
      color.assign(mix(vec3(0), endColor, smoothstep(0.05, 0.35, temperature)));
      color.assign(mix(color, midColor, smoothstep(0.35, 0.65, temperature)));
      color.assign(mix(color, startColor, smoothstep(0.65, 1, temperature)));
      return color;
    }).setLayout({
      name: 'flameFireRamp',
      type: 'vec3',
      inputs: [
        { name: 'temperature', type: 'float' },
        { name: 'endColor', type: 'vec3' },
        { name: 'midColor', type: 'vec3' },
        { name: 'startColor', type: 'vec3' },
      ],
    });

    const phaseFunction = tslFn(([cosTheta, anisotropy]: TslNode[]) => {
      const g2 = anisotropy.mul(anisotropy);
      const denominator = float(1).add(g2).sub(float(2).mul(anisotropy).mul(cosTheta));
      return float(1).sub(g2).div(denominator.pow(1.5)).mul(0.079577);
    }).setLayout({
      name: 'flamePhaseFunction',
      type: 'float',
      inputs: [
        { name: 'cosTheta', type: 'float' },
        { name: 'anisotropy', type: 'float' },
      ],
    });

    // The visible and lit terms consume one shared detailed sample per ray
    // step. Safe still simplifies the shadow quadrature/transmission below.
    // Built once at material creation from the active quality profile.
    const detailNoiseTexture = createFlameDetailNoiseTexture();
    host.flameDetailNoiseTexture = detailNoiseTexture;
    host.textures.push(detailNoiseTexture);
    const cheapVolumeSampling = host.profile.cheapVolumeSampling;
    const getVolumeSample = ({ positionRay }: { positionRay: TslNode }) => {
      // Coarse max-density occupancy (exact emptiness for the block) then fine
      // sample. Empty coarse cells skip fine dye samples + detail noise.
      const uvw = positionRay.sub(host.uVolumeCenter)
        .div(host.uVolumeWorldSize).add(0.5).toVar();
      const baseUVW = uvw.clamp(0, 1).toVar();
      const density = float(0).toVar();
      const temperature = float(0).toVar();
      const age = float(0).toVar();
      const fuel = float(0).toVar();
      const sampleUVW = baseUVW.toVar();
      const coarseMajorant = host.coarseDensityNode
        ? host.coarseDensityNode.sample(baseUVW).level(0)
        : vec4(1, 1, 1, 1);
      // temperature in .g and fuel in .b so hot cores and unburnt puddles refine.
      If(
        coarseMajorant.r.add(coarseMajorant.g).add(coarseMajorant.b)
          .greaterThan(host.uCoarseEmptyThreshold),
        () => {
          const baseSample = host.dyeReadNode.sample(baseUVW).level(0);
          density.assign(baseSample.r);
          temperature.assign(baseSample.g);
          age.assign(baseSample.b);
          fuel.assign(baseSample.a);
          If(density.greaterThan(host.uEmptySpaceDensityDetail), () => {
            const distortion = texture3D(host.velocityA, uvw, 0).xyz
              .div(host.uVolumeWorldSize).mul(0.15);
            const warped = uvw.add(distortion).clamp(0, 1);
            const warpedSample = host.dyeReadNode.sample(warped).level(0);
            density.assign(warpedSample.r);
            temperature.assign(warpedSample.g);
            age.assign(warpedSample.b);
            fuel.assign(warpedSample.a);
            sampleUVW.assign(warped);

            if (material.flameDetailActive) {
              // One level-zero R8 sample, shared by lighting and emission.
              // No setLayout: the graph captures the owned texture/uniforms.
              const detail = texture3D(detailNoiseTexture,
                positionRay.mul(FLAME_DETAIL_SCALE)
                  .add(vec3(0, host.uTime.mul(-FLAME_DETAIL_RISE), 0))
                  .add(age.mul(.3)), 0).r.mul(2).sub(1);
              const positive = temperature.max(0);
              const look = positive.div(positive.add(FIRE_TEMPERATURE_SOFT_KNEE));
              const modulation = detail.mul(host.uFlameDetail).mul(smoothstep(.15, .5, look));
              temperature.mulAssign(modulation.add(1));
              density.mulAssign(modulation.mul(.5).add(1));
            } else if (!cheapVolumeSampling) {
              // Procedural micro-detail is reserved for fidelity profiles.
              // Interactive Safe keeps the velocity warp (organic shape)
              // without evaluating snoise at every ray step.
              const detail = snoise(
                positionRay.mul(4.2)
                  .add(vec3(0, age.mul(0.55).negate(), 0)),
              );
              density.mulAssign(detail.mul(0.14).add(0.93));
            }
          });
          const edge = min(sampleUVW, vec3(1).sub(sampleUVW));
          const topAndWalls = min(edge.x, min(edge.z, float(1).sub(sampleUVW.y)));
          density.mulAssign(smoothstep(
            0,
            host.uVolumeEdgeSoftness,
            topAndWalls,
          ));
        },
      );
      return { density, temperature, age, fuel, distortedUVW: sampleUVW };
    };

    // Planck blackbody chromaticity LUT (256×1 float RGBA, linear data).
    // Sampled inline in scatteringEmissiveNode — no setLayout Fn may capture
    // it (r185 device poison, see comment above castShadowNode).
    const blackbodyLutTexture = new THREE.DataTexture(
      generateBlackbodyLut(),
      BLACKBODY_LUT_SIZE,
      1,
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    blackbodyLutTexture.name = 'Flame Lab blackbody LUT';
    blackbodyLutTexture.minFilter = THREE.LinearFilter;
    blackbodyLutTexture.magFilter = THREE.LinearFilter;
    blackbodyLutTexture.wrapS = THREE.ClampToEdgeWrapping;
    blackbodyLutTexture.wrapT = THREE.ClampToEdgeWrapping;
    blackbodyLutTexture.generateMipmaps = false;
    blackbodyLutTexture.needsUpdate = true;
    host.blackbodyLutTexture = blackbodyLutTexture;
    host.textures.push(blackbodyLutTexture);

    // Forked VolumeNodeMaterial: 'legacy' compiles the upstream shader graph;
    // 'transmittance' exports 1-T in alpha and terminates rays at scene depth.
    // Mode + blending + depthNode are kept in sync by rebuildPostProcessing.
    const material = new FlameVolumeMaterial({}) as FlameVolumeMaterialHost;
    // World-space AABB follows the existing domain uniforms. Rollback: leave
    // these bounds null to retain the camera-to-surface march.
    material.flameBoundsMinNode = host.uVolumeCenter.sub(host.uVolumeWorldSize.mul(0.5));
    material.flameBoundsMaxNode = host.uVolumeCenter.add(host.uVolumeWorldSize.mul(0.5));
    material.steps = host.controlsSnapshot.raySteps;
    material.transparent = true;
    material.blending = THREE.AdditiveBlending;
    material.depthWrite = false;
    material.flameSampleNode = tslFn(({ positionRay }: { positionRay: TslNode }) => {
      const { density, temperature, age, fuel } = getVolumeSample({ positionRay });
      const film = fuel.mul(0.36).mul(float(1).sub(smoothstep(0.7, 4.0, temperature)));
      // Look-only. A hot unlit column thins against the plate. Fuel film,
      // stored density and lit fire stay. Rollback: omit smokeGain.
      const smokeGain = buoyantSmokeFloorGain(
        host,
        positionRay,
        temperature,
        host.uFireIntensity,
      );
      return vec4(density.mul(smokeGain).add(film), temperature, age, fuel);
    });
    material.flameOpticalActiveNode = host.uFlameOpticalActive;
    material.flameExtinctionGainNode = tslFn(({ volumeSample }: { volumeSample: TslNode }) => {
      const gain = float(1).toVar();
      If(host.uSootAbsorption.greaterThan(0), () => {
        const positive = volumeSample.y.max(0);
        const look = positive.div(positive.add(FIRE_TEMPERATURE_SOFT_KNEE));
        gain.addAssign(flameSootMaskNode(look, volumeSample.z).mul(host.uSootAbsorption));
      });
      return gain;
    });
    material.flameDepthRefinementNode = host.uFlameCameraForwardDepth;
    material.flameOpticalNode = tslFn(({ positionRay }: { positionRay: TslNode }) => {
      const optical = vec2(1, 0).toVar();
      If(host.uFlameOpticalActive.greaterThan(0.5), () => {
        const uvw = positionRay.sub(host.uVolumeCenter).div(host.uVolumeWorldSize).add(0.5).clamp(0, 1);
        // Independent of smoke occupancy: a flame-only cell still absorbs.
        // R32F has no core filtering; the selected 8/27-load sample is shared.
        const life: TslNode = float(0).toVar();
        If(host.uFlameReconstruction.greaterThan(0.5), () => {
          life.assign(sampleFlameQuadratic(host, host.flameA, uvw));
        }).Else(() => { life.assign(sampleFlameTrilinear(host, host.flameA, uvw)); });
        const glow = life.mul(5).clamp(0, 1);
        optical.assign(vec2(glow, glow.mul(host.uFlameOpacity)));
      });
      return optical;
    });
    // Safe uses spatial-only blue noise: one stable sample per pixel breaks
    // coherent ray-step bands without animated screen-door crawl. Fidelity
    // retains its temporal jitter. Amplitude is a fraction of stepSize — a
    // full step (1.0) reads as voxel grain at 40 steps / 0.42. Bands came
    // from a constant midpoint, not from needing a full-step dither.
    // Rollback grain: mul(1) or omit. Rollback bands: float(0.5).
    host.blueNoiseTexture = createBlueNoiseTexture(BLUE_NOISE_TILE_SIZE);
    host.textures.push(host.blueNoiseTexture);
    const tile = float(BLUE_NOISE_TILE_SIZE);
    // Cranley-Patterson-style scroll (irrational 2D sequence) for temporal reuse.
    const scroll = vec2(
      host.uRenderFrameIndex.mul(0.7548776662466927),
      host.uRenderFrameIndex.mul(0.5698402909980532),
    );
    const bnUV = fract(screenCoordinate.xy.div(tile).add(scroll));
    const blueNoise = texture(host.blueNoiseTexture, bnUV).r;
    const ign = interleavedGradientNoise(screenCoordinate);
    const stableNoise = texture(host.blueNoiseTexture, fract(screenCoordinate.xy.div(tile))).r;
    material.offsetNode = cheapVolumeSampling
      ? mix(stableNoise.mul(SAFE_SPATIAL_JITTER), fract(blueNoise.mul(0.9).add(ign.mul(0.1))), host.uTemporalJitter)
      : fract(blueNoise.mul(0.9).add(ign.mul(0.1)));

    // Scattering Fns close over many engine uniforms (volume center/size, dye
    // texture, light params). Attaching setLayout() caused Three r185 to emit
    // fragment WGSL that referenced missing object.nodeUniform* members
    // (nodeUniform1 = uVolumeWorldSize) and permanently poisoned the device
    // after pipeline rebuilds during multi-campaign runs.
    // One in-scatter tap on interactive; four exponential-step taps on
    // validation/fidelity. Tap i sits at 0.18·1.9^i world units toward the
    // key light (≈0.18 → 1.23, reaching through the whole plume instead of
    // 2 × 0.35); each sample is weighted by its segment width so the sum is a
    // proper optical-depth quadrature along the shadow ray. Weights are then
    // normalised to the pre-existing total (2 × 0.35) so a homogeneous medium
    // keeps the same optical depth at equal shadowAbsorption.
    const shadowTaps = (() => {
      if (cheapVolumeSampling) {
        // Interactive Safe: unchanged single tap (0.35-wide segment).
        return [{ distance: 0.5 * 0.35, weight: 0.35 }];
      }
      const distances = [0, 1, 2, 3].map((index) => 0.18 * 1.9 ** index);
      const widths = distances.map((distance, index) => (
        (distances[index + 1] ?? 0.18 * 1.9 ** 4) - distance
      ));
      const legacyTotalWidth = 2 * 0.35;
      const totalWidth = widths.reduce((sum, width) => sum + width, 0);
      return distances.map((distance, index) => ({
        distance,
        weight: widths[index] * (legacyTotalWidth / totalWidth),
      }));
    })();
    material.scatteringNode = tslFn(({
      positionRay,
      volumeSample,
    }: {
      positionRay: TslNode;
      volumeSample: TslNode;
    }) => {
      const density = volumeSample.x;
      // Empty-space soft skip: most ray steps sample air. Avoid in-scatter
      // taps + phase when density is negligible (SOTA raymarch practice).
      // Threshold rises under hybrid gpu-render / overload pressure.
      const scatterColor = vec3(0).toVar();
      If(density.add(volumeSample.w).greaterThan(host.uEmptySpaceDensityScatter), () => {
        const lightDirection = host.uKeyLightPosition.sub(positionRay).normalize();
        const weightedShadowDensity = float(0).toVar();
        for (const tap of shadowTaps) {
          const shadowPosition = positionRay.add(lightDirection.mul(tap.distance));
          const shadowUVW = shadowPosition.sub(host.uVolumeCenter)
            .div(host.uVolumeWorldSize).add(0.5);
          const shadowEdge = min(shadowUVW, vec3(1).sub(shadowUVW));
          const shadowFade = smoothstep(
            0,
            0.06,
            min(shadowEdge.x, min(shadowEdge.y, shadowEdge.z)),
          );
          weightedShadowDensity.addAssign(
            host.dyeReadNode.sample(shadowUVW).level(0).r.mul(shadowFade).mul(tap.weight),
          );
        }
        const opticalThickness = weightedShadowDensity.mul(host.uShadowAbsorption);
        const beer = opticalThickness.negate().exp();
        let transmission;
        if (cheapVolumeSampling) {
          // Skip powder / multi-scatter mix on interactive — fewer exp()s per step.
          transmission = beer.add(host.uShadowAmbient).clamp(0, 1);
        } else {
          const multiple = opticalThickness.mul(0.25).negate().exp().mul(0.5);
          const baseTransmission = mix(beer, beer.add(multiple), host.uMultiScattering);
          const powder = float(1).sub(opticalThickness.mul(2).negate().exp());
          transmission = mix(
            baseTransmission,
            baseTransmission.mul(powder),
            host.uPowderStrength,
          ).add(host.uShadowAmbient).clamp(0, 1);
        }
        const viewDirection = cameraPosition.sub(positionRay).normalize();
        const phase = phaseFunction(
          viewDirection.dot(lightDirection).clamp(-1, 1),
          host.uAsymmetry,
        );
        const fuelAlbedo = vec3(0.38, 0.13, 0.028).mul(volumeSample.w)
          .mul(float(1).sub(volumeSample.y.div(5).clamp(0, 1)));
        // Same floor cap as emission. Density in-scatter otherwise keeps the
        // hot base brighter than the body. Fuel albedo stays outside it.
        // Low fireIntensity (braise, unlit smoke) keeps full density lighting.
        const scatterFootGain = hotCoreFloorGain(
          host,
          positionRay,
          volumeSample.y,
          host.uFireIntensity,
        );
        scatterColor.assign(
          vec3(density).mul(scatterFootGain).add(fuelAlbedo).mul(transmission).mul(phase.mul(12.56637)),
        );
        if (material.flameColorActive) If(host.uSootStrength.greaterThan(0), () => {
          const positive = volumeSample.y.max(0);
          const look = positive.div(positive.add(FIRE_TEMPERATURE_SOFT_KNEE));
          scatterColor.assign(vec3(density).mul(flameSootAlbedoNode(look, volumeSample.z, host.uSootStrength))
            .mul(scatterFootGain).add(fuelAlbedo).mul(transmission).mul(phase.mul(12.56637)));
        });
      });
      return scatterColor;
    });

    material.scatteringEmissiveNode = tslFn(({
      positionRay,
      volumeSample,
      flameOpticalSample,
    }: {
      positionRay: TslNode;
      volumeSample: TslNode;
      flameOpticalSample: TslNode;
    }) => {
      const density = volumeSample.x;
      const temperature = volumeSample.y;
      const fuel = volumeSample.w;
      const emissiveColor = vec3(0).toVar();
      // Skip fire ramp / hue work in empty air (majority of ray steps).
      If(density.add(temperature).add(fuel).greaterThan(host.uEmptySpaceDensityEmissive), () => {
        const power = float(6).sub(host.uFireGlowSpread);
        // Simulation temperature spans [0, 12]. A rational soft knee keeps
        // radiance bounded while preserving the ordering of hot structures.
        const temperaturePositive = max(temperature, float(0));
        const temperatureLook = temperaturePositive
          .div(temperaturePositive.add(FIRE_TEMPERATURE_SOFT_KNEE))
          .toVar();
        const rampColor = fireRamp(
          temperatureLook,
          host.uFireEndColor,
          host.uFireMidColor,
          host.uFireStartColor,
        );
        // Artistic colour temperature = bounded response × peak kelvin, remapped
        // onto the chromaticity LUT span.
        const lutU = temperatureLook.mul(host.uFireBlackbodyTemperature)
          .sub(BLACKBODY_TEMPERATURE_MIN_K)
          .div(BLACKBODY_TEMPERATURE_MAX_K - BLACKBODY_TEMPERATURE_MIN_K)
          .clamp(0, 1) as TslNode;
        // Chromaticity alone has unit luminance even in the deepest red. Fade
        // cooling gas without changing the LUT, warm cores, scattering or fields.
        // This is an artistic model-temperature window, not emitted physical power.
        // Rollback: replace blackbodyGain with float(1).
        const blackbodyGain = smoothstep(BLACKBODY_COOLING_START, BLACKBODY_COOLING_END, temperatureLook);
        const blackbodyColor = texture(blackbodyLutTexture, vec2(lutU, 0.5)).rgb.mul(blackbodyGain);
        // Uniform-driven blend (0 = ramp, 1 = blackbody): switching the fire
        // colour mode never triggers a TSL rebuild.
        const fire = mix(rampColor, blackbodyColor, host.uFireBlackbodyMix)
          .mul(fireTongueRadiance(temperatureLook, power, host.uFireIntensity))
          .mul(host.uFireIntensity);
        const color = (hue as (color: TslNode, amount: TslNode) => TslNode)(
          saturation(fire as TslNode, host.uSaturation),
          host.uFireHue,
        );
        const distance = positionRay.sub(host.uKeyLightPosition).length();
        const keyAttenuation = float(400).div(max(distance.pow(2), float(16)));
        // Hot fire is mostly self-luminous; keep a mild key-light kiss.
        const attenuation = mix(float(1.45), keyAttenuation, 0.18);
        const sheetBoost = density.mul(1.55).add(temperature.mul(0.4)).add(0.012);
        const fuelFilm = vec3(0.92, 0.3, 0.05).mul(min(fuel.mul(0.55), float(1.6)))
          .mul(float(1).sub(temperatureLook.mul(0.88)));
        // Look-only. The stored temperature is not rewritten. Fuel film on
        // the floor stays outside the cap. Rollback: mul(float(1)).
        const footGain = hotCoreFloorGain(host, positionRay, temperature, host.uFireIntensity);
        emissiveColor.assign(color.mul(sheetBoost).mul(attenuation).mul(footGain).add(fuelFilm));
        If(host.uFlameOpticalActive.greaterThan(0.5), () => {
          // Same lifetime extinction drives source radiance. Temperature keeps
          // its artistic palette; cold fuel film remains a separate term.
          emissiveColor.assign(color.mul(flameOpticalSample.y).mul(host.uFlameBrightness)
            .mul(attenuation).mul(footGain).add(fuelFilm));
        });
        // Keep the neutral expression tree intact, including its rounding at
        // the half-float render target. Only opt-in colours overwrite it.
        if (material.flameColorActive) If(host.uEmissionGamma.greaterThan(1).or(host.uFlameBlueStrength.greaterThan(0)), () => {
          const colouredFire = fire.mul(flameGammaGainNode(temperatureLook, host.uEmissionGamma)).toVar();
          If(host.uFlameBlueStrength.greaterThan(0), () => {
            const radiance = fireTongueRadiance(temperatureLook, power, host.uFireIntensity)
              .mul(host.uFireIntensity).mul(flameGammaGainNode(temperatureLook, host.uEmissionGamma));
            colouredFire.assign(mix(colouredFire, host.uFlameBlueColor.mul(FLAME_BLUE_RADIANCE).mul(radiance),
              flameBlueMaskNode(temperatureLook, volumeSample.z, host.uFlameBlueStrength))
              .mul(flameDarkConeGainNode(temperatureLook, volumeSample.z, host.uFlameBlueStrength)));
          });
          const coloured = (hue as (color: TslNode, amount: TslNode) => TslNode)(
            saturation(colouredFire as TslNode, host.uSaturation), host.uFireHue);
          emissiveColor.assign(coloured.mul(sheetBoost).mul(attenuation).mul(footGain).add(fuelFilm));
          If(host.uFlameOpticalActive.greaterThan(0.5), () => {
            emissiveColor.assign(coloured.mul(flameOpticalSample.y).mul(host.uFlameBrightness)
              .mul(attenuation).mul(footGain).add(fuelFilm));
          });
        });
      });
      // The historical expression is left untouched at gain one. This is
      // an artistic source brightness, not a physical energy conversion.
      If(host.uVolumeEmissionGain.notEqual(1), () => emissiveColor.mulAssign(host.uVolumeEmissionGain));
      addSteamAppearanceNode(host,positionRay,density,temperature,emissiveColor);
      return emissiveColor;
    });

    host.volumeMaterial = material;
    host.materials.push(material);
    const volumeGeometry = new THREE.BoxGeometry(1, 1, 1);
    host.geometries.push(volumeGeometry);
    host.volumeMesh = new THREE.Mesh(volumeGeometry, material);
    host.volumeMesh.position.copy(host.volumeCenter);
    host.volumeMesh.scale.copy(host.volumeWorldSize);
    host.volumeMesh.receiveShadow = resolveVolumeShadowsEnabled(
      host.controlsSnapshot.volumeShadows,
      host.profile.shadowsEnabled,
    );
    host.volumeMesh.layers.disableAll();
    host.volumeMesh.layers.enable(VOLUMETRIC_LAYER);
    host.scene.add(host.volumeMesh);

    // Volumetric cast-shadow mesh raymarches into the shadow map (second
    // full volume pass). Keep the node for validation/fidelity; disable
    // cast/visibility on interactive Safe where GPU render was dominated.
    // Do not attach setLayout here: this Fn closes over TSL built-ins
    // (positionWorld, cameraPosition). An empty layout made r185 emit a
    // ShadowMaterial fragment that referenced unresolved v_positionWorld and
    // put the runtime into a permanent WebGPU error state on Metal/Chrome.
    const castShadowNode = tslFn(() => {
      const rayStart = positionWorld;
      const rayDirection = positionWorld.sub(cameraPosition).normalize().toVar();
      const steps = uniform('int').onRenderUpdate((frame) => {
        const currentMaterial = frame.material as { steps?: number } | null;
        const object = frame.object as { material?: { steps?: number } } | undefined;
        return currentMaterial?.steps || object?.material?.steps || material.steps;
      });
      const stepSize = host.uVolumeDiagonal.div(steps).toVar();
      const travelled = float(0).toVar();
      const transmittance = float(1).toVar();
      Loop(steps as TslNode, () => {
        const positionRay = rayStart.add(rayDirection.mul(travelled));
        const { density } = getVolumeSample({ positionRay });
        const absorption = density.mul(host.uShadowAbsorption).mul(0.01);
        transmittance.mulAssign(absorption.negate().mul(stepSize).exp());
        travelled.addAssign(stepSize);
      });
      transmittance.greaterThanEqual(0.99).discard();
      return vec4(vec3(0), transmittance.oneMinus().mul(5));
    });

    const shadowMaterial = new THREE.VolumeNodeMaterial();
    const historicalShadowKey = shadowMaterial.customProgramCacheKey.bind(shadowMaterial);
    shadowMaterial.customProgramCacheKey = () => historicalShadowKey()
      + (material.flameDetailActive ? ':sampled-flame-detail-1' : '');
    shadowMaterial.steps = Math.max(8, Math.round(material.steps * 0.5));
    shadowMaterial.offsetNode = material.offsetNode;
    shadowMaterial.castShadowNode = castShadowNode();
    shadowMaterial.shadowSide = THREE.FrontSide;
    shadowMaterial.colorWrite = false;
    shadowMaterial.depthWrite = false;
    shadowMaterial.blending = THREE.CustomBlending;
    shadowMaterial.blendEquation = THREE.AddEquation;
    shadowMaterial.blendSrc = THREE.ZeroFactor;
    shadowMaterial.blendDst = THREE.OneMinusSrcAlphaFactor;
    shadowMaterial.blendEquationAlpha = THREE.AddEquation;
    shadowMaterial.blendSrcAlpha = THREE.OneFactor;
    shadowMaterial.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    host.materials.push(shadowMaterial);

    const shadowGeometry = new THREE.BoxGeometry(1, 1, 1);
    host.geometries.push(shadowGeometry);
    host.volumeShadowMesh = new THREE.Mesh(shadowGeometry, shadowMaterial);
    host.volumeShadowMesh.position.copy(host.volumeCenter);
    host.volumeShadowMesh.scale.copy(host.volumeWorldSize);
    const shadowsEnabled = resolveVolumeShadowsEnabled(
      host.controlsSnapshot.volumeShadows,
      host.profile.shadowsEnabled,
    );
    host.volumeShadowMesh.castShadow = shadowsEnabled;
    host.volumeShadowMesh.visible = shadowsEnabled;
    host.scene.add(host.volumeShadowMesh);

    host.keyLight.layers.enable(VOLUMETRIC_LAYER);
    for (const record of host.emitters.values()) {
      if (!cheapVolumeSampling) {
        record.pointLight.layers.enable(VOLUMETRIC_LAYER);
      }
    }
  
}

function createRenderPipeline(host: VolumeRenderHost): void {
    host.renderPipeline = new THREE.RenderPipeline(host.renderer);
    const render = host.renderPipeline.render.bind(host.renderPipeline);
    host.renderPipeline.render = () => {
      prepareEmissionReconstruction(host);
      host.temporalPass?.prepareFrame(host.camera, host.renderer.domElement.width, host.renderer.domElement.height,
        host.volumePass?.getResolutionScale() ?? host.controlsSnapshot.renderScale,
        host.controlsSnapshot.temporalDenoiseDamp ?? 0.84, host.emitterSceneRevision);
      render();
    };
    const volumeLayer = new THREE.Layers();
    volumeLayer.disableAll();
    volumeLayer.enable(VOLUMETRIC_LAYER);

    host.scenePass = pass(host.renderScene ?? host.scene, host.camera);
    host.volumePass = pass(host.renderScene ?? host.scene, host.camera);
    installVolumeBackgroundIsolation(host.volumePass, () => host.controlsSnapshot.isolateVolumeBackground === true);
    host.volumePass.setLayers(volumeLayer);
    host.volumePass.setResolutionScale(host.controlsSnapshot.renderScale);
    // Spatial denoise kernels are (re)built in rebuildPostProcessing so the
    // user can switch Gaussian ↔ bilateral without remounting the pipeline.
    host.blurredVolumePass = null;
    rebuildPostProcessing(host, true);
  
}

/**
   * Build or rebuild the optional spatial denoise node for the volume pass.
   * Bilateral preserves fire silhouettes better than Gaussian; Gaussian is
   * softer and cheaper to reason about.
   */
function rebuildSpatialDenoisePass(host: VolumeRenderHost, controls: VolumeControls): TslNode | null {
    safeDispose(host.blurredVolumePass);
    host.blurredVolumePass = null;
    if (!controls?.denoise || !host.volumePass) return null;

    const strength = THREE.MathUtils.clamp(controls.denoiseStrength ?? 0.28, 0, 1);
    const mode = controls.denoiseMode === 'gaussian' ? 'gaussian' : 'bilateral';

    if (mode === 'bilateral') {
      // One blur-target texel between taps. Sigma controls the width independently.
      // Rollback: use settings.sigma for texelSpacing (historical wide blur).
      const settings = bilateralDenoiseSettings(strength);
      const node = bilateralBlur(
        host.volumePass,
        float(settings.texelSpacing),
        settings.sigma,
        settings.sigmaColor,
      ) as TslNode;
      if (node && typeof node === 'object') {
        node.resolutionScale = settings.resolutionScale;
      }
      host.blurredVolumePass = node;
      return node;
    }

    host.uDenoiseStrength.value = strength;
    host.blurredVolumePass = gaussianBlur(
      host.volumePass,
      host.uDenoiseStrength,
      1,
      { resolutionScale: 0.85 },
    );
    return host.blurredVolumePass;
  
}

function getDiagnosticUVW(host: VolumeRenderHost, axis: VolumeSliceAxis): TslNode {
    const slice = host.uSlicePosition.clamp(0.001, 0.999);
    if (axis === 'xy') {
      return vec3(screenUV.x, float(1).sub(screenUV.y), slice);
    }
    if (axis === 'xz') {
      return vec3(screenUV.x, slice, float(1).sub(screenUV.y));
    }
    return vec3(slice, float(1).sub(screenUV.y), screenUV.x);
  
}

function createSignedDiagnosticColor(_host: VolumeRenderHost, value: TslNode, scale: TslNode): TslNode {
    const signed = value.mul(scale).clamp(-1, 1);
    const positive = signed.max(0);
    const negative = signed.negate().max(0);
    const neutral = float(1).sub(signed.abs()).mul(0.06);
    return vec3(positive.add(neutral), neutral, negative.add(neutral));
  
}

function createDiagnosticOutputNode(host: VolumeRenderHost, view: VolumeDebugView, axis: VolumeSliceAxis, showGrid: boolean): TslNode {
    // Diagnostic nodes are built as a pure TSL expression graph (no Fn stack).
    // Never use If()/toVar() here: outside Fn(), currentStack is null →
    // "Cannot read properties of null (reading 'If')" on quality remount.
    const uvw = getDiagnosticUVW(host, axis);
    const diagnosticUVWToWorld = (sampleUVW: TslNode) => sampleUVW.sub(0.5)
      .mul(host.uVolumeWorldSize).add(host.uVolumeCenter);
    const diagnosticWorldToUVW = (sampleWorld: TslNode) => sampleWorld.sub(host.uVolumeCenter)
      .div(host.uVolumeWorldSize).add(0.5);
    const mapDiagnosticCollisionUVW = (sampleUVW: TslNode) => {
      const sampleWorld = diagnosticUVWToWorld(sampleUVW);
      const referenceWorld = host.uCollisionCurrentToReference
        .mul(vec4(sampleWorld, 1)).xyz;
      return mix(
        sampleUVW,
        diagnosticWorldToUVW(referenceWorld),
        host.uCollisionMotionEnabled,
      );
    };
    const diagnosticInside = (sampleUVW: TslNode) => sampleUVW.x.greaterThanEqual(0)
      .and(sampleUVW.x.lessThanEqual(1))
      .and(sampleUVW.y.greaterThanEqual(0))
      .and(sampleUVW.y.lessThanEqual(1))
      .and(sampleUVW.z.greaterThanEqual(0))
      .and(sampleUVW.z.lessThanEqual(1));
    const sampleDiagnosticSolid = (sampleUVW: TslNode) => {
      const collisionUVW = mapDiagnosticCollisionUVW(sampleUVW);
      const safeUVW = collisionUVW.clamp(0, 1);
      const sampled = host.solidFieldNode!.sample(safeUVW).level(0);
      return select(diagnosticInside(collisionUVW), sampled, vec4(0));
    };
    const sampleDiagnosticGeometry = (sampleUVW: TslNode) => {
      const collisionUVW = mapDiagnosticCollisionUVW(sampleUVW);
      const safeUVW = collisionUVW.clamp(0, 1);
      const referenceGeometry = host.solidGeometryFieldNode!
        .sample(safeUVW).level(0);
      const referenceNormal = referenceGeometry.rgb.mul(2).sub(1);
      const currentNormalRaw = host.uCollisionReferenceToCurrent
        .mul(vec4(referenceNormal, 0)).xyz;
      const currentNormal = currentNormalRaw.div(max(currentNormalRaw.length(), 0.0001));
      const transformed = vec4(
        mix(
          referenceGeometry.rgb,
          currentNormal.mul(0.5).add(0.5),
          host.uCollisionMotionEnabled,
        ),
        referenceGeometry.a,
      );
      return select(diagnosticInside(collisionUVW), transformed, vec4(0));
    };
    const diagnosticSolid = sampleDiagnosticSolid(uvw);
    const diagnosticGeometry = sampleDiagnosticGeometry(uvw);
    const staticApertures = host.solidApertureFieldNode.sample(uvw.clamp(0, 1)).level(0);
    const dynamicApertures = vec4(
      float(1).sub(sampleDiagnosticSolid(uvw.add(vec3(0.5 / host.gridX, 0, 0))).a),
      float(1).sub(sampleDiagnosticSolid(uvw.add(vec3(0, 0.5 / host.gridY, 0))).a),
      float(1).sub(sampleDiagnosticSolid(uvw.add(vec3(0, 0, 0.5 / host.gridZ))).a),
      float(1).sub(diagnosticSolid.a),
    ).clamp(0, 1);
    const diagnosticApertures = mix(
      staticApertures,
      dynamicApertures,
      host.uCollisionMotionEnabled,
    );
    let color;

    if (view === 'fuel') {
      const fuel = host.dyeReadNode.sample(uvw).level(0).a
        .div(8).mul(host.uDiagnosticGain).clamp(0, 1);
      const wet = mix(vec3(0.03, 0.02, 0.01), vec3(0.86, 0.34, 0.05), smoothstep(0.015, 0.42, fuel));
      color = mix(wet, vec3(1, 0.84, 0.28), smoothstep(0.42, 1, fuel));
    } else if (view === 'density') {
      const density = host.dyeReadNode.sample(uvw).level(0).r;
      const intensity = float(1).sub(
        density.mul(host.uDiagnosticGain).mul(0.55).negate().exp(),
      ).clamp(0, 1);
      color = vec3(intensity);
    } else if (view === 'temperature') {
      const temperature = host.dyeReadNode.sample(uvw).level(0).g
        .div(12).mul(host.uDiagnosticGain).clamp(0, 1);
      const red = smoothstep(0.03, 0.35, temperature);
      const green = smoothstep(0.2, 0.78, temperature);
      const blue = smoothstep(0.72, 1, temperature);
      color = vec3(red, green, blue);
    } else if (view === 'flame') {
      const flame = sampleFlameTrilinear(host, host.flameA, uvw)
        .div(max(host.uFlameViewRange, 0.0001)).mul(host.uDiagnosticGain).clamp(0, 1);
      const density: TslNode = float(1).sub(host.dyeReadNode.sample(uvw).level(0).r.mul(host.uDiagnosticGain).mul(-0.55).exp()).clamp(0, 1);
      const flameColor = mix(vec3(0), vec3(1, 0.45, 0.08), flame);
      color = mix(vec3(density), flameColor, host.uFlameEnabled);
    } else if (view === 'vorticity') {
      const dx = vec3(1 / host.gridX, 0, 0), dy = vec3(0, 1 / host.gridY, 0), dz = vec3(0, 0, 1 / host.gridZ);
      const sample = (offset: TslNode): TslNode => texture3D(host.velocityA, uvw.add(offset).clamp(0, 1), 0).xyz;
      const spacing = host.uVolumeWorldSize.div(vec3(host.gridX, host.gridY, host.gridZ));
      const derivativeX = sample(dx).sub(sample(dx.negate())).div(spacing.x.mul(2));
      const derivativeY = sample(dy).sub(sample(dy.negate())).div(spacing.y.mul(2));
      const derivativeZ = sample(dz).sub(sample(dz.negate())).div(spacing.z.mul(2));
      const curl = vec3(derivativeY.z.sub(derivativeZ.y), derivativeZ.x.sub(derivativeX.z), derivativeX.y.sub(derivativeY.x));
      const intensity: TslNode = curl.length().div(max(host.uVorticityViewRange, 0.0001)).mul(host.uDiagnosticGain).clamp(0, 1);
      color = mix(vec3(0), vec3(0.12, 0.8, 1), intensity);
    } else if (view === 'age') {
      const age = host.dyeReadNode.sample(uvw).level(0).b
        .mul(host.uDiagnosticGain).mul(0.18).clamp(0, 1);
      const young = mix(vec3(0.02, 0.12, 0.28), vec3(0.1, 0.9, 1), smoothstep(0, 0.5, age));
      color = mix(young, vec3(1, 0.26, 0.04), smoothstep(0.45, 1, age));
    } else if (view === 'velocity') {
      const velocity = texture3D(host.velocityA, uvw, 0).xyz;
      const magnitude = velocity.length();
      const direction = velocity.div(max(magnitude, 0.0001)).mul(0.5).add(0.5);
      const intensity = float(1).sub(
        magnitude.mul(host.uDiagnosticGain).mul(0.18).negate().exp(),
      ).clamp(0, 1);
      color = direction.mul(intensity).add(vec3(intensity.mul(0.035)));
    } else if (view === 'pressure') {
      const pressure = texture3D(host.pressureA, uvw, 0).x;
      color = createSignedDiagnosticColor(host, 
        pressure,
        host.uDiagnosticGain.mul(6),
      );
    } else if (view === 'divergence') {
      const divergence = texture3D(host.divergence, uvw, 0).x;
      color = createSignedDiagnosticColor(host, 
        divergence,
        host.uDiagnosticGain.mul(12),
      );
    } else if (view === 'solid') {
      const solid = diagnosticSolid;
      const occupancy = solid.a;
      const boundary = solid.g;
      const interiorColor = vec3(0.88, 0.26, 0.07).mul(occupancy);
      color = mix(interiorColor, vec3(0.08, 0.85, 1), boundary.mul(0.92));
      color = color.add(vec3(0.015));
    } else if (view === 'solid-surface') {
      const solid = diagnosticSolid;
      const surface = solid.g;
      color = mix(vec3(0.01, 0.015, 0.02), vec3(0.08, 0.85, 1), surface);
      color = color.add(vec3(0.015));
    } else if (view === 'solid-interior') {
      const solid = diagnosticSolid;
      const interior = solid.r.sub(solid.g).max(0);
      color = mix(vec3(0.01, 0.015, 0.02), vec3(0.95, 0.23, 0.035), interior);
      color = color.add(vec3(0.015));
    } else if (view === 'solid-distance') {
      const solid = diagnosticSolid;
      const signedDistance = solid.b.mul(2).sub(1);
      color = createSignedDiagnosticColor(host, 
        signedDistance,
        host.uDiagnosticGain,
      );
      color = mix(color, vec3(1), solid.g.mul(0.35));
    } else if (view === 'solid-normal') {
      const geometry = diagnosticGeometry;
      const normal = geometry.rgb.mul(2).sub(1);
      color = normal.mul(0.5).add(0.5).mul(geometry.a);
      color = color.add(vec3(0.015));
    } else if (view === 'solid-aperture') {
      const apertures = diagnosticApertures;
      color = apertures.rgb.mul(host.uDiagnosticGain).clamp(0, 1);
      color = mix(color, vec3(apertures.a), 0.12);
      color = color.add(vec3(0.015));
    } else if (view === 'solid-volume') {
      const fluid = diagnosticApertures.a
        .mul(host.uDiagnosticGain).clamp(0, 1);
      const solid = float(1).sub(fluid);
      color = mix(
        vec3(0.95, 0.18, 0.035),
        vec3(0.035, 0.55, 1),
        fluid as TslNode,
      );
      color = color.mul(max(fluid, solid).mul(0.72).add(0.28));
      color = color.add(vec3(0.015));
    } else {
      const curl = texture3D(host.curlNoise, uvw, 0).xyz;
      const magnitude = curl.length();
      const direction = curl.div(max(magnitude, 0.0001)).mul(0.5).add(0.5);
      const intensity = float(1).sub(
        magnitude.mul(host.uDiagnosticGain).mul(0.08).negate().exp(),
      ).clamp(0, 1);
      color = direction.mul(intensity);
    }

    if (showGrid) {
      const gridX = fract(screenUV.x.mul(16));
      const gridY = fract(screenUV.y.mul(16));
      const distanceX = min(gridX, float(1).sub(gridX));
      const distanceY = min(gridY, float(1).sub(gridY));
      const line = float(1).sub(
        smoothstep(0, 0.045, min(distanceX, distanceY)),
      ).mul(0.16);
      color = mix(color, vec3(1), line);
    }

    return vec4(color.clamp(0, 1), 1);
  
}

function rebuildPostProcessing(host: VolumeRenderHost, force = false): void {
    const controls = host.controlsSnapshot;
    const bloomActive = controls.bloom && controls.bloomStrength > 0.02;
    const reducedMotion = prefersReducedMotion();
    const temporalActive = Boolean(controls.temporalDenoise) && !reducedMotion;
    host.uTemporalJitter.value = temporalActive ? 1 : 0;
    if (force) host.temporalPass?.resetHistory();
    const sharpenActive = Boolean(controls.sharpen)
      && (controls.sharpenAmount ?? 0) > 0.02;
    const denoiseMode = controls.denoiseMode === 'gaussian' ? 'gaussian' : 'bilateral';
    const compositeMode = controls.compositeMode === 'transmittance' ? 'transmittance' : 'legacy';
    refreshFlameOpticalState(host);
    const detailActive = sanitizeFlameDetail(controls.flameDetail) > 0 && !reducedMotion;
    if (host.volumeMaterial && host.volumeMaterial.flameDetailActive !== detailActive) {
      host.volumeMaterial.flameDetailActive = detailActive;
      host.volumeMaterial.needsUpdate = true;
      // Fidelity's separate cast-shadow graph consumes the same density sample.
      const shadow = host.volumeShadowMesh?.material;
      for (const material of (Array.isArray(shadow) ? shadow : shadow ? [shadow] : [])) {
        material.needsUpdate = true;
      }
    }
    const colourActive = controls.emissionGamma > 1 || controls.flameBlueStrength > 0 || controls.sootStrength > 0;
    if (host.volumeMaterial && host.volumeMaterial.flameColorActive !== colourActive) {
      host.volumeMaterial.flameColorActive = colourActive;
      host.volumeMaterial.needsUpdate = true;
    }
    const postKey = [
      compositeMode,
      controls.toneMapper === 'agx' ? 'agx' : 'aces',
      colourActive ? 1 : 0,
      detailActive ? 1 : 0,
      host.flameDebugView ?? controls.debugView,
      controls.sliceAxis,
      controls.diagnosticGrid ? 1 : 0,
      controls.denoise ? 1 : 0,
      denoiseMode,
      Math.round(THREE.MathUtils.clamp(controls.denoiseStrength ?? 0, 0, 1) * 100),
      temporalActive ? 1 : 0,
      controls.isolateVolumeBackground === true ? 1 : 0,
      sharpenActive ? 1 : 0,
      Math.round(THREE.MathUtils.clamp(controls.sharpenAmount ?? 0, 0, 1) * 100),
      bloomActive ? 1 : 0,
    ].join('|');
    if (!force && postKey === host.lastPostState) return;
    host.lastPostState = postKey;

    // Sync the volume material with the composite mode. Switching rebuilds the
    // shader (needsUpdate): the fork gates alpha export + depth termination at
    // build time so 'legacy' stays byte-identical to the upstream graph.
    if (host.volumeMaterial && host.volumeMaterial.flameCompositeMode !== compositeMode) {
      const transmittance = compositeMode === 'transmittance';
      host.volumeMaterial.flameCompositeMode = compositeMode;
      host.volumeMaterial.depthNode = transmittance && host.scenePass
        ? host.scenePass.getTextureNode('depth')
        : null;
      if (transmittance) {
        // Source-only blend: the raymarch output is pre-integrated radiance
        // (already transmittance-weighted). NormalBlending would multiply it
        // by alpha a second time; Additive would multiply RGB by src alpha
        // (non-premultiplied factors) and drop the alpha we just exported.
        // Only the volume mesh writes colour on this cleared RT.
        host.volumeMaterial.blending = THREE.CustomBlending;
        host.volumeMaterial.blendEquation = THREE.AddEquation;
        host.volumeMaterial.blendSrc = THREE.OneFactor;
        host.volumeMaterial.blendDst = THREE.ZeroFactor;
        host.volumeMaterial.blendEquationAlpha = THREE.AddEquation;
        host.volumeMaterial.blendSrcAlpha = THREE.OneFactor;
        host.volumeMaterial.blendDstAlpha = THREE.ZeroFactor;
      } else {
        host.volumeMaterial.blending = THREE.AdditiveBlending;
      }
      host.volumeMaterial.needsUpdate = true;
    }

    safeDispose(host.bloomPass);
    safeDispose(host.temporalPass);
    safeDispose(host.sharpenPass);
    host.bloomPass = undefined;
    host.temporalPass = undefined;
    host.sharpenPass = undefined;

    // Only known diagnostic views take the slice path. Undefined/unknown
    // during remount must not call createDiagnosticOutputNode (TSL stack).
    const debugView = host.flameDebugView ?? controls.debugView ?? 'beauty';
    if (debugView !== 'beauty') {
      if (!host.solidFieldNode || !host.solidGeometryFieldNode || !host.renderPipeline) {
        return;
      }
      host.renderPipeline.outputColorTransform = true;
      host.renderPipeline.outputNode = createDiagnosticOutputNode(host, 
        debugView,
        controls.sliceAxis ?? 'xz',
        Boolean(controls.diagnosticGrid),
      );
      host.renderPipeline.needsUpdate = true;
      return;
    }

    if (!host.scenePass || !host.renderPipeline) return;
    const denoiseNode = rebuildSpatialDenoisePass(host, controls);
    let volume = denoiseNode || host.volumePass;
    // Average pre-integrated volume RGBA before it attenuates the opaque plate.
    // The scene itself never enters a temporal render target.
    if (temporalActive) {
      host.temporalPass = new VolumeTemporalMeanNode(volume,
        THREE.MathUtils.clamp(controls.temporalDenoiseDamp ?? 0.84, 0.5, 0.95));
      volume = host.temporalPass;
    }
    let sceneWithVolume: TslNode;
    if (compositeMode === 'transmittance') {
      // Physically-based composite: the volume pass alpha carries the mean
      // opacity (1 - Beer-Lambert transmittance) exported by the forked
      // lighting model. The opaque scene is attenuated by the smoke's
      // transmittance, then the pre-integrated volume radiance is added —
      // no ad-hoc max/boost constants.
      const volumeColor = vec4(saturation(volume.rgb, host.uSaturation), volume.a);
      const sceneTransmittance = float(1).sub(volumeColor.a).clamp(0, 1);
      sceneWithVolume = vec4(
        host.scenePass.rgb.mul(sceneTransmittance).add(volumeColor.rgb),
        1,
      );
    } else {
      // Legacy composite: keep emitter meshes readable under the plume.
      // A pure max(scene, volume)+volume erases dark solids; lift the scene
      // plate and soften the volume max so teapots / primitives stay visible
      // when burning.
      const adjusted = vec4(saturation(volume.rgb, host.uSaturation), volume.a).mul(0.36);
      sceneWithVolume = host.scenePass
        .mul(1.18)
        .max(adjusted.mul(0.5))
        .add(adjusted);
    }
    const beauty = sceneWithVolume;

    let output = beauty;
    if (bloomActive) {
      // New AgX looks bloom the volume, so a bright wall or neutral plate
      // cannot veil the whole scene. ACES keeps the historical input intact.
      host.bloomPass = bloom(controls.toneMapper === 'agx' ? volume : beauty);
      host.bloomPass.setResolutionScale(0.25);
      host.bloomPass.threshold.value = controls.bloomThreshold;
      host.bloomPass.strength.value = controls.bloomStrength;
      host.bloomPass.radius.value = controls.bloomRadius;
      output = beauty.add(host.bloomPass);
    }

    // RCAS last: restore micro-contrast after optional soft passes.
    // Three.js sharpness: 0 = max sharpening, 2 = none.
    if (sharpenActive) {
      const amount = THREE.MathUtils.clamp(controls.sharpenAmount ?? 0.45, 0, 1);
      const rcasSharpness = 1.9 - amount * 1.5;
      host.sharpenPass = sharpen(output, float(rcasSharpness), false);
      output = host.sharpenPass;
    }

    if (controls.toneMapper === 'agx') {
      // Display-referred contrast avoids clipping a dark linear-light floor
      // before AgX. RenderOutput performs the public tone/colour conversion
      // exactly once; the pipeline must then disable its automatic transform.
      const display = renderOutput(output, THREE.AgXToneMapping);
      output = vec4(display.rgb.sub(0.5).mul(host.uToneContrast).add(0.5).add(host.uToneLift).clamp(0, 1), display.a);
      host.renderPipeline.outputColorTransform = false;
    } else {
      // Historical ACES graph, including its HDR contrast order and rounding.
      // max(0) only: clamping to 1 here would clip before tone mapping.
      output = vec4(
        output.rgb.sub(0.5).mul(host.uToneContrast).add(0.5).add(host.uToneLift).max(0),
        output.a,
      );
      host.renderPipeline.outputColorTransform = true;
    }

    host.renderPipeline.outputNode = output;
    host.renderPipeline.needsUpdate = true;
  
}

export const volumeRenderOps = {
  createVolumeMaterial(this: VolumeRenderHost) { createVolumeMaterial(this); },
  createRenderPipeline(this: VolumeRenderHost) { createRenderPipeline(this); },
  rebuildSpatialDenoisePass(this: VolumeRenderHost, controls: VolumeControls) {
    return rebuildSpatialDenoisePass(this, controls);
  },
  getDiagnosticUVW(this: VolumeRenderHost, axis: VolumeSliceAxis) {
    return getDiagnosticUVW(this, axis);
  },
  createSignedDiagnosticColor(this: VolumeRenderHost, value: TslNode, scale: TslNode) {
    return createSignedDiagnosticColor(this, value, scale);
  },
  createDiagnosticOutputNode(
    this: VolumeRenderHost,
    view: VolumeDebugView,
    axis: VolumeSliceAxis,
    showGrid: boolean,
  ) {
    return createDiagnosticOutputNode(this, view, axis, showGrid);
  },
  rebuildPostProcessing(this: VolumeRenderHost, force = false) {
    rebuildPostProcessing(this, force);
  },
};

export function attachVolumeRenderOps(ctor: VolumeRenderOpsCtor): void {
  Object.assign(ctor.prototype, volumeRenderOps);
}
