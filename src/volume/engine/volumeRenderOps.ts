// @ts-nocheck
/**
 * Volume material, post-process and diagnostic slice rendering.
 * Attached to VolumeFireEngine prototype (`this` = engine).
 */
import * as THREE from 'three/webgpu';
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
import { afterImage } from 'three/addons/tsl/display/AfterimageNode.js';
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
  BLACKBODY_LUT_SIZE,
  BLACKBODY_TEMPERATURE_MAX_K,
  BLACKBODY_TEMPERATURE_MIN_K,
  generateBlackbodyLut,
} from '../blackbody';
import { safeDispose } from '../volumeEngineHelpers';
import { VOLUMETRIC_LAYER } from '../volumeEngineConstants';
import { FlameVolumeMaterial } from '../render/FlameVolumetricLightingModel';

export const volumeRenderOps = {
  createVolumeMaterial() {
    // TSL requires setLayout when an inline Fn returns a value (Three r185+).
    // Named functions must receive uniforms as explicit inputs: capturing the
    // color uniforms lets r185 reuse WGSL with bindings from another material.
    const fireRamp = Fn(([temperature, endColor, midColor, startColor]) => {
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

    const phaseFunction = Fn(([cosTheta, anisotropy]) => {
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

    // Interactive Safe skips per-step snoise + velocity warp (two heavy ops
    // × ray steps × scattering+emissive). Validation/fidelity keep the full
    // look. Built once at material creation from the active quality profile.
    const cheapVolumeSampling = this.profile.cheapVolumeSampling;
    const getVolumeSample = ({ positionRay }) => {
      // Coarse max-density occupancy (exact emptiness for the block) then fine
      // sample. Empty coarse cells skip fine dye samples + detail noise.
      const uvw = positionRay.sub(this.uVolumeCenter)
        .div(this.uVolumeWorldSize).add(0.5).toVar();
      const baseUVW = uvw.clamp(0, 1).toVar();
      const density = float(0).toVar();
      const temperature = float(0).toVar();
      const age = float(0).toVar();
      const sampleUVW = baseUVW.toVar();
      const coarseMajorant = this.coarseDensityNode
        ? this.coarseDensityNode.sample(baseUVW).level(0)
        : vec4(1, 1, 0, 1);
      // temperature in .g so pure-hot cells still refine (fire core).
      If(
        coarseMajorant.r.add(coarseMajorant.g).greaterThan(this.uCoarseEmptyThreshold),
        () => {
          const baseSample = this.dyeReadNode.sample(baseUVW).level(0);
          density.assign(baseSample.r);
          temperature.assign(baseSample.g);
          age.assign(baseSample.b);
          If(density.greaterThan(this.uEmptySpaceDensityDetail), () => {
            if (!cheapVolumeSampling) {
              const distortion = texture3D(this.velocityA, uvw, 0).xyz
                .div(this.uVolumeWorldSize).mul(0.15);
              const warped = uvw.add(distortion).clamp(0, 1);
              const warpedSample = this.dyeReadNode.sample(warped).level(0);
              density.assign(warpedSample.r);
              temperature.assign(warpedSample.g);
              age.assign(warpedSample.b);
              sampleUVW.assign(warped);
            }
            // High-frequency density modulation (pro pyro: shading detail > voxels).
            const detail = snoise(
              positionRay.mul(cheapVolumeSampling ? 3.4 : 4.2)
                .add(vec3(0, age.mul(0.55).negate(), 0)),
            );
            density.mulAssign(
              detail.mul(cheapVolumeSampling ? 0.08 : 0.14)
                .add(cheapVolumeSampling ? 0.96 : 0.93),
            );
          });
          const edge = min(sampleUVW, vec3(1).sub(sampleUVW));
          density.mulAssign(smoothstep(
            0,
            this.uVolumeEdgeSoftness,
            min(edge.x, min(edge.y, edge.z)),
          ));
        },
      );
      return { density, temperature, age, distortedUVW: sampleUVW };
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
    this.blackbodyLutTexture = blackbodyLutTexture;
    this.textures.push(blackbodyLutTexture);

    // Forked VolumeNodeMaterial: 'legacy' compiles the upstream shader graph;
    // 'transmittance' exports 1-T in alpha and terminates rays at scene depth.
    // Mode + blending + depthNode are kept in sync by rebuildPostProcessing.
    const material = new FlameVolumeMaterial();
    material.steps = this.controlsSnapshot.raySteps;
    material.transparent = true;
    material.blending = THREE.AdditiveBlending;
    material.depthWrite = false;
    // Spatio-temporal ray start dither: tiled blue-noise (primary) + light IGN
    // temporal scroll. Blue-noise hides banding better than white/IGN alone at
    // low–mid step counts (STBN / Heitz; Houdini/Unity practice: jitter then denoise).
    this.blueNoiseTexture = createBlueNoiseTexture(BLUE_NOISE_TILE_SIZE);
    this.textures.push(this.blueNoiseTexture);
    const tile = float(BLUE_NOISE_TILE_SIZE);
    // Cranley-Patterson-style scroll (irrational 2D sequence) for temporal reuse.
    const scroll = vec2(
      this.uRenderFrameIndex.mul(0.7548776662466927),
      this.uRenderFrameIndex.mul(0.5698402909980532),
    );
    const bnUV = fract(screenCoordinate.xy.div(tile).add(scroll));
    const blueNoise = texture(this.blueNoiseTexture, bnUV).r;
    const ign = interleavedGradientNoise(screenCoordinate);
    material.offsetNode = fract(blueNoise.mul(0.9).add(ign.mul(0.1)));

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
    material.scatteringNode = Fn(({ positionRay }) => {
      const { density } = getVolumeSample({ positionRay });
      // Empty-space soft skip: most ray steps sample air. Avoid in-scatter
      // taps + phase when density is negligible (SOTA raymarch practice).
      // Threshold rises under hybrid gpu-render / overload pressure.
      const scatterColor = vec3(0).toVar();
      If(density.greaterThan(this.uEmptySpaceDensityScatter), () => {
        const lightDirection = this.uKeyLightPosition.sub(positionRay).normalize();
        const weightedShadowDensity = float(0).toVar();
        for (const tap of shadowTaps) {
          const shadowPosition = positionRay.add(lightDirection.mul(tap.distance));
          const shadowUVW = shadowPosition.sub(this.uVolumeCenter)
            .div(this.uVolumeWorldSize).add(0.5);
          const shadowEdge = min(shadowUVW, vec3(1).sub(shadowUVW));
          const shadowFade = smoothstep(
            0,
            0.06,
            min(shadowEdge.x, min(shadowEdge.y, shadowEdge.z)),
          );
          weightedShadowDensity.addAssign(
            this.dyeReadNode.sample(shadowUVW).level(0).r.mul(shadowFade).mul(tap.weight),
          );
        }
        const opticalThickness = weightedShadowDensity.mul(this.uShadowAbsorption);
        const beer = opticalThickness.negate().exp();
        let transmission;
        if (cheapVolumeSampling) {
          // Skip powder / multi-scatter mix on interactive — fewer exp()s per step.
          transmission = beer.add(this.uShadowAmbient).clamp(0, 1);
        } else {
          const multiple = opticalThickness.mul(0.25).negate().exp().mul(0.5);
          const baseTransmission = mix(beer, beer.add(multiple), this.uMultiScattering);
          const powder = float(1).sub(opticalThickness.mul(2).negate().exp());
          transmission = mix(
            baseTransmission,
            baseTransmission.mul(powder),
            this.uPowderStrength,
          ).add(this.uShadowAmbient).clamp(0, 1);
        }
        const viewDirection = cameraPosition.sub(positionRay).normalize();
        const phase = phaseFunction(
          viewDirection.dot(lightDirection).clamp(-1, 1),
          this.uAsymmetry,
        );
        scatterColor.assign(vec3(density).mul(transmission).mul(phase.mul(12.56637)));
      });
      return scatterColor;
    });

    material.scatteringEmissiveNode = Fn(({ positionRay }) => {
      const { density, temperature } = getVolumeSample({ positionRay });
      const emissiveColor = vec3(0).toVar();
      // Skip fire ramp / hue work in empty air (majority of ray steps).
      If(density.add(temperature).greaterThan(this.uEmptySpaceDensityEmissive), () => {
        const power = float(6).sub(this.uFireGlowSpread);
        const temperature01 = temperature.clamp(0, 1);
        const rampColor = fireRamp(
          temperature01,
          this.uFireEndColor,
          this.uFireMidColor,
          this.uFireStartColor,
        );
        // Physical temperature = t01 × peak kelvin, remapped onto the LUT span.
        const lutU = temperature01.mul(this.uFireBlackbodyTemperature)
          .sub(BLACKBODY_TEMPERATURE_MIN_K)
          .div(BLACKBODY_TEMPERATURE_MAX_K - BLACKBODY_TEMPERATURE_MIN_K)
          .clamp(0, 1);
        const blackbodyColor = texture(blackbodyLutTexture, vec2(lutU, 0.5)).rgb;
        // Uniform-driven blend (0 = ramp, 1 = blackbody): switching the fire
        // colour mode never triggers a TSL rebuild.
        const fire = mix(rampColor, blackbodyColor, this.uFireBlackbodyMix)
          .mul(temperature.pow(power)).mul(this.uFireIntensity);
        const color = hue(saturation(fire, this.uSaturation), this.uFireHue);
        const distance = positionRay.sub(this.uKeyLightPosition).length();
        const attenuation = float(400).div(distance.pow(2));
        // Mild sheet boost — keep core readable without blowing the whole plate.
        const sheetBoost = density.mul(2.2).add(temperature.mul(0.22)).add(0.008);
        emissiveColor.assign(color.mul(sheetBoost).mul(attenuation));
      });
      return emissiveColor;
    });

    this.volumeMaterial = material;
    this.materials.push(material);
    const volumeGeometry = new THREE.BoxGeometry(1, 1, 1);
    this.geometries.push(volumeGeometry);
    this.volumeMesh = new THREE.Mesh(volumeGeometry, material);
    this.volumeMesh.position.copy(this.volumeCenter);
    this.volumeMesh.scale.copy(this.volumeWorldSize);
    this.volumeMesh.receiveShadow = this.profile.shadowsEnabled;
    this.volumeMesh.layers.disableAll();
    this.volumeMesh.layers.enable(VOLUMETRIC_LAYER);
    this.scene.add(this.volumeMesh);

    // Volumetric cast-shadow mesh raymarches into the shadow map (second
    // full volume pass). Keep the node for validation/fidelity; disable
    // cast/visibility on interactive Safe where GPU render was dominated.
    // Do not attach setLayout here: this Fn closes over TSL built-ins
    // (positionWorld, cameraPosition). An empty layout made r185 emit a
    // ShadowMaterial fragment that referenced unresolved v_positionWorld and
    // put the runtime into a permanent WebGPU error state on Metal/Chrome.
    const castShadowNode = Fn(() => {
      const rayStart = positionWorld;
      const rayDirection = positionWorld.sub(cameraPosition).normalize().toVar();
      const steps = uniform('int').onRenderUpdate(({ material: currentMaterial, object }) => (
        currentMaterial.steps || object?.material?.steps || material.steps
      ));
      const stepSize = this.uVolumeDiagonal.div(steps).toVar();
      const travelled = float(0).toVar();
      const transmittance = float(1).toVar();
      Loop(steps, () => {
        const positionRay = rayStart.add(rayDirection.mul(travelled));
        const { density } = getVolumeSample({ positionRay });
        const absorption = density.mul(this.uShadowAbsorption).mul(0.01);
        transmittance.mulAssign(absorption.negate().mul(stepSize).exp());
        travelled.addAssign(stepSize);
      });
      transmittance.greaterThanEqual(0.99).discard();
      return vec4(vec3(0), transmittance.oneMinus().mul(5));
    });

    const shadowMaterial = new THREE.VolumeNodeMaterial();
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
    this.materials.push(shadowMaterial);

    const shadowGeometry = new THREE.BoxGeometry(1, 1, 1);
    this.geometries.push(shadowGeometry);
    this.volumeShadowMesh = new THREE.Mesh(shadowGeometry, shadowMaterial);
    this.volumeShadowMesh.position.copy(this.volumeCenter);
    this.volumeShadowMesh.scale.copy(this.volumeWorldSize);
    this.volumeShadowMesh.castShadow = this.profile.shadowsEnabled;
    this.volumeShadowMesh.visible = this.profile.shadowsEnabled;
    this.scene.add(this.volumeShadowMesh);

    this.keyLight.layers.enable(VOLUMETRIC_LAYER);
    for (const record of this.emitters.values()) {
      record.pointLight.layers.enable(VOLUMETRIC_LAYER);
    }
  },

  createRenderPipeline() {
    this.renderPipeline = new THREE.RenderPipeline(this.renderer);
    const volumeLayer = new THREE.Layers();
    volumeLayer.disableAll();
    volumeLayer.enable(VOLUMETRIC_LAYER);

    this.scenePass = pass(this.scene, this.camera);
    this.volumePass = pass(this.scene, this.camera);
    this.volumePass.setLayers(volumeLayer);
    this.volumePass.setResolutionScale(this.controlsSnapshot.renderScale);
    // Spatial denoise kernels are (re)built in rebuildPostProcessing so the
    // user can switch Gaussian ↔ bilateral without remounting the pipeline.
    this.blurredVolumePass = null;
    this.rebuildPostProcessing(true);
  },

  /**
   * Build or rebuild the optional spatial denoise node for the volume pass.
   * Bilateral preserves fire silhouettes better than Gaussian; Gaussian is
   * softer and cheaper to reason about.
   */
  rebuildSpatialDenoisePass(controls) {
    safeDispose(this.blurredVolumePass);
    this.blurredVolumePass = null;
    if (!controls?.denoise || !this.volumePass) return null;

    const strength = THREE.MathUtils.clamp(controls.denoiseStrength ?? 0.28, 0, 1);
    const mode = controls.denoiseMode === 'gaussian' ? 'gaussian' : 'bilateral';

    if (mode === 'bilateral') {
      // sigma spatial ~1.5–6, sigmaColor ~0.05–0.16 (lower = stricter edges).
      const sigma = 1.5 + strength * 4.5;
      const sigmaColor = 0.05 + strength * 0.11;
      const node = bilateralBlur(this.volumePass, float(sigma), sigma, sigmaColor);
      if (node && typeof node === 'object') {
        node.resolutionScale = 0.9;
      }
      this.blurredVolumePass = node;
      return node;
    }

    this.uDenoiseStrength.value = strength;
    this.blurredVolumePass = gaussianBlur(
      this.volumePass,
      this.uDenoiseStrength,
      1,
      { resolutionScale: 0.85 },
    );
    return this.blurredVolumePass;
  },

  getDiagnosticUVW(axis) {
    const slice = this.uSlicePosition.clamp(0.001, 0.999);
    if (axis === 'xy') {
      return vec3(screenUV.x, float(1).sub(screenUV.y), slice);
    }
    if (axis === 'xz') {
      return vec3(screenUV.x, slice, float(1).sub(screenUV.y));
    }
    return vec3(slice, float(1).sub(screenUV.y), screenUV.x);
  },

  createSignedDiagnosticColor(value, scale) {
    const signed = value.mul(scale).clamp(-1, 1);
    const positive = signed.max(0);
    const negative = signed.negate().max(0);
    const neutral = float(1).sub(signed.abs()).mul(0.06);
    return vec3(positive.add(neutral), neutral, negative.add(neutral));
  },

  createDiagnosticOutputNode(view, axis, showGrid) {
    // Diagnostic nodes are built as a pure TSL expression graph (no Fn stack).
    // Never use If()/toVar() here: outside Fn(), currentStack is null →
    // "Cannot read properties of null (reading 'If')" on quality remount.
    const uvw = this.getDiagnosticUVW(axis);
    const diagnosticUVWToWorld = (sampleUVW) => sampleUVW.sub(0.5)
      .mul(this.uVolumeWorldSize).add(this.uVolumeCenter);
    const diagnosticWorldToUVW = (sampleWorld) => sampleWorld.sub(this.uVolumeCenter)
      .div(this.uVolumeWorldSize).add(0.5);
    const mapDiagnosticCollisionUVW = (sampleUVW) => {
      const sampleWorld = diagnosticUVWToWorld(sampleUVW);
      const referenceWorld = this.uCollisionCurrentToReference
        .mul(vec4(sampleWorld, 1)).xyz;
      return mix(
        sampleUVW,
        diagnosticWorldToUVW(referenceWorld),
        this.uCollisionMotionEnabled,
      );
    };
    const diagnosticInside = (sampleUVW) => sampleUVW.x.greaterThanEqual(0)
      .and(sampleUVW.x.lessThanEqual(1))
      .and(sampleUVW.y.greaterThanEqual(0))
      .and(sampleUVW.y.lessThanEqual(1))
      .and(sampleUVW.z.greaterThanEqual(0))
      .and(sampleUVW.z.lessThanEqual(1));
    const sampleDiagnosticSolid = (sampleUVW) => {
      const collisionUVW = mapDiagnosticCollisionUVW(sampleUVW);
      const safeUVW = collisionUVW.clamp(0, 1);
      const sampled = this.solidFieldNode.sample(safeUVW).level(0);
      return select(diagnosticInside(collisionUVW), sampled, vec4(0));
    };
    const sampleDiagnosticGeometry = (sampleUVW) => {
      const collisionUVW = mapDiagnosticCollisionUVW(sampleUVW);
      const safeUVW = collisionUVW.clamp(0, 1);
      const referenceGeometry = this.solidGeometryFieldNode
        .sample(safeUVW).level(0);
      const referenceNormal = referenceGeometry.rgb.mul(2).sub(1);
      const currentNormalRaw = this.uCollisionReferenceToCurrent
        .mul(vec4(referenceNormal, 0)).xyz;
      const currentNormal = currentNormalRaw.div(max(currentNormalRaw.length(), 0.0001));
      const transformed = vec4(
        mix(
          referenceGeometry.rgb,
          currentNormal.mul(0.5).add(0.5),
          this.uCollisionMotionEnabled,
        ),
        referenceGeometry.a,
      );
      return select(diagnosticInside(collisionUVW), transformed, vec4(0));
    };
    const diagnosticSolid = sampleDiagnosticSolid(uvw);
    const diagnosticGeometry = sampleDiagnosticGeometry(uvw);
    const staticApertures = this.solidApertureFieldNode.sample(uvw.clamp(0, 1)).level(0);
    const dynamicApertures = vec4(
      float(1).sub(sampleDiagnosticSolid(uvw.add(vec3(0.5 / this.gridX, 0, 0))).a),
      float(1).sub(sampleDiagnosticSolid(uvw.add(vec3(0, 0.5 / this.gridY, 0))).a),
      float(1).sub(sampleDiagnosticSolid(uvw.add(vec3(0, 0, 0.5 / this.gridZ))).a),
      float(1).sub(diagnosticSolid.a),
    ).clamp(0, 1);
    const diagnosticApertures = mix(
      staticApertures,
      dynamicApertures,
      this.uCollisionMotionEnabled,
    );
    let color;

    if (view === 'density') {
      const density = this.dyeReadNode.sample(uvw).level(0).r;
      const intensity = float(1).sub(
        density.mul(this.uDiagnosticGain).mul(0.55).negate().exp(),
      ).clamp(0, 1);
      color = vec3(intensity);
    } else if (view === 'temperature') {
      const temperature = this.dyeReadNode.sample(uvw).level(0).g
        .div(12).mul(this.uDiagnosticGain).clamp(0, 1);
      const red = smoothstep(0.03, 0.35, temperature);
      const green = smoothstep(0.2, 0.78, temperature);
      const blue = smoothstep(0.72, 1, temperature);
      color = vec3(red, green, blue);
    } else if (view === 'age') {
      const age = this.dyeReadNode.sample(uvw).level(0).b
        .mul(this.uDiagnosticGain).mul(0.18).clamp(0, 1);
      const young = mix(vec3(0.02, 0.12, 0.28), vec3(0.1, 0.9, 1), smoothstep(0, 0.5, age));
      color = mix(young, vec3(1, 0.26, 0.04), smoothstep(0.45, 1, age));
    } else if (view === 'velocity') {
      const velocity = texture3D(this.velocityA, uvw, 0).xyz;
      const magnitude = velocity.length();
      const direction = velocity.div(max(magnitude, 0.0001)).mul(0.5).add(0.5);
      const intensity = float(1).sub(
        magnitude.mul(this.uDiagnosticGain).mul(0.18).negate().exp(),
      ).clamp(0, 1);
      color = direction.mul(intensity).add(vec3(intensity.mul(0.035)));
    } else if (view === 'pressure') {
      const pressure = texture3D(this.pressureA, uvw, 0).x;
      color = this.createSignedDiagnosticColor(
        pressure,
        this.uDiagnosticGain.mul(6),
      );
    } else if (view === 'divergence') {
      const divergence = texture3D(this.divergence, uvw, 0).x;
      color = this.createSignedDiagnosticColor(
        divergence,
        this.uDiagnosticGain.mul(12),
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
      color = this.createSignedDiagnosticColor(
        signedDistance,
        this.uDiagnosticGain,
      );
      color = mix(color, vec3(1), solid.g.mul(0.35));
    } else if (view === 'solid-normal') {
      const geometry = diagnosticGeometry;
      const normal = geometry.rgb.mul(2).sub(1);
      color = normal.mul(0.5).add(0.5).mul(geometry.a);
      color = color.add(vec3(0.015));
    } else if (view === 'solid-aperture') {
      const apertures = diagnosticApertures;
      color = apertures.rgb.mul(this.uDiagnosticGain).clamp(0, 1);
      color = mix(color, vec3(apertures.a), 0.12);
      color = color.add(vec3(0.015));
    } else if (view === 'solid-volume') {
      const fluid = diagnosticApertures.a
        .mul(this.uDiagnosticGain).clamp(0, 1);
      const solid = float(1).sub(fluid);
      color = mix(
        vec3(0.95, 0.18, 0.035),
        vec3(0.035, 0.55, 1),
        fluid,
      );
      color = color.mul(max(fluid, solid).mul(0.72).add(0.28));
      color = color.add(vec3(0.015));
    } else {
      const curl = texture3D(this.curlNoise, uvw, 0).xyz;
      const magnitude = curl.length();
      const direction = curl.div(max(magnitude, 0.0001)).mul(0.5).add(0.5);
      const intensity = float(1).sub(
        magnitude.mul(this.uDiagnosticGain).mul(0.08).negate().exp(),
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
  },

  rebuildPostProcessing(force = false) {
    const controls = this.controlsSnapshot;
    const bloomActive = controls.bloom && controls.bloomStrength > 0.02;
    const temporalActive = Boolean(controls.temporalDenoise);
    const sharpenActive = Boolean(controls.sharpen)
      && (controls.sharpenAmount ?? 0) > 0.02;
    const denoiseMode = controls.denoiseMode === 'gaussian' ? 'gaussian' : 'bilateral';
    const compositeMode = controls.compositeMode === 'transmittance' ? 'transmittance' : 'legacy';
    const postKey = [
      compositeMode,
      controls.debugView,
      controls.sliceAxis,
      controls.diagnosticGrid ? 1 : 0,
      controls.denoise ? 1 : 0,
      denoiseMode,
      Math.round(THREE.MathUtils.clamp(controls.denoiseStrength ?? 0, 0, 1) * 100),
      temporalActive ? 1 : 0,
      Math.round(THREE.MathUtils.clamp(controls.temporalDenoiseDamp ?? 0.84, 0.5, 0.95) * 100),
      sharpenActive ? 1 : 0,
      Math.round(THREE.MathUtils.clamp(controls.sharpenAmount ?? 0, 0, 1) * 100),
      bloomActive ? 1 : 0,
    ].join('|');
    if (!force && postKey === this.lastPostState) return;
    this.lastPostState = postKey;

    // Sync the volume material with the composite mode. Switching rebuilds the
    // shader (needsUpdate): the fork gates alpha export + depth termination at
    // build time so 'legacy' stays byte-identical to the upstream graph.
    if (this.volumeMaterial && this.volumeMaterial.flameCompositeMode !== compositeMode) {
      const transmittance = compositeMode === 'transmittance';
      this.volumeMaterial.flameCompositeMode = compositeMode;
      this.volumeMaterial.depthNode = transmittance && this.scenePass
        ? this.scenePass.getTextureNode('depth')
        : null;
      if (transmittance) {
        // Source-only blend: the raymarch output is pre-integrated radiance
        // (already transmittance-weighted). NormalBlending would multiply it
        // by alpha a second time; Additive would multiply RGB by src alpha
        // (non-premultiplied factors) and drop the alpha we just exported.
        // Only the volume mesh writes colour on this cleared RT.
        this.volumeMaterial.blending = THREE.CustomBlending;
        this.volumeMaterial.blendEquation = THREE.AddEquation;
        this.volumeMaterial.blendSrc = THREE.OneFactor;
        this.volumeMaterial.blendDst = THREE.ZeroFactor;
        this.volumeMaterial.blendEquationAlpha = THREE.AddEquation;
        this.volumeMaterial.blendSrcAlpha = THREE.OneFactor;
        this.volumeMaterial.blendDstAlpha = THREE.ZeroFactor;
      } else {
        this.volumeMaterial.blending = THREE.AdditiveBlending;
      }
      this.volumeMaterial.needsUpdate = true;
    }

    safeDispose(this.bloomPass);
    safeDispose(this.temporalPass);
    safeDispose(this.sharpenPass);
    this.bloomPass = undefined;
    this.temporalPass = undefined;
    this.sharpenPass = undefined;

    // Only known diagnostic views take the slice path. Undefined/unknown
    // during remount must not call createDiagnosticOutputNode (TSL stack).
    const debugView = controls.debugView ?? 'beauty';
    if (debugView !== 'beauty') {
      if (!this.solidFieldNode || !this.solidGeometryFieldNode || !this.renderPipeline) {
        return;
      }
      this.renderPipeline.outputNode = this.createDiagnosticOutputNode(
        debugView,
        controls.sliceAxis ?? 'xz',
        Boolean(controls.diagnosticGrid),
      );
      this.renderPipeline.needsUpdate = true;
      return;
    }

    const denoiseNode = this.rebuildSpatialDenoisePass(controls);
    const volume = denoiseNode || this.volumePass;
    let sceneWithVolume;
    if (compositeMode === 'transmittance') {
      // Physically-based composite: the volume pass alpha carries the mean
      // opacity (1 - Beer-Lambert transmittance) exported by the forked
      // lighting model. The opaque scene is attenuated by the smoke's
      // transmittance, then the pre-integrated volume radiance is added —
      // no ad-hoc max/boost constants.
      const volumeColor = vec4(saturation(volume.rgb, this.uSaturation), volume.a);
      const sceneTransmittance = float(1).sub(volumeColor.a).clamp(0, 1);
      sceneWithVolume = vec4(
        this.scenePass.rgb.mul(sceneTransmittance).add(volumeColor.rgb),
        1,
      );
    } else {
      // Legacy composite: keep emitter meshes readable under the plume.
      // A pure max(scene, volume)+volume erases dark solids; lift the scene
      // plate and soften the volume max so teapots / primitives stay visible
      // when burning.
      const adjusted = vec4(saturation(volume.rgb, this.uSaturation), volume.a).mul(0.36);
      sceneWithVolume = this.scenePass
        .mul(1.18)
        .max(adjusted.mul(0.5))
        .add(adjusted);
    }
    let beauty = sceneWithVolume;

    // Temporal history (GPU only, no CPU readback). Mild damp avoids long trails
    // on fast fire while still smoothing blue-noise grain between frames.
    if (temporalActive) {
      const damp = THREE.MathUtils.clamp(controls.temporalDenoiseDamp ?? 0.84, 0.5, 0.95);
      this.temporalPass = afterImage(beauty, float(damp));
      beauty = this.temporalPass;
    }

    let output = beauty;
    if (bloomActive) {
      this.bloomPass = bloom(beauty);
      this.bloomPass.setResolutionScale(0.25);
      this.bloomPass.threshold.value = controls.bloomThreshold;
      this.bloomPass.strength.value = controls.bloomStrength;
      this.bloomPass.radius.value = controls.bloomRadius;
      output = beauty.add(this.bloomPass);
    }

    // RCAS last: restore micro-contrast after optional soft passes.
    // Three.js sharpness: 0 = max sharpening, 2 = none.
    if (sharpenActive) {
      const amount = THREE.MathUtils.clamp(controls.sharpenAmount ?? 0.45, 0, 1);
      const rcasSharpness = 1.9 - amount * 1.5;
      this.sharpenPass = sharpen(output, float(rcasSharpness), false);
      output = this.sharpenPass;
    }

    // 1D filmic contrast/lift after RCAS. Uniforms update without rebuild.
    // Identity at toneLut = 0.5 (ACES unchanged). Not Beer–Lambert.
    // max(0) only: the renderer applies ACES tone mapping after this node, so
    // clamping to 1 here would clip HDR highlights before tone mapping and
    // flatten the bloom response. Negative guard keeps the lift safe.
    output = vec4(
      output.rgb.sub(0.5).mul(this.uToneContrast).add(0.5).add(this.uToneLift).max(0),
      output.a,
    );

    this.renderPipeline.outputNode = output;
    this.renderPipeline.needsUpdate = true;
  },
};

export function attachVolumeRenderOps(ctor) {
  Object.assign(ctor.prototype, volumeRenderOps);
}
