/**
 * One Volume3D MAC-style sub-step encoder. Attached to VolumeFireEngine
 * prototype (`this` = engine). Dispatch order and group IDs stay identical
 * to the previous class method — rollback is restore the method on the class.
 */
import { syncAuthoredFlowForces } from './volumeFlowForceOps';
import type { VolumeControls } from '../../types';
import { getThreeTimestampBackend } from '../../diagnostics/gpuPassProfiler';
import { evenPressureIterations } from '../volumeEngineHelpers';
import { SIMULATION_STEP } from '../volumeEngineConstants';
import { VORTICITY_CONFINEMENT_DISPATCH_EPS } from '../vorticityConfinement';
import { advanceWoodVfxSources, woodVfxHasEmission } from '../woodVfxSourceOps';
import type { VolumeEngineCoreHost, VolumeRenderOpsCtor } from './volumeEngineHost';
import { invalidateFlameOpticalField, markFlameOpticalFieldReady } from './volumeFlameOpticalOps';

export const volumeSimulationStepOps = {
  encodeSimulationStep(this: VolumeEngineCoreHost, controls: VolumeControls): number {
    this.uDt.value = SIMULATION_STEP;
    if(this.advanceBurstStep)this.advanceBurstStep();
    if (this.matchInteraction) this.advanceMatchSource(SIMULATION_STEP);
    if (this.waterSteam) this.prepareWaterSteamStep(SIMULATION_STEP);
    // Fixtures without authored slots keep the historical scheduler host contract.
    if (this.authoredFlowForceSlots) syncAuthoredFlowForces(this, this.simulationTime, SIMULATION_STEP);
    advanceWoodVfxSources(this, SIMULATION_STEP);
    if(this.advanceChallengeStep)this.advanceChallengeStep();
    this.advanceVisualFloorFilm(SIMULATION_STEP);
    const floorFilmPending = this.prepareFloorFilmGasEmission();
    // CPU-derived hot-stock predicate; refresh before every shared submit so
    // cold/disabled/spent film restores the historical boundary automatically.
    this.uFloorFilmLift.value = floorFilmPending ? 1 : 0;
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
      invalidateFlameOpticalField(this);
      maintenanceBatch.push(
        this.clearPrimaryPass,
        this.clearPressurePass,
        this.clearEmissionPass,
      );
      if (this.clearFlamePass) { maintenanceBatch.push(this.clearFlamePass); dispatches += 1; }
      this.timelineClearDispatchPending = false;
      this.domainPressureDirty = false;
      dispatches += 3;
    }

    const directionalActive=this.uDirectionalSourceActiveCount?.value>0;
    if(directionalActive){
      const velocityPass=this.uFlowForceActiveCount?.value>0 ? this.advectVelocityForceDirectionalPass : this.advectVelocityDirectionalPass;
      if(!velocityPass)throw new Error('Advection de source directionnelle indisponible.');
      advectionBatch.push(velocityPass);
    } else if (this.uFlowForceActiveCount?.value > 0 && this.advectVelocityForcePass) {
      advectionBatch.push(this.advectVelocityForcePass);
    } else {
      advectionBatch.push(this.advectVelocityPass);
    }
    if (this.flameOptions?.enabled && this.flameOptions.shreddingPerSecond > 0 && this.flameShredPass) {
      advectionBatch.push(this.flameShredPass, this.flameShredCommitPass);
      dispatches += 2;
    }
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
    if (this.flameOptions?.enabled && this.flameOptions.expansionPerSecond > 0 && this.flameExpansionPass) {
      advectionBatch.push(this.flameExpansionPass, this.flameExpansionCommitPass);
      dispatches += 2;
    }
    // Hybrid: CPU-chosen pressure budget (even), not raw UI when throttled.
    const pressureIterations = this.hybridBudget?.effectivePressureIterations
      ?? evenPressureIterations(controls.pressureIterations);
    for (let index = 0; index < pressureIterations; index += 1) {
      pressureBatch.push(index % 2 === 0 ? this.jacobiAB : this.jacobiBA);
    }
    const fusedBounds = this.flameOptions?.enabled && this.flameOptions.activeBox
      && this.flameBoundsFusionEnabled === true && this.advectDyeFlameBoundsPass
      && this.clearFlameBoundsPass && this.finalizeFlameBoundsPass;
    if (fusedBounds) {
      projectionBatch.push(this.projectPass, this.clearFlameBoundsPass, this.advectDyeFlameBoundsPass);
      dispatches += 1;
    } else {
      projectionBatch.push(this.projectPass, this.advectDyePass);
    }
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

    if (this.flameOptions?.enabled && this.advectFlamePass) {
      if (this.flameOptions.activeBox && this.reduceFlameBoundsPass) {
        if (fusedBounds) {
          projectionBatch.push(this.finalizeFlameBoundsPass);
          dispatches += 1;
        } else {
          projectionBatch.push(this.clearFlameBoundsPass, this.reduceFlameBoundsPass, this.finalizeFlameBoundsPass);
          dispatches += 3;
        }
      }
      projectionBatch.push(this.advectFlamePass);
      dispatches += 1;
    }

    let emittedSampleWork = 0;
    let activeEmitterSlots = 0;
    if (controls.emissionEnabled) {
      for (const record of this.emitters.values()) {
        // Authored finite film uses the shared hot-stock mask, never the
        // historical surface atomics or whole-source volumetric seed.
        if (record.settings.floorFilmSource) continue;
        if (record.settings.woodVfxSource && (!this.interactiveMaterialsEnabled || !woodVfxHasEmission(record))) continue;
        if (record.envelope <= 0.0001) continue;
        // Always publish slot center/radius/activity so the volumetric seed in
        // resolve runs even when surface samples are zero or all miss the volume
        // (historic teapot failure: resolve was gated on surface work only).
        this.updateEmitterUniforms(record);
        activeEmitterSlots += 1;
        if(record.settings.directionalSource)continue;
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
    const resolveDispatched = emittedSampleWork > 0 || activeEmitterSlots > 0 || interactionPending || floorFilmPending;
    if (resolveDispatched) {
      let resolvePass=floorFilmPending
        ? (interactionPending ? this.floorFilmInteractionResolvePass : this.floorFilmResolvePass)
        : (interactionPending ? this.interactionResolvePass : this.resolveEmissionPass);
      if(directionalActive){
        if(floorFilmPending){
          const filmTexture=this.floorFilmEmissionTexture;
          if(!filmTexture)throw new Error('Texture de source au sol indisponible.');
          if(interactionPending){
            this.floorFilmInteractionDirectionalResolvePass ??= this.createFloorFilmResolvePass?.(filmTexture,this.interactionCapsuleStorage,this.uInteractionCapsuleCount,true);
            resolvePass=this.floorFilmInteractionDirectionalResolvePass;
          }else{
            this.floorFilmDirectionalResolvePass ??= this.createFloorFilmResolvePass?.(filmTexture,null,null,true);
            resolvePass=this.floorFilmDirectionalResolvePass;
          }
        }else if(interactionPending){
          this.interactionDirectionalResolvePass ??= this.createInteractionResolvePass?.(this.interactionCapsuleStorage,this.uInteractionCapsuleCount,true);
          resolvePass=this.interactionDirectionalResolvePass;
        }else resolvePass=this.resolveDirectionalEmissionPass;
        if(!resolvePass)throw new Error('Résolution de source directionnelle indisponible.');
      }
      emissionBatch.push(resolvePass);
      dispatches += 1;
    } else if (this.fuelReactionActive && this.combustFuelPass) {
      emissionBatch.push(this.combustFuelPass);
      dispatches += 1;
    } else if (this.commitAdvectedDyePass) {
      // Publish the advected B state back to readable A. Skipping this
      // transfer froze the last plume once all sources stopped.
      // Rollback: remove this branch (retains the historical idle freeze).
      emissionBatch.push(this.commitAdvectedDyePass);
      dispatches += 1;
    }
    if (this.flameOptions?.enabled && this.finalizeFlamePass) {
      // Outputs read max(transported, source) before lifetime depletion.
      const hasOutputs = this.flameOptions.smokePerSecond > 0 || this.flameOptions.heatStrengthPerSecond > 0;
      const fused = hasOutputs && this.flamePostEmissionFusionEnabled === true && this.flameOutputsFinalizePass;
      if (hasOutputs) {
        emissionBatch.push(fused ? this.flameOutputsFinalizePass : this.flameOutputsPass, this.commitAdvectedDyePass);
        dispatches += 2;
      }
      if (!fused) {
        emissionBatch.push(this.finalizeFlamePass);
        dispatches += 1;
      }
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
    if (this.flameOptions?.enabled && this.finalizeFlamePass) markFlameOpticalFieldReady(this);
    if (interactionPending) this.consumeInteractionCapsules();
    if (controls.embers > 0 || this.interactionParticlePool?.ambientCount) this.advanceAmbientEmbers(SIMULATION_STEP, controls);
    this.lastEmittedSampleWork = emittedSampleWork;
    this.lastActiveEmitterSlots = activeEmitterSlots;
    this.lastResolveDispatched = resolveDispatched;
    return dispatches;
  },
};

export function attachVolumeSimulationStepOps(ctor: VolumeRenderOpsCtor): void {
  Object.assign(ctor.prototype, volumeSimulationStepOps);
}
