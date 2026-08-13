/**
 * User-triggered diagnostics and scripted rigid campaigns extracted from VolumeFireEngine.
 */
import * as THREE from 'three/webgpu';
import {
  buildRuntimeApertureGeometry,
  packRuntimeGeometryToSharedFaceRgba8,
} from '../runtimeApertureSampling';
import type { VolumeSmallCellStudyReport } from '../smallCellStateRedistribution';
// smallCellGpuRhsDiagnostics, smallCellOwnershipRhsDiagnostics and
// pressureConvergenceDiagnostics are loaded via dynamic import inside the
// user-triggered async diagnostics below: they are CPU oracles never needed
// by the per-frame loop, and a static import kept them in the main viewport
// chunk. geometricFaceFractions stays static: GeometricFaceFractionClient and
// the cut-cell modules already import it statically, a dynamic import would
// not move it out of the chunk.
import {
  buildSdfFaceFractionFieldFromPackedSolid,
  buildSharedFaceFractionFieldFromPackedApertures,
  compareGeometricAndCandidateFaceFractions,
  compareGeometricAndSdfFaceFractions,
} from '../geometricFaceFractions';
import {
  createRigidMotionSamplePhases,
  evaluateRigidMotionTrajectory,
  sanitizeRigidMotionTrajectoryOptions,
} from '../rigidMotionTrajectory';
import {
  createRigidMotionCampaignSample,
  rigidMotionCampaignHasUsableMotion,
  sanitizeRigidMotionCampaignOptions,
} from '../rigidMotionValidationCampaign';
import {
  evenPressureIterations,
} from '../volumeEngineHelpers';
import { FLAME_LAB_VERSION } from '../../version';
import type { VolumeSmallCellGpuRhsDiagnosticReport } from '../smallCellGpuRhsDiagnostics';
import type { VolumePressureConvergenceDiagnosticReport } from '../pressureConvergenceDiagnostics';

import type {
  VolumeEngineCoreHost,
  VolumeEmitterRecord,
  VolumeRenderOpsCtor,
} from './volumeEngineHost';

