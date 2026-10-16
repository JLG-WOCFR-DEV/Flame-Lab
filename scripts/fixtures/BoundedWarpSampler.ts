// QA-only generated sampler from the local volumeRenderOps implementation.
// One changed intention: bound the velocity displacement in grid-cell coordinates.
import { Fn, If, float, max, min, mix, smoothstep, texture3D, vec3, vec4 } from 'three/tsl';
import { snoise } from 'three/addons/tsl/math/curlNoise.js';
import { FIRE_TEMPERATURE_SOFT_KNEE, SMOKE_COLUMN_FLOOR_GAIN, SMOKE_COLUMN_GAP_END, SMOKE_COLUMN_GAP_START, SMOKE_COLUMN_HOT_END, SMOKE_COLUMN_HOT_START, SMOKE_COLUMN_INTENSITY_END, SMOKE_COLUMN_INTENSITY_START } from '/src/volume/fireEmissionTransfer.ts';
import type { TslNode, VolumeRenderHost } from '/src/volume/engine/volumeEngineHost.ts';
const tslFn = Fn as unknown as (impl: (...args: TslNode[]) => TslNode) => TslNode;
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


export function createBoundedWarpSampler(host: VolumeRenderHost, grid: readonly [number, number, number], limitCells: number | null) {
  if (limitCells !== null && (!Number.isFinite(limitCells) || limitCells < 0)) throw new Error('Invalid cell limit');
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
            let effectiveDistortion = distortion;
            if (limitCells !== null) {
              const inCells = distortion.mul(vec3(...grid)).abs();
              const largest = inCells.x.max(inCells.y).max(inCells.z);
              const factor = float(limitCells).div(largest.max(0.00000001)).min(1);
              effectiveDistortion = distortion.mul(factor);
            }
            const warped = uvw.add(effectiveDistortion).clamp(0, 1);
            const warpedSample = host.dyeReadNode.sample(warped).level(0);
            density.assign(warpedSample.r);
            temperature.assign(warpedSample.g);
            age.assign(warpedSample.b);
            fuel.assign(warpedSample.a);
            sampleUVW.assign(warped);

            if (!cheapVolumeSampling) {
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

    const sample = tslFn(({ positionRay }: { positionRay: TslNode }) => {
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

  const coordinates = tslFn(({ positionRay }: { positionRay: TslNode }) => getVolumeSample({ positionRay }).distortedUVW);
  return { sample, coordinates };
}
