// QA-only derivative: midpoint activity gate, ordered half-segments in selected intervals.
// Gate can miss a thin feature between centre samples; no empty-space conservatism claim.
// @ts-nocheck
/**
 * Flame Lab fork of three.js r185 `VolumetricLightingModel` (MIT, see
 * THIRD_PARTY_NOTICES.md). Kept line-compatible with the upstream source so
 * diffs against `node_modules/three/src/nodes/functions/VolumetricLightingModel.js`
 * stay reviewable. The first two behavioural additions are gated at
 * shader-build time by `material.flameCompositeMode === 'transmittance'` so
 * the `'legacy'` mode preserves the upstream composite behaviour:
 *
 * 1. Transmittance export — upstream accumulates Beer–Lambert transmittance
 *    internally but `finish()` only writes `outgoingLight`. In transmittance
 *    mode the fork also writes `diffuseColor.a = 1 - mean(transmittance)`,
 *    which NodeMaterial then emits as the fragment alpha
 *    (`vec4(outgoingLight, diffuseColor.a)`), enabling a physically-based
 *    `scene * T + volume` composite. The alpha is written in `finish()`
 *    (same mechanism as `outgoingLight`) rather than through
 *    `material.opacityNode`, because `opacityNode` is evaluated in
 *    `setupDiffuseColor` *before* the raymarch loop runs.
 * 2. Depth-aware ray termination — upstream only uses `material.depthNode` to
 *    gate in-scatter light. In transmittance mode the fork also breaks out of
 *    the front-to-back march once the ray passes the opaque scene depth, so
 *    occluded volume neither adds light nor darkens the composite.
 * 3. Shared sample — Flame Lab's density lighting and emissive terms reuse one
 *    material-provided volume sample per ray step instead of evaluating the
 *    3D textures, velocity warp and procedural detail twice.
 * 4. Opaque-ray termination — front-to-back transmittance rays stop once all
 *    channels fall below 0.5 %, bounding the omitted residual contribution.
 * 5. Density-based extinction in transmittance mode: dark/unlit smoke must
 *    still obscure the plate. The legacy light-dependent law stays available.
 * 6. Domain slab intersection: transmittance rays spend their steps inside
 *    the active volume, rather than between the camera and the box. No new
 *    samples/readbacks; the legacy segment remains the rollback.
 *
 * 7. Empty analytic-light scope: transmittance still evaluates the medium
 *    when no light is present. The public lighting context runs emission and
 *    opacity without inventing a lamp; legacy retains the upstream guard.
 *
 * Omission: upstream `directRectArea()` needs `LTC_Evaluate_Volume`, which is
 * not part of the public three/tsl surface. Flame Lab has no rect-area
 * lights; the base `LightingModel` no-op is inherited instead.
 */
import { LightingModel, VolumeNodeMaterial } from 'three/webgpu';
import { clipVolumeRaySegment, opaqueRaySegmentFraction, VOLUME_RAY_PARALLEL_EPSILON } from '/src/volume/render/volumeRayBounds.ts';
import { homogeneousSegmentWeight } from '/src/volume/render/flameRadiativeTransfer.ts';
import {
  Break,
  If,
  Loop,
  cameraFar,
  cameraNear,
  cameraPosition,
  cameraViewMatrix,
  diffuseColor,
  emissive,
  lightingContext,
  materialEmissive,
  float,
  floor,
  mix,
  vec2,
  linearDepth,
  modelRadius,
  positionWorld,
  perspectiveDepthToViewZ,
  property,
  uniform,
  vec3,
  vec4,
  viewZToPerspectiveDepth,
} from 'three/tsl';

const scatteringDensity = property('vec3');
const rayWork = property('vec3', 'qaAdaptiveRayWork');
const linearDepthRay = property('vec3');
const outgoingRayLight = property('vec3');
// Fork addition: exposes the loop-local Beer–Lambert transmittance to finish().
const rayTransmittance = property('vec3', 'flameRayTransmittance');

