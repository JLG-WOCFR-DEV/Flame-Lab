import { Fn, If, float, instanceIndex, textureStore, vec3, vec4 } from 'three/tsl';
import { homogeneousSegmentWeight } from '/src/volume/render/flameRadiativeTransfer.ts';
import { markFlameOpticalFieldReady } from '/src/volume/engine/volumeFlameOpticalOps.ts';
import { prepareCalibration, advanceCalibration } from './flame-calibration-probes.mjs';

const hash = async values => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', values)))
  .map(value => value.toString(16).padStart(2, '0')).join('');
export async function opticalFieldHashes(c) {
  return { dye: await hash(await c.read(c.engine.dyeA)), flame: await hash(await c.read(c.engine.flameA)) };
}
/** Metadata only: pixel analysis uses the real PNG received by the runner. */
export async function opticalCanvasStats(c) {
  c.render(); await c.runtime.device.queue.onSubmittedWorkDone();
  return { opticalActive: c.engine.uFlameOpticalActive.value, simulationTime: c.engine.simulationTime };
}
export async function prepareOpticalShape(c, kind) {
  c.engine.setFlameRenderOptions({ enabled: false });
  await prepareCalibration(c, kind, 'combined');
  // Close enough to inspect tongues, with the main plume and source in frame.
  c.engine.applyCameraPose({ position: kind === 'torch' ? [5, 4, 9] : [7, 4, 10],
    target: kind === 'torch' ? [0, 2.8, 0] : [1.2, 2.7, 0], fov: 48, freeFly: false });
  await advanceCalibration(c, 120);
}
export async function opticalIntegralProbes(c) {
  const cases = [0, 1e-12, 1e-6, 0.001, 0.1, 1, 4, 100].flatMap(sigma =>
    [0.0001, 0.75, 3].map(distance => ({ sigma, distance })));
  const e = c.engine;
  const compute = Fn(() => {
    const sigma = float(0).toVar(), distance = float(0).toVar();
    cases.forEach((item, i) => If(instanceIndex.equal(i), () => {
      sigma.assign(item.sigma); distance.assign(item.distance);
    }));
    const coord = e.getVoxelCoord(instanceIndex);
    textureStore(e.flameSource, coord, vec4(homogeneousSegmentWeight(vec3(sigma), distance).x, 0, 0, 0)).toWriteOnly();
    textureStore(e.flameB, coord, vec4(sigma.mul(distance).negate().exp(), 0, 0, 0)).toWriteOnly();
  })().compute(cases.length).setName('validation/flame-optical-integral');
  await c.compute(compute);
  const weights = await c.read(e.flameSource), transmission = await c.read(e.flameB);
  return cases.map((item, i) => ({ ...item, weight: weights[i], transmittance: transmission[i] }));
}
export async function prepareOpticalSynthetic(c, test) {
  const e = c.engine;
  e.reset(); e.clearEmitterScene();
  e.studioRoom.visible = false; e.floor.visible = false;
  c.controls.emissionEnabled = false;
  c.controls.fireIntensity = test === 'absorption' ? 0 : 10;
  e.setViewportBackgroundColor(test === 'absorption' ? '#ffffff' : '#000000');
  e.setFlameOptions({ enabled: true, activeBox: false });
  c.seed(e.dyeA, test === 'absorption' ? [0, 0, 0, 0] : [0, 8, 0, 0]);
  c.seed(e.flameA, 0);
  await c.compute(e.downsampleCoarseDensityPass);
  // The explicit fixture uploaded the field; no implicit readback establishes availability.
  markFlameOpticalFieldReady(e);
  e.setFlameRenderOptions({ enabled: true, opacity: 0.9, brightness: 4 });
}
export async function seedOpticalLife(c, life, opacity = 0.9) {
  c.seed(c.engine.flameA, life);
  c.engine.setFlameRenderOptions({ enabled: true, opacity, brightness: 4 });
  await c.runtime.device.queue.onSubmittedWorkDone();
}
