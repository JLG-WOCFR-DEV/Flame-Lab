/**
 * One Volume3D MAC-style sub-step encoder. Attached to VolumeFireEngine
 * prototype (`this` = engine). Dispatch order and group IDs stay identical
 * to the previous class method — rollback is restore the method on the class.
 */
import type { VolumeControls } from '../../types';
import { getThreeTimestampBackend } from '../../diagnostics/gpuPassProfiler';
import { evenPressureIterations } from '../volumeEngineHelpers';
import { SIMULATION_STEP } from '../volumeEngineConstants';
import { VORTICITY_CONFINEMENT_DISPATCH_EPS } from '../vorticityConfinement';
import type { VolumeEngineCoreHost, VolumeRenderOpsCtor } from './volumeEngineHost';

export const volumeSimulationStepOps = {
  encodeSimulationStep(this: VolumeEngineCoreHost, controls: VolumeControls): number {
    this.uDt.value = SIMULATION_STEP;
    this.uTurbulence.value = controls.simulationSpeed > 0
      ? controls.turbulence / Math.sqrt(controls.simulationSpeed)
      : 0;

    // Reused instance arrays (see constructor): reset lengths instead of
    // reallocating five arrays + group descriptors on every substep.
    const {
      maintenance: maintenanceBatch,
      advection: advectionBatch,
      pressure: pressureBatch,
      projection: projectionBatch,
      emission: emissionBatch,
      occupancy: occupancyBatch,
    } = this.simulationBatches;
    maintenanceBatch.length = 0;
    advectionBatch.length = 0;
    pressureBatch.length = 0;
    projectionBatch.length = 0;
    emissionBatch.length = 0;
    occupancyBatch.length = 0;
    let dispatches = 0;
    if (this.timelineClearDispatchPending) {
      maintenanceBatch.push(
        this.clearPrimaryPass,
        this.clearPressurePass,
        this.clearEmissionPass,
      );
      this.timelineClearDispatchPending = false;
      this.domainPressureDirty = false;
      dispatches += 3;
    }

    advectionBatch.push(this.advectVelocityPass);
    // T2.2 vorticity confinement: +2 dispatches per substep when active.
    // Order is advect → vorticity → divergence. Rollback ε ≤ 1e-4.
    if (
      (controls.vorticityConfinement ?? 0) > VORTICITY_CONFINEMENT_DISPATCH_EPS
      && this.vorticityConfinePass
      && this.vorticityCommitPass
    ) {
      advectionBatch.push(this.vorticityConfinePass, this.vorticityCommitPass);
      dispatches += 2;
    }
    const interactionPending = this.interactiveMaterialsEnabled
      && this.interactionCapsuleCount > 0
      && Boolean(this.interactionResolvePass);
    if (
      interactionPending
      && this.interactionVelocityPending
      && this.interactionVelocityInjectPass
      && this.interactionVelocityCommitPass
    ) {
      advectionBatch.push(this.interactionVelocityInjectPass, this.interactionVelocityCommitPass);
      dispatches += 2;
    }
    advectionBatch.push(this.divergenceRawPass, this.divergenceFinalizePass);
    // Hybrid: CPU-chosen pressure budget (even), not raw UI when throttled.
    const pressureIterations = this.hybridBudget?.effectivePressureIterations
      ?? evenPressureIterations(controls.pressureIterations);
    for (let index = 0; index < pressureIterations; index += 1) {
      pressureBatch.push(index % 2 === 0 ? this.jacobiAB : this.jacobiBA);
    }
    projectionBatch.push(this.projectPass, this.advectDyePass);
    dispatches += pressureIterations + 6;
    // T2.1 MacCormack (dye only): +2 dispatches per substep when active.
    // Rollback = semi-lagrangian default → nothing extra is dispatched.
    if (
      controls.advectionScheme === 'maccormack'
      && this.maccormackCorrectDyePass
      && this.maccormackCommitDyePass
    ) {
      projectionBatch.push(this.maccormackCorrectDyePass, this.maccormackCommitDyePass);
      dispatches += 2;
    }

    let emittedSampleWork = 0;
    let activeEmitterSlots = 0;
    if (controls.emissionEnabled) {
      for (const record of this.emitters.values()) {
        if (record.envelope <= 0.0001) continue;
        // Always publish slot center/radius/activity so the volumetric seed in
        // resolve runs even when surface samples are zero or all miss the volume
        // (historic teapot failure: resolve was gated on surface work only).
        this.updateEmitterUniforms(record);
        activeEmitterSlots += 1;
        if (
          record.allocatedSampleCount <= 0
          || record.settings.surfaceEmissionRate <= 0
          || (record.settings.smokeDensity <= 0 && record.settings.temperature <= 0)
        ) continue;
        // r185 applies one dispatchSize argument to the whole compute array.
        // Store the per-emitter count on its own ComputeNode so a null batch
        // dispatchSize resolves each node independently. All emitter uniforms
        // are distinct per node and are finalized before the batch is encoded.
        record.emitPass.count = record.allocatedSampleCount;
        emissionBatch.push(record.emitPass);
        emittedSampleWork += record.allocatedSampleCount;
        dispatches += 1;
      }
    }
    // Resolve applies surface atomics + slot volumetric seed. A pending VFX
    // capsule selects a lazy replacement resolve; it never adds a second
    // full-volume dispatch and disappears entirely from the idle path.
    const resolveDispatched = emittedSampleWork > 0 || activeEmitterSlots > 0 || interactionPending;
    if (resolveDispatched) {
      emissionBatch.push(interactionPending ? this.interactionResolvePass : this.resolveEmissionPass);
      dispatches += 1;
    } else if (this.fuelReactionActive && this.combustFuelPass) {
      emissionBatch.push(this.combustFuelPass);
      dispatches += 1;
    }
    // Three.js r185 keeps dispatch order inside one compute pass and submits a
    // single command buffer for the array. Do not mutate a shared uniform
    // between nodes in this batch: queue uploads happen while the array is
    // encoded, before command submission.
    if (this.downsampleCoarseDensityPass) {
      occupancyBatch.push(this.downsampleCoarseDensityPass);
      dispatches += 1;
    }
    // Group descriptors are prebuilt in the constructor and reference the
    // reused batch arrays; empty groups are skipped at encode time below.
    const logicalGroups = this.simulationLogicalGroups;

    const captureRequest = this.pendingGpuPassCapture;
    const timestampBackend = captureRequest
      ? getThreeTimestampBackend(this.renderer)
      : null;
    if (captureRequest && timestampBackend) {
      const capturedGroups = [];
      for (const group of logicalGroups) {
        if (group.nodes.length === 0) continue;
        // group.nodes was tagged with its timestampId once at construction;
        // the backend refreshes the UID on every compute() call.
        this.renderer.compute(group.nodes);
        capturedGroups.push({
          id: group.id,
          label: group.label,
          dispatches: group.nodes.length,
          timestampUid: timestampBackend.getTimestampUID(group.nodes),
        });
      }
      this.pendingGpuPassCapture = null;
      this.activeGpuPassCapture = {
        request: captureRequest,
        groups: capturedGroups,
        capturedSimulationTime: this.simulationTime,
        resolving: false,
      };
    } else {
      if (captureRequest) {
        this.pendingGpuPassCapture = null;
        clearTimeout(captureRequest.timeoutId);
        captureRequest.reject(new Error(
          'Le backend Three r185 ne publie pas les timestamps par groupe attendus.',
        ));
      }
      const computeBatch = this.simulationBatches.flat;
      computeBatch.length = 0;
      for (const group of logicalGroups) {
        for (const node of group.nodes) computeBatch.push(node);
      }
      this.renderer.compute(computeBatch);
    }
    // Three encodes attribute uploads while compute() builds the command
    // buffer. Advance the bounded CPU queue only after that encoding so the
    // next substep can upload the next round without changing the current one.
    if (interactionPending) this.consumeInteractionCapsules();
    this.lastEmittedSampleWork = emittedSampleWork;
    this.lastActiveEmitterSlots = activeEmitterSlots;
    this.lastResolveDispatched = resolveDispatched;
    return dispatches;
  },
};

export function attachVolumeSimulationStepOps(ctor: VolumeRenderOpsCtor): void {
  Object.assign(ctor.prototype, volumeSimulationStepOps);
}