export class AdaptiveRayLightingModel extends LightingModel {
  start(builder) {
    const { material } = builder;
    const transmittanceComposite = material.flameCompositeMode === 'transmittance';
    if (!transmittanceComposite) throw new Error('QA refinement requires transmittance');
    const adaptive = material.flameRefinementEnabled === true;
    const debug = material.flameRefinementDebug === true;
    rayWork.assign(0);
    const refined = float(0).toVar();
    const coarseVolume = vec4(0).toVar();
    const coarseOptics = vec2(0).toVar();
    const segmentLength = length => adaptive ? mix(length, length.mul(0.5), refined) : length;

    const startPos = property('vec3');
    const endPos = property('vec3');

    // This approach dynamically changes the direction of the ray, prioritizing
    // the ray from the camera to the object if it is inside the mesh, and from
    // the object to the camera if it is far away. (Upstream comment.)
    const isFrontToBack = property('bool');

    const historicalDirection = () => {
      If(cameraPosition.sub(positionWorld).length().greaterThan(modelRadius.mul(2)), () => {
        startPos.assign(cameraPosition);
        endPos.assign(positionWorld);
        isFrontToBack.assign(true);
      }).Else(() => {
        startPos.assign(positionWorld);
        endPos.assign(cameraPosition);
        isFrontToBack.assign(false);
      });
    };
    const sceneDepth = material.depthNode !== null ? material.depthNode.toVar() : null;
    if (transmittanceComposite && material.flameDepthRefinementNode) {
      If(material.flameDepthRefinementNode.greaterThan(0.5), () => {
        startPos.assign(cameraPosition);
        endPos.assign(positionWorld);
        isFrontToBack.assign(true);
        if (sceneDepth) {
          const startViewZ = cameraViewMatrix.mul(vec4(startPos, 1)).z;
          const endViewZ = cameraViewMatrix.mul(vec4(endPos, 1)).z;
          const fraction = opaqueRaySegmentFraction(startViewZ, endViewZ,
            perspectiveDepthToViewZ(sceneDepth, cameraNear, cameraFar), { float, If });
          endPos.assign(startPos.add(endPos.sub(startPos).mul(fraction)));
        }
      }).Else(historicalDirection);
    } else historicalDirection();

    if (transmittanceComposite && material.flameBoundsMinNode && material.flameBoundsMaxNode) {
      const segment = endPos.sub(startPos).toVar();
      const { entry, exit } = clipVolumeRaySegment(
        startPos, segment, material.flameBoundsMinNode, material.flameBoundsMaxNode,
        { float, If },
      );
      // Capture the original start before either endpoint is assigned.
      const origin = startPos.toVar();
      startPos.assign(origin.add(segment.mul(entry)));
      endPos.assign(origin.add(segment.mul(exit)));
    }

    const viewVector = endPos.sub(startPos);

    const steps = uniform('int').onRenderUpdate(({ material: currentMaterial }) => currentMaterial.steps);
    const stepSize = viewVector.length().div(steps).toVar();

    const rayDir = transmittanceComposite
      ? viewVector.div(viewVector.length().max(VOLUME_RAY_PARALLEL_EPSILON)).toVar()
      : viewVector.normalize().toVar();

    const distTravelled = float(0.0).toVar();
    const transmittance = vec3(1).toVar();

    if (material.offsetNode && !adaptive) {
      // reduce banding
      distTravelled.addAssign(material.offsetNode.mul(stepSize));
    }

    // Opaque scene depth is constant for this fragment. Materialize it once
    // before the march instead of sampling the depth texture at every step.
    if (material.depthNode !== null) {
      builder.context.sceneDepthNode = linearDepth(sceneDepth).toVar();
    }

    const marchSteps = steps.toVar();
    if (transmittanceComposite && material.flameDepthRefinementNode) {
      If(material.flameDepthRefinementNode.greaterThan(0.5).and(stepSize.equal(0)), () => {
        marchSteps.assign(0);
      });
    }
    if (adaptive) marchSteps.mulAssign(2);
    const jitter = material.offsetNode
      ? material.offsetNode.div(material.flameRefinementOffsetRange ?? 1).clamp(0, 1).sub(0.5).mul(material.flameRefinementJitterSpan ?? 0.1)
      : float(0);
    Loop(marchSteps, ({ i }) => {
      const macro = floor(float(i).mul(0.5));
      const side = float(i).sub(macro.mul(2));
      if (adaptive) {
        If(side.equal(0), () => {
          const centre = startPos.add(rayDir.mul(macro.add(0.5).add(jitter).mul(stepSize)));
          coarseVolume.assign(material.flameSampleNode({ positionRay: centre }));
          coarseOptics.assign(material.flameOpticalNode({ positionRay: centre }));
          const activity = coarseVolume.x.max(0).mul(0.25).add(coarseOptics.y.max(0)).add(coarseVolume.w.max(0));
          refined.assign(0);
          If(activity.greaterThan(material.flameRefinementThreshold ?? 0.00001), () => { refined.assign(1); });
          if (debug) { rayWork.x.addAssign(1); rayWork.z.addAssign(1); }
        });
        const site = mix(float(0.5), side.mul(0.5).add(0.25), refined);
        distTravelled.assign(macro.add(site).add(jitter).mul(stepSize));
      }
      const integrate = () => {
      const positionRay = startPos.add(rayDir.mul(distTravelled));
      const positionViewRay = cameraViewMatrix.mul(vec4(positionRay, 1)).xyz;

      if (material.depthNode !== null) {
        linearDepthRay.assign(linearDepth(viewZToPerspectiveDepth(positionViewRay.z, cameraNear, cameraFar)));

        if (transmittanceComposite) {
          // Fork addition: stop the front-to-back march behind opaque geometry.
          // Back-to-front (camera inside the volume) keeps the upstream
          // behaviour: the near-camera samples are the visible ones there and
          // breaking on the far, occluded samples would skip them.
          If(isFrontToBack.and(linearDepthRay.x.greaterThan(builder.context.sceneDepthNode)), () => {
            Break();
          });
        }
      }

      builder.context.positionWorld = positionRay;
      builder.context.shadowPositionWorld = positionRay;
      builder.context.positionView = positionViewRay;

      scatteringDensity.assign(0);

      let scatteringNode;
      let scatteringEmissiveNode;
      let volumeSample;
      let flameOpticalSample;

      if (material.flameSampleNode) {
        if (adaptive) {
          volumeSample = vec4(0).toVar();
          If(refined.greaterThan(0.5), () => {
            volumeSample.assign(material.flameSampleNode({ positionRay }));
            if (debug) rayWork.z.addAssign(1);
          }).Else(() => { volumeSample.assign(coarseVolume); });
        } else {
          volumeSample = material.flameSampleNode({ positionRay }).toVar();
          if (debug) rayWork.z.addAssign(1);
        }
      }
      if (material.flameOpticalNode) {
        if (adaptive) {
          flameOpticalSample = vec2(0).toVar();
          If(refined.greaterThan(0.5), () => { flameOpticalSample.assign(material.flameOpticalNode({ positionRay })); })
            .Else(() => { flameOpticalSample.assign(coarseOptics); });
        } else flameOpticalSample = material.flameOpticalNode({ positionRay }).toVar();
      }

      if (material.scatteringNode) {
        scatteringNode = material.scatteringNode({ positionRay, volumeSample });
      }

      const emissionNode = material.flameReconstructedEmissionNode ?? material.scatteringEmissiveNode;
      if (emissionNode) {
        scatteringEmissiveNode = emissionNode({ positionRay, volumeSample, flameOpticalSample });
      }

      super.start(builder);

      if (scatteringNode) {
        scatteringDensity.mulAssign(scatteringNode);
      }

      if (debug) rayWork.y.addAssign(1);
      const stepLight = scatteringDensity.mul(0.01).toVar();

      if (scatteringEmissiveNode) {
        stepLight.addAssign(scatteringEmissiveNode.mul(0.01));
      }

      // Extinction is a property of the medium, not the lamps. Upstream uses
      // incident radiance here: an unlit cloud then becomes transparent.
      // This coefficient is an artistic world-unit scale, not calibrated physics.
      // Rollback: compositeMode='legacy' retains the upstream law.
      const extinction = transmittanceComposite && volumeSample
        ? vec3(volumeSample.x.max(0).mul(0.25))
        : scatteringDensity.mul(0.01);
      const sigma = extinction.toVar();
      if (transmittanceComposite && flameOpticalSample) sigma.addAssign(flameOpticalSample.y);
      const tau = sigma.mul(segmentLength(stepSize)).toVar();
      const falloff = tau.negate().exp();
      const integralWeight = vec3(segmentLength(stepSize)).toVar();
      if (transmittanceComposite && material.flameOpticalActiveNode) {
        If(material.flameOpticalActiveNode.greaterThan(0.5), () => {
          // (1-exp(-sigma*ds))/sigma, with the small-tau series avoiding
          // cancellation. Transparent cells retain the exact ds limit.
          integralWeight.assign(homogeneousSegmentWeight(sigma, segmentLength(stepSize)));
        });
      }

      If(isFrontToBack, () => {
        outgoingRayLight.addAssign(stepLight.mul(transmittance).mul(integralWeight));
      }).Else(() => {
        outgoingRayLight.assign(outgoingRayLight.mul(falloff).add(stepLight.mul(integralWeight)));
      });

      transmittance.mulAssign(falloff);

      if (transmittanceComposite) {
        const maximumTransmittance = transmittance.r
          .max(transmittance.g)
          .max(transmittance.b);
        If(isFrontToBack.and(maximumTransmittance.lessThan(0.005)), () => {
          Break();
        });
      }

      // move along the ray
      if (!adaptive) distTravelled.addAssign(stepSize);
      };
      if (adaptive) If(side.equal(0).or(refined.greaterThan(0.5)), integrate);
      else integrate();
    });

    if (transmittanceComposite) {
      rayTransmittance.assign(transmittance);
    }
  }