export const volumeDiagnosticOps = {
  async captureRigidMotionDiagnosticInput(this: VolumeEngineCoreHost) {
    this.assertAlive();
    if (this.snapshotPromise) await this.snapshotPromise;
    const controls = this.controlsSnapshot;
    if (!controls?.collisionsEnabled) {
      throw new Error('Activez les collisions avant de mesurer la paroi mobile.');
    }
    if (controls.collisionMotionMode !== 'selected-rigid') {
      throw new Error('Le diagnostic relatif exige le mode « Rigide sélectionné » actif.');
    }
    if (controls.collisionSourceMode !== 'selected-emitter') {
      throw new Error('Le diagnostic relatif exige une source collision limitée à l’émetteur sélectionné.');
    }
    if (this.collisionStatus !== 'ready' || !this.collisionMotionActive) {
      throw new Error('Le champ collision rigide mobile n’est pas prêt ou n’est plus actif.');
    }
    const reference = this.collisionMotionReference;
    const emitterId = reference?.emitterId ?? null;
    const record = emitterId ? this.emitters.get(emitterId) : null;
    if (!reference || !record || this.selectedEmitterId !== emitterId) {
      throw new Error('La pose de référence du solide mobile ou son émetteur sélectionné est indisponible.');
    }
    const current = this.getEmitterRigidCollisionPose(record);
    if (!current.pose) {
      throw new Error(current.reason ?? 'La pose courante du solide mobile est invalide.');
    }

    const captureWasAlreadyPaused = this.snapshotCaptureInProgress;
    this.snapshotCaptureInProgress = true;
    try {
      await this.device.queue.onSubmittedWorkDone();
      this.assertAlive();
      const [velocity, dye, divergence] = await Promise.all([
        this.readNativeTexture3D(this.velocityA, 'rigid-motion-diagnostic-velocity'),
        this.readNativeTexture3D(this.dyeReadNode.value, 'rigid-motion-diagnostic-dye'),
        this.readNativeTexture3D(this.divergence, 'rigid-motion-diagnostic-divergence'),
      ]);
      this.assertAlive();
      return {
        applicationVersion: FLAME_LAB_VERSION,
        quality: this.quality,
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
        domainCenter: [
          this.volumeCenter.x,
          this.volumeCenter.y,
          this.volumeCenter.z,
        ],
        capturedAtSimulationTime: this.simulationTime,
        collisionRevision: this.collisionRevision,
        referenceCollisionRevision: this.collisionMotionReferenceRevision,
        emitterId,
        referencePose: {
          position: [...reference.pose.position],
          quaternion: [...reference.pose.quaternion],
          uniformScale: reference.pose.uniformScale,
          center: [...reference.pose.center],
        },
        currentPose: {
          position: [...current.pose.position],
          quaternion: [...current.pose.quaternion],
          uniformScale: current.pose.uniformScale,
          center: [...current.pose.center],
        },
        linearVelocity: this.collisionMotionLinearVelocity.toArray(),
        angularVelocity: this.collisionMotionAngularVelocity.toArray(),
        wallCoupling: THREE.MathUtils.clamp(controls.collisionWallCoupling, 0, 1),
        slip: THREE.MathUtils.clamp(controls.collisionSlip, 0, 1),
        linearVelocityClamped: this.collisionMotionLinearVelocityClamped,
        angularVelocityClamped: this.collisionMotionAngularVelocityClamped,
      };
    } finally {
      this.snapshotCaptureInProgress = captureWasAlreadyPaused;
      this.previousFrameTime = undefined;
      this.accumulator = 0;
    }
  },

  async measureRigidMotionBoundaryDiagnostics(this: VolumeEngineCoreHost) {
    this.assertAlive();
    if (this.rigidMotionDiagnosticPromise) return this.rigidMotionDiagnosticPromise;
    const generation = this.rigidMotionDiagnosticGeneration + 1;
    this.rigidMotionDiagnosticGeneration = generation;
    this.rigidMotionDiagnostics.cancel('Nouvelle mesure de flux relatif à la paroi mobile.');
    const promise = (async () => {
      const input = await this.captureRigidMotionDiagnosticInput();
      const report = await this.rigidMotionDiagnostics.measure(input);
      this.assertAlive();
      if (generation !== this.rigidMotionDiagnosticGeneration) {
        throw new DOMException('Diagnostic de paroi mobile remplacé par une génération plus récente.', 'AbortError');
      }
      this.lastRigidMotionDiagnosticReport = report;
      return report;
    })().finally(() => {
      if (this.rigidMotionDiagnosticPromise === promise) {
        this.rigidMotionDiagnosticPromise = null;
      }
    });
    this.rigidMotionDiagnosticPromise = promise;
    return promise;
  },

  getLatestRigidMotionBoundaryDiagnosticReport(this: VolumeEngineCoreHost) {
    return this.lastRigidMotionDiagnosticReport;
  },

  getEmitterTransformSnapshot(this: VolumeEngineCoreHost, record: VolumeEmitterRecord) {
    return {
      position: record.root.position.toArray(),
      quaternion: record.root.quaternion.toArray(),
      scale: record.root.scale.toArray(),
    };
  },

  beginScriptedRigidMotion(this: VolumeEngineCoreHost, requestedOptions: Record<string, unknown> = {}) {
    this.assertAlive();
    if (this.scriptedRigidMotion) {
      throw new Error('Une trajectoire rigide scriptée est déjà active.');
    }
    const options = sanitizeRigidMotionTrajectoryOptions(requestedOptions);
    const emitterId = this.selectedEmitterId;
    const record = emitterId ? this.emitters.get(emitterId) : null;
    if (!record || !this.isSelectedRigidCollisionRecord(record)) {
      throw new Error(
        'La trajectoire scriptée exige un émetteur sélectionné, le champ collision prêt et le mode rigide actif.',
      );
    }
    const baseTransform = this.getEmitterTransformSnapshot(record);
    const state = {
      emitterId,
      options,
      baseTransform,
      startSimulationTime: this.simulationTime,
      lastSample: evaluateRigidMotionTrajectory(baseTransform, options, 0),
      domainClampCount: 0,
      completed: false,
      dragControlsWasEnabled: this.dragControls?.enabled !== false,
    };
    this.scriptedRigidMotion = state;
    if (this.dragControls) this.dragControls.enabled = false;
    this.domainPressureDirty = true;
    this.applyScriptedRigidMotionAtTime(this.simulationTime);
    return state;
  },

  applyScriptedRigidMotionAtTime(this: VolumeEngineCoreHost, simulationTime: number) {
    const state = this.scriptedRigidMotion;
    if (!state) return null;
    const record = this.emitters.get(state.emitterId);
    if (!record) {
      state.completed = true;
      return null;
    }
    const elapsedSeconds = Math.max(0, simulationTime - state.startSimulationTime);
    const sample = evaluateRigidMotionTrajectory(
      state.baseTransform,
      state.options,
      elapsedSeconds,
    );
    record.root.position.fromArray(sample.transform.position);
    record.root.quaternion.fromArray(sample.transform.quaternion).normalize();
    record.root.scale.fromArray(sample.transform.scale);
    record.root.updateMatrixWorld(true);
    const clamped = this.clampEmitterRecordToDomain(record);
    if (!clamped) {
      this.updateEmitterSpatialMetadata(record);
      this.updateEmitterUniforms(record);
    } else {
      state.domainClampCount += 1;
    }
    state.lastSample = sample;
    state.completed = sample.complete;
    return sample;
  },

  stopScriptedRigidMotion(this: VolumeEngineCoreHost, { restoreBase = true, announce = false }: { restoreBase?: boolean; announce?: boolean } = {}) {
    const state = this.scriptedRigidMotion;
    if (!state) return false;
    const record = this.emitters.get(state.emitterId);
    this.scriptedRigidMotion = null;
    if (record && restoreBase) {
      record.root.position.fromArray(state.baseTransform.position);
      record.root.quaternion.fromArray(state.baseTransform.quaternion).normalize();
      record.root.scale.fromArray(state.baseTransform.scale);
      record.root.updateMatrixWorld(true);
      this.updateEmitterSpatialMetadata(record);
      this.updateEmitterUniforms(record);
    }
    if (this.dragControls) this.dragControls.enabled = state.dragControlsWasEnabled;
    this.updateCollisionMotionUniforms(0, { commitPose: true });
    this.domainPressureDirty = true;
    if (announce) this.onStatus?.('Trajectoire rigide terminée · pose initiale restaurée.');
    return true;
  },

  getScriptedRigidMotionState(this: VolumeEngineCoreHost) {
    const state = this.scriptedRigidMotion;
    if (!state) return null;
    return {
      emitterId: state.emitterId,
      options: { ...state.options },
      baseTransform: {
        position: [...state.baseTransform.position],
        quaternion: [...state.baseTransform.quaternion],
        scale: [...state.baseTransform.scale],
      },
      startSimulationTime: state.startSimulationTime,
      lastSample: state.lastSample ? { ...state.lastSample } : null,
      domainClampCount: state.domainClampCount,
      completed: state.completed,
    };
  },

  async runRigidMotionTrajectoryCampaign(this: VolumeEngineCoreHost, requestedOptions: Record<string, unknown> = {}) {
    this.assertAlive();
    if (this.rigidMotionCampaignPromise) return this.rigidMotionCampaignPromise;
    const options = sanitizeRigidMotionCampaignOptions(requestedOptions);
    if (!rigidMotionCampaignHasUsableMotion(options)) {
      throw new Error('La campagne doit contenir une translation ou une rotation non nulle.');
    }
    const generation = this.rigidMotionCampaignGeneration + 1;
    this.rigidMotionCampaignGeneration = generation;
    const promise = (async () => {
      const startedAt = new Date().toISOString();
      const warnings = [];
      const errors = [];
      const samples = [];
      let capture = null;
      let captureFileName = null;
      let captureSampleIndex = null;
      const state = this.beginScriptedRigidMotion(options);
      const collisionRevision = this.collisionRevision;
      const referenceCollisionRevision = this.collisionMotionReferenceRevision;
      const samplePhases = createRigidMotionSamplePhases(options.sampleCount);
      const peakIndex = samplePhases.reduce((bestIndex, phase, index) => (
        Math.abs(phase - 0.25) < Math.abs(samplePhases[bestIndex] - 0.25)
          ? index
          : bestIndex
      ), 0);
      try {
        for (let index = 0; index < samplePhases.length; index += 1) {
          this.assertAlive();
          if (generation !== this.rigidMotionCampaignGeneration) {
            throw new DOMException('Campagne rigide remplacée par une génération plus récente.', 'AbortError');
          }
          const phase = samplePhases[index];
          const targetSimulationTime = state.startSimulationTime + phase * options.durationSeconds;
          await this.waitForSimulationAdvance(
            Math.max(0, targetSimulationTime - this.simulationTime),
          );
          const diagnostic = await this.measureRigidMotionBoundaryDiagnostics();
          const metrics = this.getLatestMetricsSnapshot();
          if (!metrics) throw new Error('Aucune métrique runtime pendant la campagne rigide.');
          const trajectory = evaluateRigidMotionTrajectory(
            state.baseTransform,
            options,
            Math.max(0, this.simulationTime - state.startSimulationTime),
          );
          samples.push(createRigidMotionCampaignSample({
            index,
            phase,
            targetSimulationTime,
            trajectory,
            diagnostic,
            metrics,
          }));
          if (options.capturePeakFrame && capture === null && index === peakIndex) {
            try {
              const result = await this.captureFrameBlob(this.controlsSnapshot);
              capture = result.blob;
              captureSampleIndex = index;
              const timestamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
              captureFileName = `flame-lab-rigid-motion-campaign-${this.quality}-${options.preset}-${timestamp}.png`;
            } catch (error) {
              warnings.push(error instanceof Error
                ? `Capture PNG non produite : ${error.message}`
                : 'Capture PNG non produite.');
            }
          }
        }
        const endSimulationTime = state.startSimulationTime + options.durationSeconds;
        await this.waitForSimulationAdvance(Math.max(0, endSimulationTime - this.simulationTime));
      } catch (error) {
        errors.push(error instanceof Error ? error.message : 'Erreur inconnue pendant la campagne rigide.');
      } finally {
        const clampCount = this.scriptedRigidMotion?.domainClampCount ?? state.domainClampCount;
        this.stopScriptedRigidMotion({ restoreBase: true, announce: false });
        if (clampCount > 0) {
          warnings.push(
            `La trajectoire a été contrainte par le domaine ${clampCount} fois ; le suivi de vitesse peut être biaisé.`,
          );
        }
      }
      return {
        startedAt,
        finishedAt: new Date().toISOString(),
        quality: this.quality,
        emitterId: state.emitterId,
        collisionRevision,
        referenceCollisionRevision,
        options,
        samples,
        capture,
        captureFileName,
        captureSampleIndex,
        warnings,
        errors,
      };
    })().finally(() => {
      if (this.rigidMotionCampaignPromise === promise) this.rigidMotionCampaignPromise = null;
    });
    this.rigidMotionCampaignPromise = promise;
    return promise;
  },

  async runSmallCellConservationStudy(this: VolumeEngineCoreHost, options: Record<string, unknown> = {}) {
    this.assertAlive();
    this.assertStaticCollisionDiagnosticFrame('L’étude conservative des petites cellules');
    if (!this.controlsSnapshot?.collisionsEnabled || this.collisionStatus !== 'ready') {
      throw new Error('Le champ collision doit être actif et prêt pour étudier les petites cellules.');
    }
    if (this.smallCellStudyPromise) return this.smallCellStudyPromise;
    const collisionRevision = this.collisionRevision;
    const requestedMode = this.collisionMetrics.faceApertureRequestedMode;
    const activeMode = this.collisionMetrics.faceApertureMode;
    const method = this.collisionMetrics.faceApertureMethod;
    const gridMode = options?.grid === 'fluid-resampled' ? 'fluid-resampled' : 'collision';
    const collisionDimensions: [number, number, number] = [
      this.collisionGridX,
      this.collisionGridY,
      this.collisionGridZ,
    ];
    const simulationDimensions: [number, number, number] = [this.gridX, this.gridY, this.gridZ];
    let packedApertures = this.solidApertureData;
    let dimensions = collisionDimensions;
    if (gridMode === 'fluid-resampled') {
      // Match the GPU diagnostic path: linear RGBA8 sample of the collision
      // field onto the fluid grid so partial cells from upsample are visible.
      const geometry = buildRuntimeApertureGeometry(
        this.solidApertureData,
        collisionDimensions,
        simulationDimensions,
      );
      packedApertures = packRuntimeGeometryToSharedFaceRgba8(geometry);
      dimensions = simulationDimensions;
    }
    this.onStatus?.(
      gridMode === 'fluid-resampled'
        ? 'Étude conservative des petites cellules · grille fluide resamplée…'
        : 'Étude conservative des petites cellules…',
    );
    const studyOptions: Record<string, unknown> = {
      minimumFluidFraction: this.controlsSnapshot.collisionMinimumFluidFraction,
      ...options,
    };
    // grid is an engine routing flag, not a plan option.
    delete studyOptions.grid;
    const promise = this.smallCellStudy.run({
      packedApertures,
      dimensions,
      options: studyOptions,
    }).then((baseReport: VolumeSmallCellStudyReport) => {
      const report: VolumeSmallCellStudyReport = {
        ...baseReport,
        collisionRevision,
        faceApertureRequestedMode: requestedMode,
        faceApertureActiveMode: activeMode,
        faceApertureMethod: method,
        sourceUsesGeometricCellVolumes: activeMode === 'geometric-cutcell',
        gridMode,
        sourceDimensions: [...dimensions] as [number, number, number],
        collisionDimensions: [...collisionDimensions] as [number, number, number],
        simulationDimensions: gridMode === 'fluid-resampled'
          ? [...simulationDimensions]
          : null,
      };
      if (gridMode === 'fluid-resampled' && report.neighborhoods.smallCellCount === 0) {
        report.warnings = [
          ...report.warnings,
          'Grille fluide resamplée sans petite cellule sous le seuil — le resample n’a pas créé de fractions intermédiaires.',
        ];
      }
      if (collisionRevision !== this.collisionRevision) {
        report.warnings = [
          ...report.warnings,
          'Le champ collision a changé pendant l’étude : le résultat est obsolète.',
        ];
      }
      this.lastSmallCellStudyReport = report;
      this.onStatus?.(
        `Petites cellules · ${report.neighborhoods.smallCellCount.toLocaleString('fr-FR')} cellule(s) · `
        + `${gridMode} · erreur conservative ${report.manufacturedCase.redistributionRelativeMassError.toExponential(2)}.`,
      );
      return report;
    }).finally(() => {
      this.smallCellStudyPromise = null;
    });
    this.smallCellStudyPromise = promise;
    return promise;
  },

  getLatestSmallCellStudyReport(this: VolumeEngineCoreHost) {
    return this.lastSmallCellStudyReport;
  },

  /**
   * User-triggered diagnostic: CPU clamp / one-ring / ownership CSR three-way
   * plus optional GPU ownership finalize → divergence readback vs CPU mirror.
   * Does not change the default solver mode after restore.
   */
  async runSmallCellOwnershipCsrDiagnostic(this: VolumeEngineCoreHost) {
    this.assertAlive();
    const [
      { decodeRgba16fRedChannel },
      { createOwnershipCsrRhsDiagnosticReport, createOwnershipGpuFinalizeParity },
    ] = await Promise.all([
      import('../smallCellGpuRhsDiagnostics'),
      import('../smallCellOwnershipRhsDiagnostics'),
    ]);
    this.assertStaticCollisionDiagnosticFrame('Le diagnostic ownership CSR du RHS');
    if (this.controlsSnapshot?.collisionsEnabled && this.collisionStatus !== 'ready') {
      await this.rebuildCollisionField({ force: this.collisionStatus === 'error' });
    }
    if (!this.controlsSnapshot?.collisionsEnabled || this.collisionStatus !== 'ready') {
      throw new Error('Le champ collision doit être actif et prêt pour le diagnostic ownership CSR.');
    }
    if (this.snapshotCaptureInProgress) {
      throw new Error('Un autre readback Volume3D est déjà en cours.');
    }
    const diagnosticStartedAt = performance.now();
    const collisionRevision = this.collisionRevision;
    const collisionDimensions = [
      this.collisionGridX,
      this.collisionGridY,
      this.collisionGridZ,
    ] as const;
    const simulationDimensions = [this.gridX, this.gridY, this.gridZ] as const;
    const geometry = buildRuntimeApertureGeometry(
      this.solidApertureData,
      collisionDimensions,
      simulationDimensions,
    );
    const packed = packRuntimeGeometryToSharedFaceRgba8(geometry);
    const strength = this.controlsSnapshot.collisionSmallCellRedistributionStrength;
    const minimumFluidFraction = this.controlsSnapshot.collisionMinimumFluidFraction;
    const studyOptions = {
      minimumFluidFraction,
      minimumFaceAperture: this.controlsSnapshot.collisionSmallCellMinimumOpenFace,
      redistributionStrength: strength,
    };
    const originalSnapshotCapture = this.snapshotCaptureInProgress;
    this.snapshotCaptureInProgress = true;
    this.onStatus?.('Ownership CSR · seed + finalize GPU + parité CPU…');
    let seedCpuMilliseconds = 0;
    let readbackCpuMilliseconds = 0;
    let csrRebuildMilliseconds = 0;
    let cpuCompareMilliseconds = 0;
    let readbackCount = 0;
    try {
      const seedStarted = performance.now();
      this.seedUnprojectedVelocityForDiagnostics({ force: true, aggressive: true });
      await this.device.queue.onSubmittedWorkDone();
      this.renderer.compute(this.divergenceRawPass);
      await this.device.queue.onSubmittedWorkDone();
      seedCpuMilliseconds = performance.now() - seedStarted;

      let readStarted = performance.now();
      const rawSnapshot = await this.readNativeTexture3D(
        this.pressureB,
        'ownership-csr-raw-rhs',
      );
      readbackCpuMilliseconds += performance.now() - readStarted;
      readbackCount += 1;
      const extensiveRhs = decodeRgba16fRedChannel(rawSnapshot);

      // Force ownership CSR bind for this diagnostic (restored in finally).
      const csrStarted = performance.now();
      this.uCollisionSmallCellRedistributionEnabled.value = 0;
      const csr = this.rebuildOwnershipCsrGpuBuffers({
        force: true,
        forDiagnostic: true,
      });
      csrRebuildMilliseconds = performance.now() - csrStarted;
      const ownershipActive = Boolean(
        csr && this.uCollisionSmallCellOwnershipEnabled?.value > 0.5,
      );
      if (ownershipActive) {
        this.uCollisionSmallCellOwnershipEnabled.value = 1;
        this.uCollisionSmallCellRedistributionStrength.value = THREE.MathUtils.clamp(
          strength,
          0,
          1,
        );
        this.renderer.compute(this.divergenceFinalizePass);
        await this.device.queue.onSubmittedWorkDone();
      }

      let gpuParity = null;
      if (ownershipActive && csr) {
        readStarted = performance.now();
        const divergenceSnapshot = await this.readNativeTexture3D(
          this.divergence,
          'ownership-csr-gpu-divergence',
        );
        readbackCpuMilliseconds += performance.now() - readStarted;
        readbackCount += 1;
        const gpuDivergence = decodeRgba16fRedChannel(divergenceSnapshot);
        const compareStarted = performance.now();
        gpuParity = createOwnershipGpuFinalizeParity({
          gpuDivergence,
          extensiveRhs,
          fluidFractions: geometry.fluidFraction,
          invertedCsr: csr,
          strength,
          minimumFluidFraction,
          csrStatus: this.ownershipCsrStatus ?? 'active',
          ownershipActiveDuringReadback: true,
          readbackTextureCount: readbackCount,
        });
        cpuCompareMilliseconds = performance.now() - compareStarted;
      }

      const reportStarted = performance.now();
      const report = createOwnershipCsrRhsDiagnosticReport({
        packedApertures: packed,
        dimensions: simulationDimensions,
        extensiveRhs,
        geometry: {
          dimensions: simulationDimensions,
          fluidFraction: geometry.fluidFraction,
          faceOpenX: geometry.faceOpenX,
          faceOpenY: geometry.faceOpenY,
          faceOpenZ: geometry.faceOpenZ,
        },
        studyOptions,
        strength,
        collisionRevision,
        gridMode: 'fluid-resampled',
        gpuParity,
        timings: {
          totalCpuMilliseconds: performance.now() - diagnosticStartedAt,
          seedCpuMilliseconds,
          readbackCpuMilliseconds,
          cpuCompareMilliseconds: cpuCompareMilliseconds
            + (performance.now() - reportStarted),
          csrRebuildMilliseconds,
          readbackCount,
        },
      });
      if (collisionRevision !== this.collisionRevision) {
        report.warnings = [
          ...report.warnings,
          'Le champ collision a changé pendant le diagnostic ownership : résultat obsolète.',
        ];
      }
      report.timings = {
        ...report.timings,
        totalCpuMilliseconds: performance.now() - diagnosticStartedAt,
      };
      this.lastOwnershipCsrDiagnosticReport = report;
      const parityMsg = report.gpuParity?.executed
        ? ` · GPU↔CPU L1 ${report.gpuParity.gpuVsCpuDivergence.relativeL1Error.toExponential(2)}`
        : ' · GPU parity absente';
      this.onStatus?.(
        `Ownership CSR · small ${report.neighborhoods.smallCellCount} · `
        + `cons ${report.paths.ownershipCsr.relativeConservationError.toExponential(2)} · `
        + `Δ one-ring L1 ${report.comparisons.ownershipVsOneRingL1.toExponential(2)}`
        + parityMsg
        + '.',
      );
      return report;
    } finally {
      try {
        this.syncSmallCellStabilizationUniforms();
      } catch {
        // Restore best-effort; diagnostic teardown must not throw over uniform sync.
      }
      this.snapshotCaptureInProgress = originalSnapshotCapture;
      this.previousFrameTime = undefined;
      this.accumulator = 0;
    }
  },

  getLatestOwnershipCsrDiagnosticReport(this: VolumeEngineCoreHost) {
    return this.lastOwnershipCsrDiagnosticReport ?? null;
  },

  /**
   * One unprojected advection so user-triggered pressure/RHS diagnostics do not
   * re-sample a just-projected (near divergence-free) velocity field.
   * Call only immediately before those diagnostics; the next sim substep will
   * re-project as usual.
   */
  seedUnprojectedVelocityForDiagnostics(this: VolumeEngineCoreHost, { force = false, aggressive = true }: { force?: boolean; aggressive?: boolean } = {}) {
    this.assertAlive();
    if (this.snapshotCaptureInProgress && !force) {
      throw new Error('Un readback Volume3D est déjà en cours ; seed RHS impossible.');
    }
    const controls = this.getControls ? this.getControls() : this.controlsSnapshot;
    this.applyControls(controls);
    this.updateTemporalUniforms(this.simulationTime);
    this.renderer.compute(this.advectVelocityPass);
    // Optional dye/emission feed without pressure projection.
    if (controls?.emissionEnabled) {
      for (const record of this.emitters.values()) {
        if (
          record.envelope <= 0.0001
          || record.allocatedSampleCount <= 0
          || record.settings.surfaceEmissionRate <= 0
        ) continue;
        this.renderer.compute(record.emitPass, record.allocatedSampleCount);
      }
      this.renderer.compute(this.resolveEmissionPass);
    }
    // Aggressive fixture: manufactured divergent velocity + optional direct RHS boost.
    if (aggressive && this.diagnosticVelocityImpulsePass) {
      this.renderer.compute(this.diagnosticVelocityImpulsePass);
    }
  },

  /**
   * After divergenceRaw, inject a manufactured extensive-RHS pattern so
   * clamp/redistribute and Jacobi sweeps are non-trivially exercised.
   */
  async boostDiagnosticRawRhs(this: VolumeEngineCoreHost) {
    this.assertAlive();
    if (!this.diagnosticRawRhsBoostPass) return;
    if (typeof this.renderer.computeAsync === 'function') {
      await this.renderer.computeAsync(this.diagnosticRawRhsBoostPass);
    } else {
      this.renderer.compute(this.diagnosticRawRhsBoostPass);
      await this.device.queue.onSubmittedWorkDone();
    }
  },

  async runSmallCellGpuRhsDiagnostic(this: VolumeEngineCoreHost) {
    this.assertAlive();
    const { createSmallCellGpuRhsDiagnosticReport } = await import('../smallCellGpuRhsDiagnostics');
    this.assertStaticCollisionDiagnosticFrame('Le diagnostic runtime du RHS GPU');
    if (this.controlsSnapshot?.collisionsEnabled && this.collisionStatus !== 'ready') {
      await this.rebuildCollisionField({ force: this.collisionStatus === 'error' });
    }
    if (!this.controlsSnapshot?.collisionsEnabled || this.collisionStatus !== 'ready') {
      throw new Error('Le champ collision doit être actif et prêt pour valider le RHS GPU.');
    }
    if (this.smallCellGpuRhsDiagnosticPromise) {
      return this.smallCellGpuRhsDiagnosticPromise;
    }
    if (this.snapshotCaptureInProgress) {
      throw new Error('Un autre readback Volume3D est déjà en cours.');
    }

    const diagnosticStartedAt = performance.now();
    const generation = ++this.smallCellGpuRhsDiagnosticGeneration;
    const collisionRevision = this.collisionRevision;
    const requestedMode = this.collisionMetrics.faceApertureRequestedMode;
    const activeMode = this.collisionMetrics.faceApertureMode;
    const apertureMethod = this.collisionMetrics.faceApertureMethod;
    const originalSnapshotCapture = this.snapshotCaptureInProgress;
    const promise = (async (): Promise<VolumeSmallCellGpuRhsDiagnosticReport> => {
      this.snapshotCaptureInProgress = true;
      this.onStatus?.('Validation RHS GPU · comparaison clamp / redistribution…');
      // Freeze the animation loop first, then seed unprojected advection so a
      // concurrent frame cannot re-project before divergenceRaw.
      const seedStartedAt = performance.now();
      this.seedUnprojectedVelocityForDiagnostics({ force: true, aggressive: true });
      await this.device.queue.onSubmittedWorkDone();
      const seedCpuMilliseconds = performance.now() - seedStartedAt;
      this.assertAlive();

      const nativePressureA = this.getNativeTexture(this.pressureA);
      let savedPressure = null;
      let pressureSaved = false;
      let saveRestoreCpuMilliseconds = 0;
      let readbackCpuMilliseconds = 0;
      let readbackCount = 0;
      const timedReadback = async (texture: any, label: string) => {
        const started = performance.now();
        const snapshot = await this.readNativeTexture3D(texture, label);
        readbackCpuMilliseconds += performance.now() - started;
        readbackCount += 1;
        return snapshot;
      };
      const copyPressure = (source: any, destination: any, label: string) => {
        const encoder = this.device.createCommandEncoder({ label });
        encoder.copyTextureToTexture(
          { texture: source },
          { texture: destination },
          { width: this.gridX, height: this.gridY, depthOrArrayLayers: this.gridZ },
        );
        this.device.queue.submit([encoder.finish()]);
      };

      try {
        const saveStartedAt = performance.now();
        savedPressure = this.device.createTexture({
          label: 'Flame Lab diagnostic · sauvegarde pressureA',
          size: {
            width: this.gridX,
            height: this.gridY,
            depthOrArrayLayers: this.gridZ,
          },
          dimension: '3d',
          format: 'rgba16float',
          usage: GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST,
        });
        copyPressure(
          nativePressureA,
          savedPressure,
          'Flame Lab diagnostic · sauvegarde pressureA encoder',
        );
        await this.device.queue.onSubmittedWorkDone();
        saveRestoreCpuMilliseconds += performance.now() - saveStartedAt;
        pressureSaved = true;

        const pressureIterations = evenPressureIterations(
          this.controlsSnapshot.pressureIterations,
        );
        // raw + finalize + N Jacobi (same dispatch count for clamp and redistribute).
        const pathComputeDispatchCount = 2 + pressureIterations;
        const runPath = async (enabled: boolean, label: string, captureRaw: boolean) => {
          const pathStartedAt = performance.now();
          // Diagnostic compares clamp vs one-ring only; force ownership off.
          this.uCollisionSmallCellOwnershipEnabled.value = 0;
          this.uCollisionSmallCellRedistributionEnabled.value = enabled ? 1 : 0;
          this.renderer.compute(this.divergenceRawPass);
          // Prefer the operator-consistent RHS from the manufactured divergent
          // velocity impulse. Optional pure-write boost is only for emergency
          // when impulse cannot produce a non-trivial field (see boostDiagnosticRawRhs).
          await this.device.queue.onSubmittedWorkDone();
          const rawRhs = captureRaw
            ? await timedReadback(this.pressureB, `${label}-raw-rhs`)
            : null;
          this.renderer.compute(this.divergenceFinalizePass);
          for (let index = 0; index < pressureIterations; index += 1) {
            this.renderer.compute(index % 2 === 0 ? this.jacobiAB : this.jacobiBA);
          }
          const [divergence, pressure] = await Promise.all([
            timedReadback(this.divergence, `${label}-divergence`),
            timedReadback(this.pressureA, `${label}-pressure`),
          ]);
          return {
            rawRhs,
            divergence,
            pressure,
            cpuMilliseconds: performance.now() - pathStartedAt,
            computeDispatchCount: pathComputeDispatchCount,
          };
        };

        const clamp = await runPath(false, 'rhs-clamp', true);
        const midRestoreStartedAt = performance.now();
        copyPressure(
          savedPressure,
          nativePressureA,
          'Flame Lab diagnostic · restauration pressureA avant redistribution',
        );
        await this.device.queue.onSubmittedWorkDone();
        saveRestoreCpuMilliseconds += performance.now() - midRestoreStartedAt;
        const redistributed = await runPath(true, 'rhs-redistributed', false);
        this.assertAlive();
        if (generation !== this.smallCellGpuRhsDiagnosticGeneration) {
          throw new DOMException('Diagnostic RHS GPU remplacé par une géométrie plus récente.', 'AbortError');
        }
        if (!clamp.rawRhs) throw new Error('Le readback du RHS brut est absent.');

        const report = createSmallCellGpuRhsDiagnosticReport({
          applicationVersion: FLAME_LAB_VERSION,
          quality: this.quality,
          collisionRevision,
          faceApertureRequestedMode: requestedMode,
          faceApertureActiveMode: activeMode,
          faceApertureMethod: apertureMethod,
          simulationTime: this.simulationTime,
          simulationDimensions: [this.gridX, this.gridY, this.gridZ],
          collisionDimensions: [
            this.collisionGridX,
            this.collisionGridY,
            this.collisionGridZ,
          ],
          domainWorldSize: [
            this.volumeWorldSize.x,
            this.volumeWorldSize.y,
            this.volumeWorldSize.z,
          ],
          packedApertures: this.solidApertureData,
          minimumFluidFraction: this.controlsSnapshot.collisionMinimumFluidFraction,
          minimumOpenFace: this.controlsSnapshot.collisionSmallCellMinimumOpenFace,
          redistributionStrength: this.controlsSnapshot.collisionSmallCellRedistributionStrength,
          pressureIterations,
          rawRhs: clamp.rawRhs,
          clampDivergence: clamp.divergence,
          clampPressure: clamp.pressure,
          redistributedDivergence: redistributed.divergence,
          redistributedPressure: redistributed.pressure,
          timings: {
            totalCpuMilliseconds: performance.now() - diagnosticStartedAt,
            clampPathCpuMilliseconds: clamp.cpuMilliseconds,
            redistributedPathCpuMilliseconds: redistributed.cpuMilliseconds,
            seedCpuMilliseconds,
            saveRestoreCpuMilliseconds,
            readbackCpuMilliseconds,
            clampComputeDispatchCount: clamp.computeDispatchCount,
            redistributedComputeDispatchCount: redistributed.computeDispatchCount,
            readbackCount,
            redistributeVsClampExtraPathCpuMilliseconds: Math.max(
              0,
              redistributed.cpuMilliseconds - clamp.cpuMilliseconds,
            ),
            productionDivergenceDispatchCount: 2,
          },
        });
        report.timings.totalCpuMilliseconds = performance.now() - diagnosticStartedAt;
        if (collisionRevision !== this.collisionRevision) {
          report.warnings.push('Le champ collision a changé pendant la validation : le résultat est obsolète.');
        }
        this.lastSmallCellGpuRhsDiagnosticReport = report;
        this.onStatus?.(
          `RHS GPU · conservation ${report.redistributed.gpuRelativeConservationError.toExponential(2)} · `
          + `écart CPU ${report.redistributed.gpuVsCpuMirror.relativeL1Error.toExponential(2)}.`,
        );
        return report;
      } finally {
        try {
          if (savedPressure && pressureSaved && !this.disposed) {
            copyPressure(
              savedPressure,
              nativePressureA,
              'Flame Lab diagnostic · restauration finale pressureA',
            );
            this.syncSmallCellStabilizationUniforms();
            this.renderer.compute(this.divergenceRawPass);
            this.renderer.compute(this.divergenceFinalizePass);
            await this.device.queue.onSubmittedWorkDone();
          } else if (!this.disposed) {
            this.syncSmallCellStabilizationUniforms();
          }
        } finally {
          savedPressure?.destroy();
        }
      }
    })().finally(() => {
      if (this.smallCellGpuRhsDiagnosticPromise === promise) {
        this.smallCellGpuRhsDiagnosticPromise = null;
      }
      this.snapshotCaptureInProgress = originalSnapshotCapture;
      this.previousFrameTime = undefined;
      this.accumulator = 0;
    });
    this.smallCellGpuRhsDiagnosticPromise = promise;
    return promise;
  },

  getLatestSmallCellGpuRhsDiagnosticReport(this: VolumeEngineCoreHost) {
    return this.lastSmallCellGpuRhsDiagnosticReport;
  },

  async runPressureConvergenceDiagnostic(this: VolumeEngineCoreHost, 
    requestedIterationCounts: readonly number[] | undefined = undefined,
  ) {
    this.assertAlive();
    const {
      createPressureConvergenceDiagnosticReport,
      normalizePressureIterationCounts,
    } = await import('../pressureConvergenceDiagnostics');
    this.assertStaticCollisionDiagnosticFrame('Le diagnostic de convergence de pression');
    if (this.controlsSnapshot?.collisionsEnabled && this.collisionStatus !== 'ready') {
      await this.rebuildCollisionField({ force: this.collisionStatus === 'error' });
    }
    if (!this.controlsSnapshot?.collisionsEnabled || this.collisionStatus !== 'ready') {
      throw new Error('Le champ collision doit être actif et prêt pour balayer la convergence de pression.');
    }
    if (this.pressureConvergenceDiagnosticPromise) {
      return this.pressureConvergenceDiagnosticPromise;
    }
    if (this.snapshotCaptureInProgress) {
      throw new Error('Un autre readback Volume3D est déjà en cours.');
    }

    const effectiveIterationCounts = normalizePressureIterationCounts(requestedIterationCounts);
    const diagnosticStartedAt = performance.now();
    const generation = ++this.pressureConvergenceDiagnosticGeneration;
    const collisionRevision = this.collisionRevision;
    const requestedMode = this.collisionMetrics.faceApertureRequestedMode;
    const activeMode = this.collisionMetrics.faceApertureMode;
    const apertureMethod = this.collisionMetrics.faceApertureMethod;
    const stabilizationMode = this.controlsSnapshot.collisionSmallCellStabilization;
    const originalSnapshotCapture = this.snapshotCaptureInProgress;
    const promise = (async (): Promise<VolumePressureConvergenceDiagnosticReport> => {
      this.snapshotCaptureInProgress = true;
      this.onStatus?.(
        `Convergence pression · ${effectiveIterationCounts.join(' / ')} itérations Jacobi…`,
      );
      const seedStartedAt = performance.now();
      this.seedUnprojectedVelocityForDiagnostics({ force: true });
      await this.device.queue.onSubmittedWorkDone();
      const seedCpuMilliseconds = performance.now() - seedStartedAt;
      this.assertAlive();

      const nativePressureA = this.getNativeTexture(this.pressureA);
      let savedPressure = null;
      let pressureSaved = false;
      let saveRestoreCpuMilliseconds = 0;
      let readbackCpuMilliseconds = 0;
      let readbackCount = 0;
      let jacobiDispatchCount = 0;
      const timedReadback = async (texture: any, label: string) => {
        const started = performance.now();
        const snapshot = await this.readNativeTexture3D(texture, label);
        readbackCpuMilliseconds += performance.now() - started;
        readbackCount += 1;
        return snapshot;
      };
      const copyPressure = (source: any, destination: any, label: string) => {
        const encoder = this.device.createCommandEncoder({ label });
        encoder.copyTextureToTexture(
          { texture: source },
          { texture: destination },
          { width: this.gridX, height: this.gridY, depthOrArrayLayers: this.gridZ },
        );
        this.device.queue.submit([encoder.finish()]);
      };

      try {
        const saveStartedAt = performance.now();
        savedPressure = this.device.createTexture({
          label: 'Flame Lab convergence · sauvegarde pressureA',
          size: {
            width: this.gridX,
            height: this.gridY,
            depthOrArrayLayers: this.gridZ,
          },
          dimension: '3d',
          format: 'rgba16float',
          usage: GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST,
        });
        copyPressure(
          nativePressureA,
          savedPressure,
          'Flame Lab convergence · sauvegarde pressureA encoder',
        );
        await this.device.queue.onSubmittedWorkDone();
        saveRestoreCpuMilliseconds += performance.now() - saveStartedAt;
        pressureSaved = true;

        const setupStartedAt = performance.now();
        this.syncSmallCellStabilizationUniforms();
        this.renderer.compute(this.divergenceRawPass);
        // Impulse-seeded velocity produces an operator-consistent extensive RHS.
        // Do not overwrite pressureB with the manufactured boost: that pattern is
        // not in the range of the variable-coefficient Jacobi operator and stalls
        // residual reduction (floor ≈ first residual).
        await this.device.queue.onSubmittedWorkDone();
        const rawRhs = await timedReadback(
          this.pressureB,
          'pressure-convergence-raw-rhs',
        );
        this.renderer.compute(this.divergenceFinalizePass);
        const divergence = await timedReadback(
          this.divergence,
          'pressure-convergence-divergence',
        );
        const setupCpuMilliseconds = performance.now() - setupStartedAt;
        // raw + finalize for the shared setup of the sweep.
        let computeDispatchCount = 2;
        const pressureSamples = [];

        for (let sampleIndex = 0; sampleIndex < effectiveIterationCounts.length; sampleIndex += 1) {
          const iterations = effectiveIterationCounts[sampleIndex];
          const restoreStartedAt = performance.now();
          copyPressure(
            savedPressure,
            nativePressureA,
            `Flame Lab convergence · restauration warm start ${iterations}`,
          );
          await this.device.queue.onSubmittedWorkDone();
          saveRestoreCpuMilliseconds += performance.now() - restoreStartedAt;
          const pathStartedAt = performance.now();
          for (let iteration = 0; iteration < iterations; iteration += 1) {
            this.renderer.compute(iteration % 2 === 0 ? this.jacobiAB : this.jacobiBA);
          }
          jacobiDispatchCount += iterations;
          computeDispatchCount += iterations;
          const pressure = await timedReadback(
            this.pressureA,
            `pressure-convergence-${iterations}-iterations`,
          );
          pressureSamples.push({
            iterations,
            pressure,
            cpuMilliseconds: performance.now() - pathStartedAt,
          });
          this.assertAlive();
          if (generation !== this.pressureConvergenceDiagnosticGeneration) {
            throw new DOMException(
              'Diagnostic de convergence remplacé par une géométrie plus récente.',
              'AbortError',
            );
          }
          this.onStatus?.(
            `Convergence pression · ${sampleIndex + 1}/${effectiveIterationCounts.length} · ${iterations} itérations.`,
          );
        }

        const report = createPressureConvergenceDiagnosticReport({
          applicationVersion: FLAME_LAB_VERSION,
          quality: this.quality,
          collisionRevision,
          faceApertureRequestedMode: requestedMode,
          faceApertureActiveMode: activeMode,
          faceApertureMethod: apertureMethod,
          smallCellStabilizationMode: stabilizationMode,
          simulationTime: this.simulationTime,
          simulationDimensions: [this.gridX, this.gridY, this.gridZ],
          collisionDimensions: [
            this.collisionGridX,
            this.collisionGridY,
            this.collisionGridZ,
          ],
          domainWorldSize: [
            this.volumeWorldSize.x,
            this.volumeWorldSize.y,
            this.volumeWorldSize.z,
          ],
          packedApertures: this.solidApertureData,
          minimumFluidFraction: this.controlsSnapshot.collisionMinimumFluidFraction,
          requestedIterationCounts: requestedIterationCounts ?? effectiveIterationCounts,
          rawRhs,
          divergence,
          pressureSamples,
          timings: {
            totalCpuMilliseconds: performance.now() - diagnosticStartedAt,
            setupCpuMilliseconds,
            seedCpuMilliseconds,
            saveRestoreCpuMilliseconds,
            readbackCpuMilliseconds,
            computeDispatchCount,
            jacobiDispatchCount,
            readbackCount,
            divergenceSplitDispatchCount: 2,
          },
        });
        report.timings.totalCpuMilliseconds = performance.now() - diagnosticStartedAt;
        if (collisionRevision !== this.collisionRevision) {
          report.warnings.push('Le champ collision a changé pendant le sweep : le résultat est obsolète.');
        }
        this.lastPressureConvergenceDiagnosticReport = report;
        this.onStatus?.(
          `Convergence pression · recommandation ${report.recommendedIterations} itérations · `
          + `résidu L2 ${report.residualFloor.l2.toExponential(2)}.`,
        );
        return report;
      } finally {
        try {
          if (savedPressure && pressureSaved && !this.disposed) {
            copyPressure(
              savedPressure,
              nativePressureA,
              'Flame Lab convergence · restauration finale pressureA',
            );
            this.syncSmallCellStabilizationUniforms();
            this.renderer.compute(this.divergenceRawPass);
            this.renderer.compute(this.divergenceFinalizePass);
            await this.device.queue.onSubmittedWorkDone();
          } else if (!this.disposed) {
            this.syncSmallCellStabilizationUniforms();
          }
        } finally {
          savedPressure?.destroy();
        }
      }
    })().finally(() => {
      if (this.pressureConvergenceDiagnosticPromise === promise) {
        this.pressureConvergenceDiagnosticPromise = null;
      }
      this.snapshotCaptureInProgress = originalSnapshotCapture;
      this.previousFrameTime = undefined;
      this.accumulator = 0;
    });
    this.pressureConvergenceDiagnosticPromise = promise;
    return promise;
  },

  getLatestPressureConvergenceDiagnosticReport(this: VolumeEngineCoreHost) {
    return this.lastPressureConvergenceDiagnosticReport;
  },

  async runGeometricApertureReference(this: VolumeEngineCoreHost) {
    if (this.disposed) throw new Error('VolumeFireEngine est détruit.');
    this.assertStaticCollisionDiagnosticFrame('La référence géométrique des apertures');
    if (!this.controlsSnapshot?.collisionsEnabled || this.collisionStatus !== 'ready') {
      throw new Error('Le champ collision doit être actif et prêt avant la référence géométrique.');
    }
    if (!(this.lastCollisionTriangleSoup instanceof Float32Array)) {
      throw new Error('Le triangle soup collision courant n’est pas disponible. Reconstruire les collisions.');
    }
    if (this.geometricApertureReferencePromise) return this.geometricApertureReferencePromise;

    const collisionRevision = this.collisionRevision;
    const started = performance.now();
    const request = {
      triangles: this.lastCollisionTriangleSoup,
      dimensions: [this.collisionGridX, this.collisionGridY, this.collisionGridZ] as [number, number, number],
      worldMinimum: [this.domainMinimum.x, this.domainMinimum.y, this.domainMinimum.z] as [number, number, number],
      worldMaximum: [this.domainMaximum.x, this.domainMaximum.y, this.domainMaximum.z] as [number, number, number],
      snapTolerance: 1e-6,
      maximumTrianglePlaneTests: 25_000_000,
    };
    this.onStatus?.('Référence géométrique des apertures · assemblage exact des contours CPU…');

    const promise = (async () => {
      const geometric = await this.geometricFaceFractions.build(request);
      if (this.disposed || collisionRevision !== this.collisionRevision) {
        throw new DOMException('Référence géométrique invalidée par une nouvelle collision.', 'AbortError');
      }
      const sdf = buildSdfFaceFractionFieldFromPackedSolid(
        this.solidFieldData,
        request.dimensions,
        request.worldMinimum,
        request.worldMaximum,
        this.collisionMetrics.distanceBandWorld,
      );
      const active = buildSharedFaceFractionFieldFromPackedApertures(
        this.solidApertureData,
        request.dimensions,
      );
      const comparison = compareGeometricAndSdfFaceFractions(geometric, sdf);
      const activeSolverComparison = compareGeometricAndCandidateFaceFractions(
        geometric,
        active,
        this.collisionMetrics.faceApertureMethod,
      );
      const warnings = [...new Set([
        ...geometric.metrics.warnings,
        ...comparison.warnings,
        ...activeSolverComparison.warnings,
        ...(this.collisionMetrics.faceApertureFallbackApplied
          ? [`Le mode ${this.collisionMetrics.faceApertureRequestedMode} a été remplacé par ${this.collisionMetrics.faceApertureMode} : ${this.collisionMetrics.faceApertureFallbackReason ?? 'raison non précisée'}.`]
          : []),
      ])];
      const report = {
        schemaVersion: 2,
        generatedAt: new Date().toISOString(),
        collisionRevision,
        collisionGrid: [...request.dimensions],
        triangleCount: geometric.metrics.triangleCount,
        elapsedMilliseconds: performance.now() - started,
        geometric: geometric.metrics,
        comparison,
        activeSolver: {
          requestedMode: this.collisionMetrics.faceApertureRequestedMode,
          activeMode: this.collisionMetrics.faceApertureMode,
          method: this.collisionMetrics.faceApertureMethod,
          fallbackApplied: this.collisionMetrics.faceApertureFallbackApplied,
          fallbackReason: this.collisionMetrics.faceApertureFallbackReason,
        },
        activeSolverComparison,
        interpretation: {
          userTriggered: true,
          perFrameReadback: false,
          solverUsesPackedSharedFaceApertures: true,
          solverStillUsesSdfApertures: this.collisionMetrics.faceApertureMode === 'sdf',
          geometricContourCanFeedSolver: true,
          geometricFieldStoredOnSharedFaces: true,
          closedManifoldReferenceRequired: true,
          exactGeneralMeshBooleanUnion: false,
        },
        warnings,
      };
      this.lastGeometricApertureReferenceReport = report;
      this.onStatus?.(
        `Référence géométrique prête · actif ${this.collisionMetrics.faceApertureMode} · `
        + `MAE ${(activeSolverComparison.meanAbsoluteError * 100).toFixed(2)} % · `
        + `${geometric.metrics.partiallyOpenFaceCount.toLocaleString('fr-FR')} faces géométriques partielles`,
      );
      return report;
    })().finally(() => {
      this.geometricApertureReferencePromise = null;
    });
    this.geometricApertureReferencePromise = promise;
    return promise;
  },

  getLatestGeometricApertureReferenceReport(this: VolumeEngineCoreHost) {
    return this.lastGeometricApertureReferenceReport;
  },
};

export function attachVolumeDiagnosticOps(ctor: VolumeRenderOpsCtor) {
  Object.assign(ctor.prototype, volumeDiagnosticOps);
}
