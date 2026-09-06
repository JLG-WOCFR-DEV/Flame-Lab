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
 *
 * Omission: upstream `directRectArea()` needs `LTC_Evaluate_Volume`, which is
 * not part of the public three/tsl surface. Flame Lab has no rect-area
 * lights; the base `LightingModel` no-op is inherited instead.
 */
import { LightingModel, VolumeNodeMaterial } from 'three/webgpu';
import {
  Break,
  If,
  Loop,
  cameraFar,
  cameraNear,
  cameraPosition,
  cameraViewMatrix,
  diffuseColor,
  float,
  linearDepth,
  modelRadius,
  positionWorld,
  property,
  uniform,
  vec3,
  vec4,
  viewZToPerspectiveDepth,
} from 'three/tsl';

const scatteringDensity = property('vec3');
const linearDepthRay = property('vec3');
const outgoingRayLight = property('vec3');
// Fork addition: exposes the loop-local Beer–Lambert transmittance to finish().
const rayTransmittance = property('vec3', 'flameRayTransmittance');

export class FlameVolumetricLightingModel extends LightingModel {
  start(builder) {
    const { material } = builder;
    const transmittanceComposite = material.flameCompositeMode === 'transmittance';

    const startPos = property('vec3');
    const endPos = property('vec3');

    // This approach dynamically changes the direction of the ray, prioritizing
    // the ray from the camera to the object if it is inside the mesh, and from
    // the object to the camera if it is far away. (Upstream comment.)
    const isFrontToBack = property('bool');

    If(cameraPosition.sub(positionWorld).length().greaterThan(modelRadius.mul(2)), () => {
      startPos.assign(cameraPosition);
      endPos.assign(positionWorld);
      isFrontToBack.assign(true);
    }).Else(() => {
      startPos.assign(positionWorld);
      endPos.assign(cameraPosition);
      isFrontToBack.assign(false);
    });

    const viewVector = endPos.sub(startPos);

    const steps = uniform('int').onRenderUpdate(({ material: currentMaterial }) => currentMaterial.steps);
    const stepSize = viewVector.length().div(steps).toVar();

    const rayDir = viewVector.normalize().toVar();

    const distTravelled = float(0.0).toVar();
    const transmittance = vec3(1).toVar();

    if (material.offsetNode) {
      // reduce banding
      distTravelled.addAssign(material.offsetNode.mul(stepSize));
    }

    // Opaque scene depth is constant for this fragment. Materialize it once
    // before the march instead of sampling the depth texture at every step.
    if (material.depthNode !== null) {
      builder.context.sceneDepthNode = linearDepth(material.depthNode).toVar();
    }

    Loop(steps, () => {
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

      if (material.flameSampleNode) {
        volumeSample = material.flameSampleNode({ positionRay }).toVar();
      }

      if (material.scatteringNode) {
        scatteringNode = material.scatteringNode({ positionRay, volumeSample });
      }

      if (material.scatteringEmissiveNode) {
        scatteringEmissiveNode = material.scatteringEmissiveNode({ positionRay, volumeSample });
      }

      super.start(builder);

      if (scatteringNode) {
        scatteringDensity.mulAssign(scatteringNode);
      }

      const stepLight = scatteringDensity.mul(0.01).toVar();

      if (scatteringEmissiveNode) {
        stepLight.addAssign(scatteringEmissiveNode.mul(0.01));
      }

      // beer's law
      const falloff = scatteringDensity.mul(0.01).negate().mul(stepSize).exp();

      If(isFrontToBack, () => {
        outgoingRayLight.addAssign(stepLight.mul(transmittance).mul(stepSize));
      }).Else(() => {
        outgoingRayLight.assign(outgoingRayLight.mul(falloff).add(stepLight.mul(stepSize)));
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
      distTravelled.addAssign(stepSize);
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
export class FlameVolumeMaterial extends VolumeNodeMaterial {
  constructor(parameters) {
    super(parameters);
    this.flameCompositeMode = 'legacy';
    this.flameSampleNode = null;
  }

  setupLightingModel() {
    return new FlameVolumetricLightingModel();
  }
}