  scatteringLight(lightColor, builder) {
    const sceneDepthNode = builder.context.sceneDepthNode;

    if (sceneDepthNode) {
      If(sceneDepthNode.greaterThanEqual(linearDepthRay), () => {
        scatteringDensity.addAssign(lightColor);
      });
    } else {
      scatteringDensity.addAssign(lightColor);
    }
  }

  direct({ lightNode, lightColor }, builder) {
    // Ignore non-analytical lights and lights with infinite distance
    if (lightNode.isAnalyticLightNode !== true || lightNode.light.distance === undefined) return;

    const directLight = lightColor.xyz.toVar();

    if (lightNode.shadowNode !== null) {
      directLight.mulAssign(lightNode.shadowNode);
    }

    this.scatteringLight(directLight, builder);
  }

  finish(builder) {
    if (builder.material.flameRefinementDebug) {
      builder.context.outgoingLight.assign(rayWork);
      diffuseColor.a.assign(1);
      return;
    }
    builder.context.outgoingLight.assign(outgoingRayLight);

    if (builder.material.flameCompositeMode === 'transmittance') {
      // Fork addition: fragment alpha = mean opacity (1 - transmittance).
      // NodeMaterial emits vec4(outgoingLight, diffuseColor.a) after the
      // lighting context, so this assignment lands in the pass alpha channel.
      const meanTransmittance = rayTransmittance.r
        .add(rayTransmittance.g)
        .add(rayTransmittance.b)
        .div(3);
      diffuseColor.a.assign(float(1).sub(meanTransmittance).clamp(0, 1));
    }
  }
}

