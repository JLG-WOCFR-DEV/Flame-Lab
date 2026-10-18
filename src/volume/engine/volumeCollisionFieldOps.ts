/**
 * Collision field rebuild + static boundary diagnostics extracted from VolumeFireEngine.
 */
import * as THREE from 'three/webgpu';
import {
  createEmptySolidField,
  createEmptySolidGeometryField,
  MAX_SOLID_TRIANGLES,
} from '../solidVoxelizer';
import { createEmptySharedFaceApertureField } from '../sharedFaceApertures';
import { summarizeCollisionRebuildSamples } from '../../diagnostics/collisionBoundaryDiagnostics';
import {
  isOwnershipSmallCellMode,
  tryInvertMatrix4,
} from '../volumeEngineHelpers';
import {
  RIGID_COLLISION_MOTION_METHOD,
  clampRigidMotionVelocities,
  createRigidCollisionMotionFrame,
  createRigidCollisionPose,
} from '../rigidCollisionMotion';
import { buildSelectedSurfaceTriangleSoupAsync } from '../SurfaceEmitterSampler';
import { FLAME_LAB_VERSION } from '../../version';

import type {
  VolumeEngineCoreHost,
  VolumeEmitterRecord,
  VolumeRenderOpsCtor,
} from './volumeEngineHost';