/**
 * VolumeNodeMaterial bound to the forked lighting model.
 *
 * `flameCompositeMode` selects the shader variant at build time:
 * - `'legacy'` — upstream-identical graph (alpha untouched, no depth break);
 *   pair with AdditiveBlending as before.
 * - `'transmittance'` — alpha carries 1-T and rays terminate at scene depth;
 *   pair with a source-only blend (the raymarch output is pre-integrated
 *   radiance — multiplying it by alpha again, as NormalBlending would, is
 *   physically wrong).
 *
 * Switching modes requires `material.needsUpdate = true` (shader rebuild);
 * `rebuildPostProcessing` owns that transition.
 */
export class AdaptiveRayVolumeMaterial extends VolumeNodeMaterial {
  constructor(parameters) {
    super(parameters);
    this.flameCompositeMode = 'legacy';
    // Internal shader-build rollback; no scene format or UI option.
    this.flameEvaluateEmptyLights = true;
    this.flameSampleNode = null;
    this.flameOpticalNode = null;
    this.flameOpticalActiveNode = null;
    this.flameDepthRefinementNode = null;
    this.flameBoundsMinNode = null;
    this.flameBoundsMaxNode = null;
  }

  setupLighting(builder) {
    const lightsNode = this.lightsNode || builder.lightsNode;
    if (this.flameCompositeMode !== 'transmittance' || !this.flameEvaluateEmptyLights
      || this.lights !== true || !lightsNode || lightsNode.getScope().hasLights) {
      return super.setupLighting(builder);
    }

    // r185 NodeMaterial skips its lighting context when both light lists are
    // empty. A medium still emits and absorbs in that case. Keep the public
    // context (including material lightings/backdrop) and its emissive tail.
    let outgoing = lightingContext(lightsNode, this.setupLightingModel(builder),
      this.setupMaterialLightings(builder), this.backdropNode, this.backdropAlphaNode);
    if ((this.emissiveNode && this.emissiveNode.isNode === true)
      || (builder.material.emissive && builder.material.emissive.isColor === true)) {
      emissive.assign(vec3(this.emissiveNode || materialEmissive));
      outgoing = outgoing.add(emissive);
    }
    return outgoing;
  }

  setupLightingModel() {
    return new AdaptiveRayLightingModel();
  }
}