export const volumeCollisionFieldOps = {
  async captureCollisionDiagnosticInput(this: VolumeEngineCoreHost) {
    this.assertAlive();
    if (this.snapshotPromise) await this.snapshotPromise;
    const captureWasAlreadyPaused = this.snapshotCaptureInProgress;
    this.snapshotCaptureInProgress = true;
    try {
      const selected = this.selectedEmitterId ? this.emitters.get(this.selectedEmitterId) : null;
      const smokeInspectionRegion = selected && !selected.worldBounds.isEmpty() ? {
        label: selected.catalog.name,
        minimum: selected.worldBounds.min.toArray(),
        maximum: selected.worldBounds.max.toArray(),
      } : undefined;
      const domainWorldMinimum = this.domainMinimum.toArray();
      await this.device.queue.onSubmittedWorkDone();
      this.assertAlive();
      const [velocity, dye, divergence] = await Promise.all([
        this.readNativeTexture3D(this.velocityA, 'collision-diagnostic-velocity'),
        this.readNativeTexture3D(this.dyeReadNode.value, 'collision-diagnostic-dye'),
        this.readNativeTexture3D(this.divergence, 'collision-diagnostic-divergence'),
      ]);
      this.assertAlive();
      return {
        velocity,
        dye,
        divergence,
        solidField: this.solidFieldData,
        solidGeometry: this.solidGeometryData,
        collisionGrid: [
          this.collisionGridX,
          this.collisionGridY,
          this.collisionGridZ,
        ],
        domainWorldSize: [
          this.volumeWorldSize.x,
          this.volumeWorldSize.y,
          this.volumeWorldSize.z,
        ],
        domainWorldMinimum,
        smokeInspectionRegion,
        capturedAtSimulationTime: this.simulationTime,
        collisionRevision: this.collisionRevision,
      };
    } finally {
      this.snapshotCaptureInProgress = captureWasAlreadyPaused;
      this.previousFrameTime = undefined;
      this.accumulator = 0;
    }
  },

  summarizeCollisionApertureThreshold(this: VolumeEngineCoreHost, minimumFluidFraction = 0.1) {
    this.assertAlive();
    const threshold = THREE.MathUtils.clamp(
      Number.isFinite(minimumFluidFraction) ? minimumFluidFraction : 0.1,
      0.02,
      0.5,
    );
    let smallFluidCellCount = 0;
    let partialFluidCellCount = 0;
    const field = this.solidFieldData;
    for (let offset = 3; offset < field.length; offset += 4) {
      const solidFraction = field[offset] / 255;
      const fluidFraction = 1 - solidFraction;
      if (fluidFraction > 0 && fluidFraction < 1) partialFluidCellCount += 1;
      if (fluidFraction > 0 && fluidFraction < threshold) smallFluidCellCount += 1;
    }
    return {
      minimumFluidFraction: threshold,
      smallFluidCellCount,
      partialFluidCellCount,
    };
  },

  assertStaticCollisionDiagnosticFrame(this: VolumeEngineCoreHost, label = 'Ce diagnostic collision') {
    if (
      this.controlsSnapshot?.collisionMotionMode === 'selected-rigid'
      || this.collisionMotionActive
    ) {
      throw new Error(
        `${label} exige temporairement le mode « Statique ». `
        + 'Revenez en mode statique, reconstruisez le champ collision puis relancez la mesure.',
      );
    }
  },

  async measureCollisionBoundaryDiagnostics(this: VolumeEngineCoreHost) {
    this.assertAlive();
    this.assertStaticCollisionDiagnosticFrame('La mesure de frontière collision');
    if (!this.controlsSnapshot?.collisionsEnabled) {
      throw new Error('Activez les collisions avant de mesurer la frontière.');
    }
    if (this.collisionStatus !== 'ready') {
      const ready = await this.rebuildCollisionField({ force: false });
      if (!ready || this.collisionStatus !== 'ready') {
        throw new Error('Le champ collision n’est pas prêt pour la mesure de frontière.');
      }
    }
    this.collisionDiagnostics.cancel('Nouvelle mesure de frontière collision.');
    const diagnosticInput = await this.captureCollisionDiagnosticInput();
    const boundary = await this.collisionDiagnostics.measure(diagnosticInput);
    this.assertAlive();
    return boundary;
  },

  async runCollisionValidationSuite(this: VolumeEngineCoreHost, {
    rebuildIterations = 10,
    coldCache = true,
  }: { rebuildIterations?: number; coldCache?: boolean } = {}) {
    this.assertAlive();
    this.assertStaticCollisionDiagnosticFrame('La campagne de validation collision');
    if (this.collisionValidationPromise) return this.collisionValidationPromise;
    const iterations = Math.max(1, Math.min(50, Math.round(rebuildIterations)));
    this.collisionValidationPromise = (async () => {
      if (!this.controlsSnapshot?.collisionsEnabled) {
        throw new Error('Activez les collisions avant de lancer la validation.');
      }
      this.snapshotCaptureInProgress = true;
      this.collisionDiagnostics.cancel('Nouvelle validation collision.');
      try {
        if (this.collisionStatus !== 'ready') {
          const initialBuild = await this.rebuildCollisionField({ force: false });
          if (!initialBuild || this.collisionStatus !== 'ready') {
            throw new Error('Le champ collision n’est pas prêt pour la validation.');
          }
        }

        const revisionStart = this.collisionRevision;
        if (coldCache) this.solidVoxelizer.clearCache();
        const samples = [];
        const rebuildStarted = performance.now();
        for (let index = 0; index < iterations; index += 1) {
          this.onStatus?.(`Validation collision · reconstruction ${index + 1}/${iterations}…`);
          const result = await this.rebuildCollisionField({ force: true });
          if (!result || this.collisionStatus !== 'ready') {
            throw new Error(`La reconstruction ${index + 1} n’a pas produit de champ prêt.`);
          }
          samples.push({
            index: index + 1,
            cacheHit: this.collisionCacheHit,
            totalMilliseconds: this.collisionBuildMilliseconds,
            extractionMilliseconds: this.collisionExtractionMilliseconds,
            hashMilliseconds: this.collisionHashMilliseconds,
            cacheRestoreMilliseconds: this.collisionCacheRestoreMilliseconds,
            voxelizationMilliseconds: this.collisionVoxelizationMilliseconds,
            uploadMilliseconds: this.collisionUploadMilliseconds,
            collisionRevision: this.collisionRevision,
            solidVoxelCount: this.collisionMetrics.solidVoxelCount,
            triangleCount: this.collisionMetrics.triangleCount,
            leakRisk: this.collisionMetrics.leakRisk,
          });
          await new Promise<void>((resolve) => {
            if (typeof requestAnimationFrame === 'function') {
              requestAnimationFrame(() => resolve());
            } else {
              setTimeout(resolve, 0);
            }
          });
        }
        const rebuildWarnings = [];
        const expectedMisses = coldCache ? 1 : 0;
        const observedMisses = samples.filter((sample) => !sample.cacheHit).length;
        if (observedMisses > expectedMisses) {
          rebuildWarnings.push(
            `${observedMisses} cache miss observé(s), ${expectedMisses} attendu(s) pour une géométrie stable.`,
          );
        }
        const rebuild = summarizeCollisionRebuildSamples({
          requestedIterations: iterations,
          coldCache,
          revisionStart,
          totalElapsedMilliseconds: performance.now() - rebuildStarted,
          samples,
          warnings: rebuildWarnings,
        });

        this.onStatus?.('Validation collision · lecture ponctuelle des champs GPU…');
        const diagnosticInput = await this.captureCollisionDiagnosticInput();
        const boundary = await this.collisionDiagnostics.measure(diagnosticInput);
        this.assertAlive();
        const report = {
          schemaVersion: 2,
          generatedAt: new Date().toISOString(),
          applicationVersion: FLAME_LAB_VERSION,
          quality: this.quality,
          collisionRevision: this.collisionRevision,
          boundary,
          rebuild,
          interpretation: {
            userTriggeredReadback: true,
            perFrameReadback: false,
            fluxIsSampledEstimate: true,
            interfaceIsSdfReconstruction: true,
            cutCellConservation: false,
            physicalCombustion: false,
          },
        };
        this.lastCollisionValidationReport = report;
        this.onStatus?.(
          `Validation collision terminée · flux entrant moyen ${boundary.meanInwardNormalVelocity.toExponential(2)} · `
          + `${rebuild.cacheHits}/${rebuild.completedIterations} cache hit(s).`,
        );
        return report;
      } finally {
        this.snapshotCaptureInProgress = false;
        this.previousFrameTime = undefined;
        this.accumulator = 0;
      }
    })().finally(() => {
      this.collisionValidationPromise = null;
    });
    return this.collisionValidationPromise;
  },

  getLastCollisionValidationReport(this: VolumeEngineCoreHost) {
    return this.lastCollisionValidationReport;
  },

  getEmitterRigidCollisionPose(this: VolumeEngineCoreHost, record: VolumeEmitterRecord) {
    if (!record?.root) return { pose: null, reason: 'Émetteur collision absent.' };
    record.root.updateMatrixWorld(true);
    record.root.matrixWorld.decompose(
      this.collisionMotionTemporaryPosition,
      this.collisionMotionTemporaryQuaternion,
      this.collisionMotionTemporaryScale,
    );
    this.updateEmitterSpatialMetadata(record);
    this.collisionMotionTemporaryCenter.copy(record.worldCenter);
    return createRigidCollisionPose({
      position: this.collisionMotionTemporaryPosition.toArray(),
      quaternion: this.collisionMotionTemporaryQuaternion.toArray(),
      scale: this.collisionMotionTemporaryScale.toArray(),
      center: this.collisionMotionTemporaryCenter.toArray(),
    });
  },

  resetCollisionMotionState(this: VolumeEngineCoreHost, reason: string | null = null) {
    this.rigidMotionDiagnosticGeneration += 1;
    this.rigidMotionDiagnostics?.cancel('Diagnostic de paroi mobile invalidé par une nouvelle pose de référence.');
    this.lastRigidMotionDiagnosticReport = null;
    this.collisionMotionReference = null;
    this.collisionMotionPreviousPose = null;
    this.collisionMotionActive = false;
    this.collisionMotionMethod = 'static-solid-field-v1';
    this.collisionMotionFallbackReason = reason;
    this.collisionMotionReferenceRevision = 0;
    this.collisionMotionLinearVelocity.set(0, 0, 0);
    this.collisionMotionAngularVelocity.set(0, 0, 0);
    this.collisionMotionLinearSpeed = 0;
    this.collisionMotionAngularSpeed = 0;
    this.collisionMotionLinearVelocityClamped = false;
    this.collisionMotionAngularVelocityClamped = false;
    if (this.uCollisionMotionEnabled) this.uCollisionMotionEnabled.value = 0;
    this.uCollisionCurrentToReference?.value?.identity?.();
    this.uCollisionReferenceToCurrent?.value?.identity?.();
    this.uCollisionWallLinearVelocity?.value?.set?.(0, 0, 0);
    this.uCollisionWallAngularVelocity?.value?.set?.(0, 0, 0);
    this.uCollisionWallCenter?.value?.set?.(0, 0, 0);
  },

  captureCollisionMotionReference(this: VolumeEngineCoreHost) {
    this.resetCollisionMotionState(null);
    const controls = this.controlsSnapshot;
    if (controls.collisionMotionMode !== 'selected-rigid') return false;
    if (controls.collisionSourceMode !== 'selected-emitter') {
      this.collisionMotionFallbackReason = 'Le solide mobile exige « Émetteur sélectionné seulement ».';
      return false;
    }
    const record = this.selectedEmitterId ? this.emitters.get(this.selectedEmitterId) : null;
    if (!record) {
      this.collisionMotionFallbackReason = 'Aucun émetteur sélectionné pour le solide mobile.';
      return false;
    }
    const { pose, reason } = this.getEmitterRigidCollisionPose(record);
    if (!pose) {
      this.collisionMotionFallbackReason = reason;
      return false;
    }
    const matrixWorld = record.root.matrixWorld.clone();
    const inverseResult = tryInvertMatrix4(matrixWorld);
    if (!inverseResult.matrix) {
      this.collisionMotionFallbackReason = inverseResult.reason
        ?? 'La matrice monde de référence n’est pas inversible.';
      return false;
    }
    this.collisionMotionReference = {
      emitterId: record.id,
      pose,
      matrixWorld,
      inverseMatrixWorld: inverseResult.matrix.clone(),
      collisionRevision: this.collisionRevision,
    };
    this.collisionMotionPreviousPose = pose;
    this.collisionMotionReferenceRevision = this.collisionRevision;
    this.collisionMotionCurrentToReference.identity();
    this.collisionMotionReferenceToCurrent.identity();
    this.uCollisionCurrentToReference.value.copy(this.collisionMotionCurrentToReference);
    this.uCollisionReferenceToCurrent.value.copy(this.collisionMotionReferenceToCurrent);
    this.uCollisionWallCenter.value.fromArray(pose.center);
    this.collisionMotionMethod = RIGID_COLLISION_MOTION_METHOD;
    this.collisionMotionFallbackReason = null;
    this.updateCollisionMotionUniforms(0, { commitPose: true });
    return true;
  },

  updateCollisionMotionUniforms(this: VolumeEngineCoreHost, deltaSeconds = 0, { commitPose = false }: { commitPose?: boolean } = {}) {
    const controls = this.controlsSnapshot;
    this.uCollisionWallCoupling.value = THREE.MathUtils.clamp(
      controls.collisionWallCoupling,
      0,
      1,
    );
    const requested = controls.collisionMotionMode === 'selected-rigid';
    const reference = this.collisionMotionReference;
    const record = this.selectedEmitterId ? this.emitters.get(this.selectedEmitterId) : null;
    if (
      !requested
      || !controls.collisionsEnabled
      || this.collisionStatus !== 'ready'
      || controls.collisionSourceMode !== 'selected-emitter'
      || !reference
      || !record
      || reference.emitterId !== record.id
    ) {
      this.collisionMotionActive = false;
      this.uCollisionMotionEnabled.value = 0;
      this.uCollisionWallLinearVelocity.value.set(0, 0, 0);
      this.uCollisionWallAngularVelocity.value.set(0, 0, 0);
      if (requested && !this.collisionMotionFallbackReason) {
        this.collisionMotionFallbackReason = controls.collisionSourceMode !== 'selected-emitter'
          ? 'Le solide mobile exige une source collision limitée à l’émetteur sélectionné.'
          : 'Le champ mobile doit être reconstruit à la pose de référence courante.';
      }
      return false;
    }

    const current = this.getEmitterRigidCollisionPose(record);
    if (!current.pose) {
      const reason = current.reason ?? 'La pose courante n’est pas compatible avec le warp rigide.';
      this.resetCollisionMotionState(reason);
      if (this.collisionStatus === 'ready') this.markCollisionDirty(reason, 40);
      return false;
    }
    const scaleError = Math.abs(current.pose.uniformScale - reference.pose.uniformScale)
      / Math.max(reference.pose.uniformScale, 1e-6);
    if (scaleError > 1e-4) {
      const reason = 'Une modification d’échelle exige une nouvelle voxelisation.';
      this.resetCollisionMotionState(reason);
      if (this.collisionStatus === 'ready') this.markCollisionDirty(reason, 40);
      return false;
    }

    this.collisionMotionCurrentMatrix.copy(record.root.matrixWorld);
    const currentInverse = tryInvertMatrix4(
      this.collisionMotionCurrentMatrix,
      this.collisionMotionCurrentInverse,
    );
    if (!currentInverse.matrix) {
      const reason = currentInverse.reason
        ?? 'La matrice monde courante n’est pas inversible.';
      this.resetCollisionMotionState(reason);
      if (this.collisionStatus === 'ready') this.markCollisionDirty(reason, 40);
      return false;
    }
    this.collisionMotionCurrentToReference
      .multiplyMatrices(reference.matrixWorld, this.collisionMotionCurrentInverse);
    this.collisionMotionReferenceToCurrent
      .multiplyMatrices(this.collisionMotionCurrentMatrix, reference.inverseMatrixWorld);

    const limits = {
      maximumLinearSpeed: controls.collisionMaximumLinearSpeed,
      maximumAngularSpeed: controls.collisionMaximumAngularSpeed,
    };
    // Scripted trajectories publish analytic wall velocity (same as the
    // prescribed sample). Finite-difference pose deltas lag by one substep and
    // were the dominant speed-tracking error in browser campaigns.
    const scriptedSample = this.scriptedRigidMotion?.lastSample;
    const useAnalyticScriptedVelocity = Boolean(
      scriptedSample
      && this.scriptedRigidMotion?.emitterId === record.id
      && Number.isFinite(deltaSeconds)
      && deltaSeconds > 1e-9,
    );
    let frameValid = true;
    let frameReason = null;
    if (useAnalyticScriptedVelocity) {
      const clamped = clampRigidMotionVelocities({
        linearVelocity: scriptedSample.linearVelocity,
        angularVelocity: scriptedSample.angularVelocity,
        limits,
      });
      this.collisionMotionLinearVelocity.fromArray(clamped.linearVelocity);
      this.collisionMotionAngularVelocity.fromArray(clamped.angularVelocity);
      this.collisionMotionLinearSpeed = clamped.linearSpeed;
      this.collisionMotionAngularSpeed = clamped.angularSpeed;
      this.collisionMotionLinearVelocityClamped = clamped.linearVelocityClamped;
      this.collisionMotionAngularVelocityClamped = clamped.angularVelocityClamped;
    } else {
      const frame = createRigidCollisionMotionFrame({
        previousPose: this.collisionMotionPreviousPose,
        currentPose: current.pose,
        deltaSeconds,
        limits,
      });
      frameValid = frame.valid;
      frameReason = frame.reason;
      this.collisionMotionLinearVelocity.fromArray(frame.linearVelocity);
      this.collisionMotionAngularVelocity.fromArray(frame.angularVelocity);
      this.collisionMotionLinearSpeed = frame.linearSpeed;
      this.collisionMotionAngularSpeed = frame.angularSpeed;
      this.collisionMotionLinearVelocityClamped = frame.linearVelocityClamped;
      this.collisionMotionAngularVelocityClamped = frame.angularVelocityClamped;
    }
    if (commitPose || deltaSeconds > 1e-9) {
      this.collisionMotionPreviousPose = current.pose;
    }
    this.collisionMotionActive = frameValid;
    this.collisionMotionMethod = RIGID_COLLISION_MOTION_METHOD;
    this.collisionMotionFallbackReason = frameValid ? null : frameReason;

    this.uCollisionCurrentToReference.value.copy(this.collisionMotionCurrentToReference);
    this.uCollisionReferenceToCurrent.value.copy(this.collisionMotionReferenceToCurrent);
    this.uCollisionWallLinearVelocity.value.copy(this.collisionMotionLinearVelocity);
    this.uCollisionWallAngularVelocity.value.copy(this.collisionMotionAngularVelocity);
    this.uCollisionWallCenter.value.fromArray(current.pose.center);
    this.uCollisionMotionEnabled.value = frameValid ? 1 : 0;
    return frameValid;
  },

  syncCollisionUniform(this: VolumeEngineCoreHost) {
    if (!this.uCollisionsEnabled) return;
    const enabled = Boolean(this.controlsSnapshot?.collisionsEnabled)
      && this.collisionStatus === 'ready';
    this.uCollisionsEnabled.value = enabled ? 1 : 0;
  },

  resetSolidField(this: VolumeEngineCoreHost, status = 'disabled') {
    if (this.collisionBuildTimer !== null) {
      clearTimeout(this.collisionBuildTimer);
      this.collisionBuildTimer = null;
    }
    this.collisionBuildGeneration += 1;
    this.collisionExtractionAbortController?.abort();
    this.collisionExtractionAbortController = null;
    this.solidVoxelizer?.cancel('Champ solide réinitialisé.');
    this.geometricFaceFractions?.cancel('Référence géométrique invalidée par le reset collision.');
    this.smallCellStudy?.cancel('Étude petites cellules invalidée par le reset collision.');
    this.geometricApertureReferencePromise = null;
    this.lastGeometricApertureReferenceReport = null;
    this.smallCellStudyPromise = null;
    this.lastSmallCellStudyReport = null;
    this.smallCellGpuRhsDiagnosticGeneration += 1;
    this.lastSmallCellGpuRhsDiagnosticReport = null;
    this.pressureConvergenceDiagnosticGeneration += 1;
    this.lastPressureConvergenceDiagnosticReport = null;
    this.rigidMotionDiagnosticGeneration += 1;
    this.rigidMotionDiagnostics?.cancel('Diagnostic de paroi mobile invalidé par une géométrie collision plus récente.');
    this.lastRigidMotionDiagnosticReport = null;
    this.lastCollisionTriangleSoup = null;
    this.collisionBuildPromise = null;
    this.resetCollisionMotionState(status === 'disabled' ? null : 'Champ collision réinitialisé.');
    this.collisionStatus = status;
    this.collisionBuildKey = '';
    this.collisionBuildMilliseconds = 0;
    this.collisionExtractionMilliseconds = 0;
    this.collisionHashMilliseconds = 0;
    this.collisionCacheRestoreMilliseconds = 0;
    this.collisionVoxelizationMilliseconds = 0;
    this.collisionUploadMilliseconds = 0;
    this.collisionCacheHit = false;
    this.collisionCacheKey = '';
    this.collisionCacheStats = this.solidVoxelizer?.getCacheStats?.() ?? this.collisionCacheStats;
    this.collisionSourceEmitterCount = 0;
    this.collisionSourcePrimitiveCount = 0;
    this.collisionMetrics = {
      triangleCount: 0,
      candidateTests: 0,
      surfaceVoxelCount: 0,
      interiorVoxelCount: 0,
      solidVoxelCount: 0,
      exteriorVoxelCount: this.collisionVoxelCount,
      boundaryVoxelCount: 0,
      boundaryContactVoxelCount: 0,
      fillApplied: false,
      likelyOpenMesh: false,
      leakRisk: 'none',
      closingIterations: 0,
      closingChangedVoxelCount: 0,
      sourceSolidComponentCount: 0,
      solidComponentCount: 0,
      surfaceComponentCount: 0,
      interiorComponentCount: 0,
      largestSolidComponentVoxelCount: 0,
      removedComponentCount: 0,
      removedVoxelCount: 0,
      isolatedSurfaceVoxelCount: 0,
      minimumComponentVoxels: 0,
      distanceMethod: 'euclidean-separable-edt',
      minimumCellSize: Math.min(
        this.volumeWorldSize.x / this.collisionGridX,
        this.volumeWorldSize.y / this.collisionGridY,
        this.volumeWorldSize.z / this.collisionGridZ,
      ),
      distanceBandWorld: 0,
      interfaceHalfDiagonal: 0,
      normalVoxelCount: 0,
      faceApertureRequestedMode: 'sdf',
      faceApertureMode: 'sdf',
      faceApertureMethod: 'sdf-shared-positive-faces-rgba8',
      faceApertureFallbackApplied: false,
      faceApertureFallbackReason: null,
      faceApertureSupersample: 1,
      faceApertureCandidateTests: 0,
      faceApertureVoxelCount: this.collisionVoxelCount,
      faceApertureSymmetryMismatchCount: 0,
      geometricCellVolumeMethod: 'sdf-interface-linear-v1',
      geometricCellVolumeReliable: false,
      geometricCellVolumeTriangleCellTests: 0,
      geometricCellVolumePartialCellCount: 0,
      geometricCellVolumeInconsistentCellCount: 0,
      geometricCellVolumeClampedCellCount: 0,
      geometricCellVolumeMeanAxisSpread: 0,
      geometricCellVolumeMaximumAxisSpread: 0,
      geometricCellVolumeRelativeError: null,
      geometricCellVolumeOrientationFlipped: false,
      geometricFaceFractionMethod: 'sdf-face-center-v1',
      geometricFacePolygonBooleanMethod: 'none',
      geometricFaceBooleanSegmentPairTests: 0,
      geometricFaceCoplanarOverlapFaceCount: 0,
      geometricFaceCoplanarUnionAreaSaved: 0,
      geometricFaceContourCoplanarOverlapArea: 0,
      geometricFaceLegacyDifferenceFaceCount: 0,
      geometricFaceLegacyMaximumDifference: 0,
      geometricPackedConsistencyMethod: 'none',
      geometricPackedConsistencyReliable: false,
      geometricPackedFaceMaximumError: 0,
      geometricPackedFluidMaximumError: 0,
      geometricPackedPressureOracleExecuted: false,
      geometricPackedPressureOracleCellCount: 0,
      geometricPackedPressureOracleMaximumCells: 0,
      geometricPackedPressureResidualL2: 0,
      geometricPackedPressureResidualLInf: 0,
      geometricPackedNegativeBoundaryMismatchCount: 0,
      coarseFluidVolumeFractionMean: 1,
      faceSampleCount: 0,
      fullyOpenFaceCount: 0,
      partiallyOpenFaceCount: 0,
      fullyClosedFaceCount: 0,
      meanFaceOpenFraction: 1,
      minimumNonZeroFaceOpenFraction: 1,
      maximumPartialFaceOpenFraction: 0,
      smallFluidCellCount: 0,
      apertureMinimumFluidFraction: 0.1,
      warnings: [],
    };
    if (this.solidField) {
      this.solidFieldData = createEmptySolidField([
        this.collisionGridX,
        this.collisionGridY,
        this.collisionGridZ,
      ]);
      this.solidField.image.data = this.solidFieldData;
      this.solidField.needsUpdate = true;
      this.solidGeometryData = createEmptySolidGeometryField([
        this.collisionGridX,
        this.collisionGridY,
        this.collisionGridZ,
      ]);
      if (this.solidGeometryField) {
        this.solidGeometryField.image.data = this.solidGeometryData;
        this.solidGeometryField.needsUpdate = true;
      }
      this.solidApertureData = createEmptySharedFaceApertureField([
        this.collisionGridX,
        this.collisionGridY,
        this.collisionGridZ,
      ]);
      if (this.solidApertureField) {
        this.solidApertureField.image.data = this.solidApertureData;
        this.solidApertureField.needsUpdate = true;
      }
      this.collisionRevision += 1;
      this.domainPressureDirty = true;
    }
    this.syncCollisionUniform();
  },

  getCollisionBuildKey(this: VolumeEngineCoreHost) {
    const controls = this.controlsSnapshot;
    const parts = [
      this.domainMetricKey,
      controls.collisionSourceMode,
      controls.collisionFillMode,
      Math.round(controls.collisionShellThickness),
      Math.round(controls.collisionClosingIterations),
      Math.round(controls.collisionMinimumComponentVoxels),
      Math.round(controls.collisionDistanceBand),
      controls.collisionFaceApertureMode,
      Math.round(controls.collisionFaceApertureSupersample),
      controls.collisionMotionMode,
      `${this.collisionGridX}x${this.collisionGridY}x${this.collisionGridZ}`,
      `selected:${controls.collisionSourceMode === 'selected-emitter' ? this.selectedEmitterId ?? 'none' : 'n/a'}`,
    ];
    // selected-rigid warps a fixed reference field: signature must ignore pose
    // translation/rotation and keep only scale + mesh identity. Otherwise a
    // rebuild triggered while the object is mid-motion would thrash the cache
    // and bake a non-reference pose into the solid field.
    const rigidReferenceKey = controls.collisionMotionMode === 'selected-rigid'
      && controls.collisionSourceMode === 'selected-emitter';
    const sourceEmitterIds = controls.collisionSourceMode === 'selected-emitter'
      ? (this.selectedEmitterId ? [this.selectedEmitterId] : [])
      : this.emitterOrder;
    for (const id of sourceEmitterIds) {
      const record = this.emitters.get(id);
      if (!record) continue;
      record.root.updateMatrixWorld(true);
      const selectedSet = new Set(record.selectedPrimitiveIds);
      const relevantPrimitives = controls.collisionSourceMode === 'combustible'
        ? record.catalog.primitives.filter((primitive) => selectedSet.has(primitive.info.id))
        : record.catalog.primitives;
      const primitiveKey = relevantPrimitives
        .map((primitive) => `${primitive.info.id}:${Math.floor(primitive.count / 3)}`)
        .join(',');
      if (rigidReferenceKey) {
        const { pose } = this.getEmitterRigidCollisionPose(record);
        const scale = pose && Number.isFinite(pose.uniformScale)
          ? pose.uniformScale.toFixed(6)
          : 'nan';
        // Prefer the captured reference scale when available (pose may drift).
        const referenceScale = this.collisionMotionReference?.pose?.uniformScale;
        const scaleKey = Number.isFinite(referenceScale)
          ? Number(referenceScale).toFixed(6)
          : scale;
        parts.push(`${record.id}|rigid-ref-scale:${scaleKey}|${primitiveKey}`);
      } else {
        const matrix = record.root.matrixWorld.elements
          .map((value) => Number.isFinite(value) ? value.toFixed(6) : 'nan')
          .join(',');
        parts.push(`${record.id}|${matrix}|${primitiveKey}`);
      }
    }
    return parts.join('||');
  },

  /**
   * Agent-facing collision cache + rigid reference status (no GPU readback).
   */
  getCollisionCacheStatus(this: VolumeEngineCoreHost) {
    const stats = this.solidVoxelizer?.getCacheStats?.() ?? this.collisionCacheStats ?? null;
    return {
      method: 'collision-cache-status-v1',
      collisionStatus: this.collisionStatus,
      collisionRevision: this.collisionRevision,
      cacheKey: this.collisionCacheKey || null,
      cacheHit: Boolean(this.collisionCacheHit),
      cacheRestoreMilliseconds: this.collisionCacheRestoreMilliseconds,
      buildMilliseconds: this.collisionBuildMilliseconds,
      cacheStats: stats,
      cacheBudgetMiB: this.collisionCacheBudgetMiB,
      buildSignature: this.collisionBuildKey || null,
      rigid: {
        requested: this.controlsSnapshot?.collisionMotionMode === 'selected-rigid',
        active: Boolean(this.collisionMotionActive),
        method: this.collisionMotionMethod,
        referenceRevision: this.collisionMotionReferenceRevision,
        referenceEmitterId: this.collisionMotionReference?.emitterId ?? null,
        fallbackReason: this.collisionMotionFallbackReason,
        signatureIgnoresRigidPose: this.controlsSnapshot?.collisionMotionMode === 'selected-rigid'
          && this.controlsSnapshot?.collisionSourceMode === 'selected-emitter',
      },
    };
  },

  /**
   * Force rebuild of the solid field and, in selected-rigid mode, recapture the
   * reference pose at the current transform (e.g. after uniform scale change).
   */
  async rebuildCollisionForRigidReference(this: VolumeEngineCoreHost, { reason = 'agent rebuild' }: { reason?: string } = {}) {
    this.assertAlive();
    if (!this.controlsSnapshot?.collisionsEnabled) {
      throw new Error('Activez les collisions avant un rebuild collision.');
    }
    this.collisionDirtyReason = reason;
    const metrics = await this.rebuildCollisionField({ force: true });
    if (!metrics) {
      throw new Error('Rebuild collision échoué ou annulé.');
    }
    let referenceCaptured = false;
    if (this.controlsSnapshot.collisionMotionMode === 'selected-rigid') {
      referenceCaptured = this.captureCollisionMotionReference();
    }
    return {
      method: 'rigid-reference-collision-rebuild-v1',
      reason,
      metrics,
      cache: this.getCollisionCacheStatus(),
      referenceCaptured,
    };
  },

  async buildCollisionTriangleSoup(this: VolumeEngineCoreHost, signal?: AbortSignal) {
    const chunks = [];
    const warnings = [];
    let triangleCount = 0;
    let skippedDegenerateTriangles = 0;
    let sourceEmitterCount = 0;
    let sourcePrimitiveCount = 0;
    const extractionStarted = performance.now();
    const sourceMode = this.controlsSnapshot.collisionSourceMode ?? 'all';
    const selectedRecord = this.selectedEmitterId
      ? this.emitters.get(this.selectedEmitterId)
      : null;

    for (const id of this.emitterOrder) {
      if (signal?.aborted) throw new DOMException('Extraction collision annulée.', 'AbortError');
      const record = this.emitters.get(id);
      if (!record) continue;
      if (sourceMode === 'selected-emitter' && record !== selectedRecord) continue;

      record.root.updateMatrixWorld(true);
      const supportedIds = record.catalog.primitives.map((primitive) => primitive.info.id);
      const supportedIdSet = new Set(supportedIds);
      const primitiveIds = sourceMode === 'combustible'
        ? record.selectedPrimitiveIds.filter((primitiveId) => supportedIdSet.has(primitiveId))
        : supportedIds;
      if (primitiveIds.length === 0) continue;

      const remaining = MAX_SOLID_TRIANGLES - triangleCount;
      if (remaining <= 0) {
        throw new Error(
          `La scène dépasse la limite de ${MAX_SOLID_TRIANGLES.toLocaleString('fr-FR')} triangles pour la voxelisation CPU.`,
        );
      }

      const soup = await buildSelectedSurfaceTriangleSoupAsync(
        record.catalog,
        primitiveIds,
        record.root.matrixWorld,
        remaining,
        {
          signal,
          yieldEveryTriangles: 4_096,
          onProgress: (completed, total) => {
            if (total <= 0) return;
            const ratio = Math.round(completed / total * 100);
            this.onStatus?.(`Extraction collision · ${record.catalog?.name ?? id} · ${ratio}%`);
          },
        },
      );
      if (soup.triangleCount > 0) {
        chunks.push(soup.positions);
        sourceEmitterCount += 1;
        sourcePrimitiveCount += soup.selectedPrimitiveIds.length;
      }
      triangleCount += soup.triangleCount;
      skippedDegenerateTriangles += soup.skippedDegenerateTriangles;
    }

    if (sourceMode === 'selected-emitter' && !selectedRecord) {
      warnings.push('Aucun émetteur sélectionné : le champ collision est vide.');
    }
    if (sourceMode === 'combustible' && triangleCount === 0) {
      warnings.push('Aucune surface combustible sélectionnée pour la collision.');
    }

    const triangles = new Float32Array(triangleCount * 9);
    let offset = 0;
    for (const chunk of chunks) {
      triangles.set(chunk, offset);
      offset += chunk.length;
    }
    return {
      triangles,
      triangleCount,
      skippedDegenerateTriangles,
      sourceEmitterCount,
      sourcePrimitiveCount,
      warnings,
      extractionMilliseconds: performance.now() - extractionStarted,
    };
  },

  markCollisionDirty(this: VolumeEngineCoreHost, reason = 'géométrie modifiée', delay = 120) {
    if (this.disposed) return;
    this.collisionDirtyReason = reason;
    if (!this.controlsSnapshot?.collisionsEnabled) {
      if (this.collisionStatus !== 'disabled' || this.collisionMetrics.solidVoxelCount > 0) {
        this.resetSolidField('disabled');
      } else {
        this.syncCollisionUniform();
      }
      return;
    }

    if (this.collisionBuildTimer !== null) {
      clearTimeout(this.collisionBuildTimer);
      this.collisionBuildTimer = null;
    }
    this.collisionBuildGeneration += 1;
    this.collisionExtractionAbortController?.abort();
    this.collisionExtractionAbortController = null;
    this.solidVoxelizer?.cancel('Voxelisation remplacée par une géométrie plus récente.');
    this.geometricFaceFractions?.cancel('Référence géométrique invalidée par une géométrie plus récente.');
    this.smallCellStudy?.cancel('Étude petites cellules invalidée par une géométrie plus récente.');
    this.geometricApertureReferencePromise = null;
    this.lastGeometricApertureReferenceReport = null;
    this.smallCellStudyPromise = null;
    this.lastSmallCellStudyReport = null;
    this.smallCellGpuRhsDiagnosticGeneration += 1;
    this.lastSmallCellGpuRhsDiagnosticReport = null;
    this.pressureConvergenceDiagnosticGeneration += 1;
    this.lastPressureConvergenceDiagnosticReport = null;
    this.rigidMotionDiagnosticGeneration += 1;
    this.rigidMotionDiagnostics?.cancel('Diagnostic de paroi mobile invalidé par une géométrie collision plus récente.');
    this.lastRigidMotionDiagnosticReport = null;
    this.lastCollisionTriangleSoup = null;
    this.collisionStatus = 'dirty';
    this.syncCollisionUniform();
    this.collisionBuildTimer = setTimeout(() => {
      this.collisionBuildTimer = null;
      void this.rebuildCollisionField();
    }, Math.max(0, delay));
  },

  async rebuildCollisionField(this: VolumeEngineCoreHost, { force = false }: { force?: boolean } = {}) {
    if (this.disposed || !this.controlsSnapshot?.collisionsEnabled) return null;
    const buildKey = this.getCollisionBuildKey();
    if (!force && buildKey === this.collisionBuildKey && this.collisionStatus === 'ready') {
      this.syncCollisionUniform();
      return this.collisionMetrics;
    }

    if (this.collisionBuildTimer !== null) {
      clearTimeout(this.collisionBuildTimer);
      this.collisionBuildTimer = null;
    }
    this.collisionExtractionAbortController?.abort();
    const extractionAbortController = new AbortController();
    this.collisionExtractionAbortController = extractionAbortController;
    this.solidVoxelizer.cancel('Nouvelle reconstruction du champ solide.');
    this.geometricFaceFractions?.cancel('Référence géométrique invalidée par une reconstruction collision.');
    this.smallCellStudy?.cancel('Étude petites cellules invalidée par une reconstruction collision.');
    this.geometricApertureReferencePromise = null;
    this.lastGeometricApertureReferenceReport = null;
    this.smallCellStudyPromise = null;
    this.lastSmallCellStudyReport = null;
    this.smallCellGpuRhsDiagnosticGeneration += 1;
    this.lastSmallCellGpuRhsDiagnosticReport = null;
    this.pressureConvergenceDiagnosticGeneration += 1;
    this.lastPressureConvergenceDiagnosticReport = null;
    this.rigidMotionDiagnosticGeneration += 1;
    this.rigidMotionDiagnostics?.cancel('Diagnostic de paroi mobile invalidé par une géométrie collision plus récente.');
    this.lastRigidMotionDiagnosticReport = null;
    this.lastCollisionTriangleSoup = null;
    const generation = ++this.collisionBuildGeneration;
    this.collisionStatus = 'building';
    this.syncCollisionUniform();
    this.onStatus?.(`Voxelisation des solides · ${this.collisionDirtyReason}…`);

    const started = performance.now();
    try {
      const soup = await this.buildCollisionTriangleSoup(extractionAbortController.signal);
      if (this.disposed || generation !== this.collisionBuildGeneration) return null;
      this.collisionExtractionMilliseconds = soup.extractionMilliseconds;
      this.collisionSourceEmitterCount = soup.sourceEmitterCount;
      this.collisionSourcePrimitiveCount = soup.sourcePrimitiveCount;

      const request = {
        triangles: soup.triangles,
        dimensions: [
          this.collisionGridX,
          this.collisionGridY,
          this.collisionGridZ,
        ],
        worldMinimum: [
          this.domainMinimum.x,
          this.domainMinimum.y,
          this.domainMinimum.z,
        ],
        worldMaximum: [
          this.domainMaximum.x,
          this.domainMaximum.y,
          this.domainMaximum.z,
        ],
        fillMode: this.controlsSnapshot.collisionFillMode,
        shellThickness: this.controlsSnapshot.collisionShellThickness,
        closingIterations: this.controlsSnapshot.collisionClosingIterations,
        minimumComponentVoxels: this.controlsSnapshot.collisionMinimumComponentVoxels,
        distanceBand: this.controlsSnapshot.collisionDistanceBand,
        faceApertureMode: this.controlsSnapshot.collisionFaceApertureMode,
        faceApertureSupersample: this.controlsSnapshot.collisionFaceApertureSupersample,
      };
      const pending = this.solidVoxelizer.voxelize(request);
      this.collisionBuildPromise = pending;
      const result = await pending;
      if (this.disposed || generation !== this.collisionBuildGeneration) return null;

      const warnings = [...soup.warnings, ...result.metrics.warnings];
      if (soup.skippedDegenerateTriangles > 0) {
        warnings.push(
          `${soup.skippedDegenerateTriangles.toLocaleString('fr-FR')} triangle(s) dégénéré(s) ignoré(s).`,
        );
      }

      const uploadStarted = performance.now();
      this.solidFieldData = result.packedField;
      this.solidField.image.data = this.solidFieldData;
      this.solidField.needsUpdate = true;
      this.solidGeometryData = result.packedGeometry;
      this.solidGeometryField.image.data = this.solidGeometryData;
      this.solidGeometryField.needsUpdate = true;
      this.solidApertureData = result.packedApertures;
      this.solidApertureField.image.data = this.solidApertureData;
      this.solidApertureField.needsUpdate = true;
      this.collisionUploadMilliseconds = performance.now() - uploadStarted;

      this.collisionMetrics = { ...result.metrics, warnings };
      this.lastCollisionTriangleSoup = soup.triangles;
      this.uCollisionMinimumCellSize.value = result.metrics.minimumCellSize;
      this.uCollisionDistanceBandWorld.value = result.metrics.distanceBandWorld;
      this.collisionHashMilliseconds = result.hashMilliseconds;
      this.collisionCacheRestoreMilliseconds = result.cacheRestoreMilliseconds;
      this.collisionVoxelizationMilliseconds = result.buildMilliseconds;
      this.collisionCacheHit = result.cacheHit;
      this.collisionCacheKey = result.cacheKey;
      this.collisionCacheStats = result.cacheStats;
      this.collisionBuildMilliseconds = performance.now() - started;
      this.collisionRevision += 1;
      this.collisionStatus = 'ready';
      if (this.controlsSnapshot.collisionMotionMode === 'selected-rigid') {
        this.captureCollisionMotionReference();
      } else {
        this.resetCollisionMotionState(null);
      }
      this.collisionBuildKey = buildKey;
      this.collisionBuildPromise = null;
      this.domainPressureDirty = true;
      this.syncCollisionUniform();
      // Ownership CSR is collision-revision bound; rebuild only when mode is opt-in.
      if (isOwnershipSmallCellMode(this.controlsSnapshot?.collisionSmallCellStabilization)) {
        this.rebuildOwnershipCsrGpuBuffers({ force: true });
      } else {
        this.clearOwnershipCsrGpuBuffers({ deactivate: true });
      }
      this.onStatus?.(
        `${result.cacheHit ? 'Collisions restaurées du cache' : 'Collisions prêtes'} · `
        + `${this.collisionMetrics.solidVoxelCount.toLocaleString('fr-FR')} voxels solides · `
        + `${this.collisionMetrics.triangleCount.toLocaleString('fr-FR')} triangles`,
      );
      return this.collisionMetrics;
    } catch (error) {
      if (this.disposed || generation !== this.collisionBuildGeneration) return null;
      if (error instanceof DOMException && error.name === 'AbortError') return null;
      if (error instanceof Error && error.name === 'AbortError') return null;
      const message = error instanceof Error ? error.message : String(error);
      this.collisionStatus = 'error';
      this.collisionBuildPromise = null;
      this.collisionBuildMilliseconds = performance.now() - started;
      this.collisionMetrics = {
        ...this.collisionMetrics,
        warnings: [message],
      };
      this.syncCollisionUniform();
      this.onStatus?.(`Collision désactivée : ${message}`);
      return null;
    } finally {
      if (this.collisionExtractionAbortController === extractionAbortController) {
        this.collisionExtractionAbortController = null;
      }
    }
  },
};

export function attachVolumeCollisionFieldOps(ctor: VolumeRenderOpsCtor) {
  Object.assign(ctor.prototype, volumeCollisionFieldOps);
}
