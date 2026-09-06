import { volumeApertureCalibrationMatchesCurrentRuntime } from './apertureCalibration';
import type {
  VolumeApertureCalibrationReport,
  VolumeBrowserBaselineFixture,
  VolumeBrowserBaselineReport,
  VolumeCollisionValidationReport,
  VolumeControls,
  VolumeEmitterSceneInfo,
  VolumeFieldMigrationMode,
  VolumeMetrics,
  VolumeQuality,
} from '../types';
import { VOLUME_SCENE_SCHEMA_VERSION } from '../scene/sceneDocument';
import {
  VOLUME_SCENE_BUNDLE_EXTENSION,
  VOLUME_SCENE_BUNDLE_VERSION,
} from '../scene/sceneBundleMetadata';
import { FLAME_LAB_VERSION } from '../version';
import { downloadJson } from '../utils/downloadBlob';
import { VOLUME_QUALITY_PROFILES } from '../volume/quality';
import type { GeometricApertureReferenceReport } from '../volume/geometricFaceFractions';
import type { VolumeSmallCellStudyReport } from '../volume/smallCellStateRedistribution';
import type { VolumeSmallCellGpuRhsDiagnosticReport } from '../volume/smallCellGpuRhsDiagnostics';
import type { VolumePressureConvergenceDiagnosticReport } from '../volume/pressureConvergenceDiagnostics';
import type { VolumeRigidMotionBoundaryDiagnosticReport } from '../volume/rigidMotionBoundaryDiagnostics';
import type { RigidMotionCampaignReport } from '../volume/rigidMotionValidationCampaign';

interface ExportVolumeReportOptions {
  controls: VolumeControls;
  metrics: VolumeMetrics;
  quality: VolumeQuality;
  emitterScene: VolumeEmitterSceneInfo;
  fieldMigrationMode: VolumeFieldMigrationMode;
  collisionValidation?: VolumeCollisionValidationReport | null;
  geometricApertureReference?: GeometricApertureReferenceReport | null;
  smallCellStudy?: VolumeSmallCellStudyReport | null;
  smallCellGpuRhsDiagnostic?: VolumeSmallCellGpuRhsDiagnosticReport | null;
  pressureConvergenceDiagnostic?: VolumePressureConvergenceDiagnosticReport | null;
  rigidMotionBoundaryDiagnostic?: VolumeRigidMotionBoundaryDiagnosticReport | null;
  rigidMotionCampaign?: RigidMotionCampaignReport | null;
  browserBaseline?: VolumeBrowserBaselineReport | null;
  apertureCalibration?: VolumeApertureCalibrationReport | null;
  apertureCalibrationFixture?: VolumeBrowserBaselineFixture;
}

type NavigatorWithDiagnostics = Navigator & {
  userAgentData?: unknown;
  deviceMemory?: number;
};

function createFileName(): string {
  const timestamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
  return `flame-lab-volume3d-report-${timestamp}.json`;
}

export function exportVolumeRuntimeReport({
  controls,
  metrics,
  quality,
  emitterScene,
  fieldMigrationMode,
  collisionValidation = null,
  geometricApertureReference = null,
  smallCellStudy = null,
  smallCellGpuRhsDiagnostic = null,
  pressureConvergenceDiagnostic = null,
  rigidMotionBoundaryDiagnostic = null,
  rigidMotionCampaign = null,
  browserBaseline = null,
  apertureCalibration = null,
  apertureCalibrationFixture = 'closed-cube',
}: ExportVolumeReportOptions): void {
  const profile = VOLUME_QUALITY_PROFILES[quality];
  const navigatorWithData = navigator as NavigatorWithDiagnostics;
  const cellAspectRatio = Math.max(...metrics.cellWorldSize)
    / Math.max(Math.min(...metrics.cellWorldSize), 1e-6);

  downloadJson(createFileName(), {
    schemaVersion: 25,
    generatedAt: new Date().toISOString(),
    application: {
      name: 'Flame Lab',
      version: FLAME_LAB_VERSION,
      backend: 'Volume3D',
      compute: 'Three.js TSL / WebGPU',
      rendering: 'Three.js VolumeNodeMaterial / WebGPU',
      sourceBasis: 'three.js r185 examples/webgpu_volume_fire.html',
      surfaceEmitter: 'area-weighted shared sample buffers plus fixed-point atomic accumulation',
      sceneModel: 'up to eight independent surface emitters sharing one Eulerian volume',
      domain: 'runtime-configurable world-space box with fixed voxel resolution',
    },
    environment: {
      secureContext: window.isSecureContext,
      userAgent: navigator.userAgent,
      userAgentData: navigatorWithData.userAgentData ?? null,
      language: navigator.language,
      hardwareConcurrency: navigator.hardwareConcurrency ?? null,
      deviceMemoryGiB: navigatorWithData.deviceMemory ?? null,
      viewport: {
        cssWidth: metrics.canvasWidth,
        cssHeight: metrics.canvasHeight,
        pixelRatio: metrics.pixelRatio,
      },
      capabilities: metrics.capabilities,
    },
    quality: {
      key: quality,
      label: profile.label,
      grid: profile.grid,
      voxels: profile.grid[0] * profile.grid[1] * profile.grid[2],
      estimatedTextureMiB: profile.estimatedTextureMiB,
      estimatedEmissionAccumulatorMiB: profile.estimatedEmissionAccumulatorMiB,
      estimatedSurfaceBufferMiB: profile.estimatedSurfaceBufferMiB,
      collisionGrid: profile.collisionGrid,
      estimatedCollisionFieldMiB: profile.estimatedCollisionFieldMiB,
      estimatedWorkingSetMiB: profile.estimatedWorkingSetMiB,
      maximumSurfaceSamples: profile.maxSurfaceSamples,
    },
    scenePersistence: {
      sceneDocumentSchemaVersion: VOLUME_SCENE_SCHEMA_VERSION,
      binaryBundleVersion: VOLUME_SCENE_BUNDLE_VERSION,
      bundleExtension: VOLUME_SCENE_BUNDLE_EXTENSION,
      bundleEncoding: 'binary manifest plus raw assets and optional RGBA16F field chunks',
      binaryChunkIntegrity: 'SHA-256 per payload chunk in bundle version 2',
      legacyBundleReadCompatibility: 'version 1 accepted without payload checksums',
      payloadIntegrity: VOLUME_SCENE_BUNDLE_VERSION >= 2
        ? 'SHA-256 per asset and field chunk, verified before asset-store mutation'
        : 'legacy bundle without mandatory chunk checksums',
      importedAssetsEmbeddedInPortableBundle: true,
      importedAssetsRetainedInSession: true,
      browserDocumentStore: 'localStorage best effort',
      browserAssetStore: 'IndexedDB best effort with in-memory session fallback',
      fieldSnapshotsOptional: true,
      fieldFormat: 'rgba16float',
      selectedFieldMigrationMode: fieldMigrationMode,
      supportedFieldMigrationModes: ['reset', 'stretch', 'conservative'],
      stretchAlgorithm: 'nearest-neighbour index-space resampling of raw half-float bit patterns',
      stretchIsConservative: false,
      conservativeAlgorithm:
        'separable finite-volume density overlap plus bounded trilinear velocity/thermals and residual mass correction',
      conservativeScope:
        'global integrated smoke density mass only; no local-moment, momentum, energy or turbulence conservation claim',
      conservativeDensityIntent: 'preserve integrated smoke density within RGBA16F quantization error',
      lastFieldMigration: metrics.fieldMigration,
      pressureAndEmissionAccumulatorsAreReset: true,
      logicalSceneHistory: 'bounded undo/redo document history; volumetric fields reset on navigation',
      assetGarbageCollection: 'two-phase analyze/confirm with active scene, autosave and undo/redo references protected',
      userTriggeredFieldReadbackOnly: true,
      perFrameFieldReadback: false,
    },
    domain: {
      worldSize: metrics.domainWorldSize,
      center: metrics.domainCenter,
      bottomY: metrics.domainBottomY,
      cellWorldSize: metrics.cellWorldSize,
      gridIsFixed: true,
      worldSizeChangesDoNotReallocateTextures: true,
      pressureProjection: 'anisotropic finite differences using world-space cell metrics',
      cellAspectRatio,
      boundsVisible: controls.showDomainBounds,
      worldAxesVisible: Boolean(controls.showWorldAxes),
    },
    collisionField: {
      enabled: metrics.collisionEnabled,
      status: metrics.collisionStatus,
      grid: metrics.collisionGrid,
      storage: 'three RGBA8 Data3DTexture fields sampled by the TSL solver',
      channels: {
        occupancyTexture: {
          occupancy: 'R: binary solid occupancy',
          boundary: 'G: surface or six-neighbour boundary marker',
          signedDistance: 'B: signed Euclidean grid distance mapped to 0..255',
          solidFraction: 'A: sub-voxel solid fraction estimate',
        },
        geometryTexture: {
          normal: 'RGB: outward SDF gradient normal mapped from -1..1 to 0..255',
          validity: 'A: normal validity inside the configured distance band',
        },
        sharedFaceApertureTexture: {
          positiveX: 'R: shared opening fraction of the +X face',
          positiveY: 'G: shared opening fraction of the +Y face',
          positiveZ: 'B: shared opening fraction of the +Z face',
          fluidFraction: 'A: coarse fluid volume fraction used by small-cell stabilization',
          ownership: 'one quantized positive-face value per collision cell; simulation faces sample that field at one shared physical coordinate',
          reprojection: 'linear filtering with a half collision texel shift on the sampled face axis',
        },
      },
      sourceGeometryMode: controls.collisionSourceMode,
      sourceEmitterCount: metrics.collisionSourceEmitterCount,
      sourcePrimitiveCount: metrics.collisionSourcePrimitiveCount,
      triangleCount: metrics.collisionTriangleCount,
      candidateTests: metrics.collisionCandidateTests,
      surfaceVoxelCount: metrics.collisionSurfaceVoxelCount,
      interiorVoxelCount: metrics.collisionInteriorVoxelCount,
      solidVoxelCount: metrics.collisionSolidVoxelCount,
      boundaryVoxelCount: metrics.collisionBoundaryVoxelCount,
      normalVoxelCount: metrics.collisionNormalVoxelCount,
      faceApertures: {
        requestedMode: metrics.collisionFaceApertureRequestedMode,
        mode: metrics.collisionFaceApertureMode,
        fallbackApplied: metrics.collisionFaceApertureFallbackApplied,
        fallbackReason: metrics.collisionFaceApertureFallbackReason,
        method: metrics.collisionFaceApertureMethod,
        supersample: metrics.collisionFaceApertureSupersample,
        buildCandidateTests: metrics.collisionFaceApertureCandidateTests,
        buildVoxelCount: metrics.collisionFaceApertureVoxelCount,
        symmetryMismatchCount: metrics.collisionFaceApertureSymmetryMismatchCount,
        coarseFluidVolumeFractionMean: metrics.collisionCoarseFluidVolumeFractionMean,
        sampledFaces: metrics.collisionFaceSampleCount,
        fullyOpen: metrics.collisionFullyOpenFaceCount,
        partiallyOpen: metrics.collisionPartiallyOpenFaceCount,
        fullyClosed: metrics.collisionFullyClosedFaceCount,
        meanOpenFraction: metrics.collisionMeanFaceOpenFraction,
        minimumNonZeroOpenFraction: metrics.collisionMinimumNonZeroFaceOpenFraction,
        maximumPartialOpenFraction: metrics.collisionMaximumPartialFaceOpenFraction,
        smallFluidCells: metrics.collisionSmallFluidCellCount,
        minimumFluidFraction: controls.collisionMinimumFluidFraction,
        smallCellStabilization: {
          mode: metrics.collisionSmallCellStabilization,
          method: metrics.collisionSmallCellRedistributionMethod,
          redistributionStrength: metrics.collisionSmallCellRedistributionStrength,
          minimumTransferOpenFace: metrics.collisionSmallCellMinimumOpenFace,
          defaultMode: 'clamp',
          experimentalModes: ['redistribute-rhs', 'redistribute-rhs-ownership'],
          experimentalMode: 'redistribute-rhs',
          inputQuantity: 'aperture-weighted pressure RHS before local fluid-fraction normalization',
          conservationIntent: 'normalized source weights (one-ring or ownership CSR) preserve the global discrete RHS sum in ideal arithmetic',
          stillUsesMinimumFluidFractionAfterRedistribution: true,
        },
        storage: 'explicit shared positive-face RGBA8 field',
        collisionToSimulationMapping: 'face-centred linear reprojection at exact physical simulation-face coordinates',
        gridMismatchHandling: 'adjacent simulation cells evaluate the same physical face coordinate even when grids are non-commensurate',
        solver: 'shared-face aperture-weighted finite-volume approximation',
        geometricModeIsSupersampledOccupancyNotExactClipping:
          metrics.collisionFaceApertureMode === 'geometric-supersampled',
        geometricContourModeUsesPlaneSegmentsAndEvenOddScanlines:
          metrics.collisionFaceApertureMode === 'geometric-contour',
        geometricContourModeIsExactOnXIntervalsButQuadratureSampledOnRows:
          metrics.collisionFaceApertureMode === 'geometric-contour',
        geometricCutCellModeUsesSharedPolygonFacesAndDivergenceVolumes:
          metrics.collisionFaceApertureMode === 'geometric-cutcell',
        geometricCellVolumes: {
          method: metrics.collisionGeometricCellVolumeMethod,
          reliable: metrics.collisionGeometricCellVolumeReliable,
          triangleCellTests: metrics.collisionGeometricCellVolumeTriangleCellTests,
          partialCells: metrics.collisionGeometricCellVolumePartialCellCount,
          inconsistentCells: metrics.collisionGeometricCellVolumeInconsistentCellCount,
          clampedCells: metrics.collisionGeometricCellVolumeClampedCellCount,
          meanAxisSpread: metrics.collisionGeometricCellVolumeMeanAxisSpread,
          maximumAxisSpread: metrics.collisionGeometricCellVolumeMaximumAxisSpread,
          globalVolumeRelativeError: metrics.collisionGeometricCellVolumeRelativeError,
          orientationFlipped: metrics.collisionGeometricCellVolumeOrientationFlipped,
          consensus: 'median of independent X/Y/Z divergence-theorem volume estimates',
          reliabilityRequirement: 'closed, consistently oriented manifold triangle soup contained in the collision domain',
        },
        geometricFaceBooleanReconstruction: {
          method: metrics.collisionGeometricFaceFractionMethod,
          polygonBooleanMethod: metrics.collisionGeometricFacePolygonBooleanMethod,
          segmentPairTests: metrics.collisionGeometricFaceBooleanSegmentPairTests,
          coplanarOverlapFaces: metrics.collisionGeometricFaceCoplanarOverlapFaceCount,
          coplanarUnionAreaSaved: metrics.collisionGeometricFaceCoplanarUnionAreaSaved,
          contourCoplanarOverlapArea: metrics.collisionGeometricFaceContourCoplanarOverlapArea,
          facesDifferentFromLegacySignedClamp:
            metrics.collisionGeometricFaceLegacyDifferenceFaceCount,
          maximumLegacyAbsoluteDifference:
            metrics.collisionGeometricFaceLegacyMaximumDifference,
          fillRule: 'even-odd contours OR Boolean union of coplanar polygons',
        },
        packedRgba8Consistency: {
          method: metrics.collisionGeometricPackedConsistencyMethod,
          reliable: metrics.collisionGeometricPackedConsistencyReliable,
          faceMaximumAbsoluteError: metrics.collisionGeometricPackedFaceMaximumError,
          fluidFractionMaximumAbsoluteError: metrics.collisionGeometricPackedFluidMaximumError,
          pressureOracleExecuted:
            metrics.collisionGeometricPackedPressureOracleExecuted,
          pressureOracleCellCount:
            metrics.collisionGeometricPackedPressureOracleCellCount,
          pressureOracleMaximumCells:
            metrics.collisionGeometricPackedPressureOracleMaximumCells,
          manufacturedPressureResidualL2:
            metrics.collisionGeometricPackedPressureResidualL2,
          manufacturedPressureResidualLInf:
            metrics.collisionGeometricPackedPressureResidualLInf,
          negativeDomainBoundaryMismatchCount:
            metrics.collisionGeometricPackedNegativeBoundaryMismatchCount,
          format: 'RGBA8 positive shared faces + cell fluid fraction',
        },
      },
      leakRisk: metrics.collisionLeakRisk,
      components: {
        sourceSolid: metrics.collisionSourceSolidComponentCount,
        solid: metrics.collisionSolidComponentCount,
        surface: metrics.collisionSurfaceComponentCount,
        interior: metrics.collisionInteriorComponentCount,
        largestSolidVoxelCount: metrics.collisionLargestSolidComponentVoxelCount,
        removed: metrics.collisionRemovedComponentCount,
        removedVoxelCount: metrics.collisionRemovedVoxelCount,
        isolatedSurfaceVoxels: metrics.collisionIsolatedSurfaceVoxelCount,
      },
      distanceMethod: metrics.collisionDistanceMethod,
      minimumCellSize: metrics.collisionMinimumCellSize,
      distanceBandWorld: metrics.collisionDistanceBandWorld,
      buildMilliseconds: metrics.collisionBuildMilliseconds,
      timings: {
        extractionMilliseconds: metrics.collisionExtractionMilliseconds,
        hashMilliseconds: metrics.collisionHashMilliseconds,
        cacheRestoreMilliseconds: metrics.collisionCacheRestoreMilliseconds,
        voxelizationMilliseconds: metrics.collisionVoxelizationMilliseconds,
        cpuUploadMilliseconds: metrics.collisionUploadMilliseconds,
      },
      cache: {
        algorithm: 'SHA-256 request key plus in-memory LRU',
        hit: metrics.collisionCacheHit,
        key: metrics.collisionCacheKey,
        entries: metrics.collisionCacheEntries,
        usedMiB: metrics.collisionCacheMiB,
        budgetMiB: metrics.collisionCacheBudgetMiB,
        hits: metrics.collisionCacheHits,
        misses: metrics.collisionCacheMisses,
        evictions: metrics.collisionCacheEvictions,
      },
      revision: metrics.collisionRevision,
      warnings: metrics.collisionWarnings,
      fillMode: controls.collisionFillMode,
      shellThickness: controls.collisionShellThickness,
      morphologicalClosingIterations: controls.collisionClosingIterations,
      closingChangedVoxelCount: metrics.collisionClosingChangedVoxelCount,
      minimumComponentVoxels: controls.collisionMinimumComponentVoxels,
      distanceBand: controls.collisionDistanceBand,
      tangentialSlip: controls.collisionSlip,
      subVoxelPushOut: controls.collisionPushOut,
      minimumFluidFraction: controls.collisionMinimumFluidFraction,
      motion: {
        requestedMode: metrics.collisionMotionRequestedMode,
        active: metrics.collisionMotionActive,
        method: metrics.collisionMotionMethod,
        apertureMethod: metrics.collisionMotionApertureMethod,
        emitterId: metrics.collisionMotionEmitterId,
        referenceCollisionRevision: metrics.collisionMotionReferenceRevision,
        currentLinearVelocity: metrics.collisionMotionLinearVelocity,
        currentAngularVelocity: metrics.collisionMotionAngularVelocity,
        currentLinearSpeed: metrics.collisionMotionLinearSpeed,
        currentAngularSpeed: metrics.collisionMotionAngularSpeed,
        linearVelocityClamped: metrics.collisionMotionLinearVelocityClamped,
        angularVelocityClamped: metrics.collisionMotionAngularVelocityClamped,
        maximumLinearSpeed: controls.collisionMaximumLinearSpeed,
        maximumAngularSpeed: controls.collisionMaximumAngularSpeed,
        wallCoupling: metrics.collisionMotionWallCoupling,
        usesWarpedSdfApertures: metrics.collisionMotionUsesWarpedSdfApertures,
        fallbackReason: metrics.collisionMotionFallbackReason,
        supportedTransform: 'translation plus rotation with constant uniform scale',
        unsupportedTransform: 'non-uniform or changing scale triggers voxel-field rebuild',
        velocityBoundary: 'linear velocity plus angular velocity cross radius, applied relative to the wall',
        pressureFluxBoundary: 'closed-face flux follows moving-wall velocity',
      },
      voxelizer: 'yielding main-thread triangle extraction plus CPU worker SAT, flood fill, morphology, component analysis and separable Euclidean EDT',
      solverIntegration: {
        solidAwareBacktrace: true,
        solidAwareDivergence: true,
        pressureNeumannApproximation: true,
        normalVelocitySuppression: true,
        sdfBacktracePushOut: true,
        fractionalSolidWeighting: true,
        smallCellStabilizationMode: metrics.collisionSmallCellStabilization,
        experimentalPressureRhsRedistribution:
          metrics.collisionSmallCellStabilization === 'redistribute-rhs'
          || metrics.collisionSmallCellStabilization === 'redistribute-rhs-ownership',
        pressureRhsRedistributionMethod: metrics.collisionSmallCellRedistributionMethod,
        pressureRhsRedistributionAddsOneComputePass: true,
        experimentalGeometricCellVolumeFractions:
          metrics.collisionFaceApertureMode === 'geometric-cutcell',
        optionalNoSlipBlend: true,
        cutCells: false,
        movingSolids: metrics.collisionMotionActive,
        movingSolidMode: metrics.collisionMotionRequestedMode,
        movingSolidMethod: metrics.collisionMotionMethod,
      },
    },
    collisionValidation: collisionValidation
      ? {
          ...collisionValidation,
          staleAgainstCurrentCollisionRevision:
            collisionValidation.collisionRevision !== metrics.collisionRevision,
        }
      : null,
    browserBaseline: browserBaseline
      ? {
          ...browserBaseline,
          currentQuality: quality,
          currentCollisionRevision: metrics.collisionRevision,
          staleAgainstCurrentRuntime:
            browserBaseline.quality !== quality
            || (browserBaseline.collision !== null
              && browserBaseline.collision.collisionRevision !== metrics.collisionRevision),
        }
      : null,
    apertureCalibration: apertureCalibration
      ? {
          ...apertureCalibration,
          currentQuality: quality,
          currentCollisionRevision: metrics.collisionRevision,
          currentPressureIterations: controls.pressureIterations,
          currentFixture: apertureCalibrationFixture,
          staleAgainstCurrentRuntime: !volumeApertureCalibrationMatchesCurrentRuntime(
            apertureCalibration,
            controls,
            metrics,
            quality,
            apertureCalibrationFixture,
          ),
        }
      : null,
    geometricApertureReference: geometricApertureReference
      ? {
          ...geometricApertureReference,
          currentCollisionRevision: metrics.collisionRevision,
          currentRequestedMode: metrics.collisionFaceApertureRequestedMode,
          currentActiveMode: metrics.collisionFaceApertureMode,
          currentMethod: metrics.collisionFaceApertureMethod,
          currentFallbackApplied: metrics.collisionFaceApertureFallbackApplied,
          currentFallbackReason: metrics.collisionFaceApertureFallbackReason,
          staleAgainstCurrentRuntime:
            geometricApertureReference.collisionRevision !== metrics.collisionRevision
            || geometricApertureReference.activeSolver.requestedMode
              !== metrics.collisionFaceApertureRequestedMode
            || geometricApertureReference.activeSolver.activeMode
              !== metrics.collisionFaceApertureMode
            || geometricApertureReference.activeSolver.method
              !== metrics.collisionFaceApertureMethod,
        }
      : null,
    smallCellConservationStudy: smallCellStudy
      ? {
          ...smallCellStudy,
          currentCollisionRevision: metrics.collisionRevision,
          currentRequestedMode: metrics.collisionFaceApertureRequestedMode,
          currentActiveMode: metrics.collisionFaceApertureMode,
          currentMethod: metrics.collisionFaceApertureMethod,
          activeSolverSmallCellStabilization: metrics.collisionSmallCellStabilization,
          activeSolverStillUsesMinimumFluidFractionClamp:
            metrics.collisionSmallCellStabilization === 'clamp',
          activeSolverUsesExperimentalPressureRhsRedistribution:
            metrics.collisionSmallCellStabilization === 'redistribute-rhs'
            || metrics.collisionSmallCellStabilization === 'redistribute-rhs-ownership',
          cpuReferenceMatchesActiveGpuAlgorithm: false,
          staleAgainstCurrentRuntime:
            smallCellStudy.collisionRevision !== metrics.collisionRevision
            || smallCellStudy.faceApertureRequestedMode
              !== metrics.collisionFaceApertureRequestedMode
            || smallCellStudy.faceApertureActiveMode
              !== metrics.collisionFaceApertureMode
            || smallCellStudy.faceApertureMethod
              !== metrics.collisionFaceApertureMethod,
        }
      : null,
    smallCellGpuRhsDiagnostic: smallCellGpuRhsDiagnostic
      ? {
          ...smallCellGpuRhsDiagnostic,
          currentCollisionRevision: metrics.collisionRevision,
          currentRequestedMode: metrics.collisionFaceApertureRequestedMode,
          currentActiveMode: metrics.collisionFaceApertureMode,
          currentMethod: metrics.collisionFaceApertureMethod,
          currentMinimumFluidFraction: controls.collisionMinimumFluidFraction,
          currentMinimumOpenFace: controls.collisionSmallCellMinimumOpenFace,
          currentRedistributionStrength: controls.collisionSmallCellRedistributionStrength,
          currentPressureIterations: Math.max(
            2,
            Math.min(16, Math.round(controls.pressureIterations / 2) * 2),
          ),
          staleAgainstCurrentRuntime:
            smallCellGpuRhsDiagnostic.collisionRevision !== metrics.collisionRevision
            || smallCellGpuRhsDiagnostic.faceApertureRequestedMode
              !== metrics.collisionFaceApertureRequestedMode
            || smallCellGpuRhsDiagnostic.faceApertureActiveMode
              !== metrics.collisionFaceApertureMode
            || smallCellGpuRhsDiagnostic.faceApertureMethod
              !== metrics.collisionFaceApertureMethod
            || Math.abs(
              smallCellGpuRhsDiagnostic.parameters.minimumFluidFraction
                - controls.collisionMinimumFluidFraction,
            ) > 1e-6
            || Math.abs(
              smallCellGpuRhsDiagnostic.parameters.minimumOpenFace
                - controls.collisionSmallCellMinimumOpenFace,
            ) > 1e-6
            || Math.abs(
              smallCellGpuRhsDiagnostic.parameters.redistributionStrength
                - controls.collisionSmallCellRedistributionStrength,
            ) > 1e-6
            || smallCellGpuRhsDiagnostic.parameters.pressureIterations
              !== Math.max(
                2,
                Math.min(16, Math.round(controls.pressureIterations / 2) * 2),
              ),
        }
      : null,
    pressureConvergenceDiagnostic: pressureConvergenceDiagnostic
      ? {
          ...pressureConvergenceDiagnostic,
          currentCollisionRevision: metrics.collisionRevision,
          currentRequestedMode: metrics.collisionFaceApertureRequestedMode,
          currentActiveMode: metrics.collisionFaceApertureMode,
          currentMethod: metrics.collisionFaceApertureMethod,
          currentSmallCellStabilizationMode: controls.collisionSmallCellStabilization,
          currentMinimumFluidFraction: controls.collisionMinimumFluidFraction,
          currentSimulationTime: metrics.simulatedSeconds,
          staleAgainstCurrentRuntime:
            pressureConvergenceDiagnostic.collisionRevision !== metrics.collisionRevision
            || pressureConvergenceDiagnostic.faceApertureRequestedMode
              !== metrics.collisionFaceApertureRequestedMode
            || pressureConvergenceDiagnostic.faceApertureActiveMode
              !== metrics.collisionFaceApertureMode
            || pressureConvergenceDiagnostic.faceApertureMethod
              !== metrics.collisionFaceApertureMethod
            || pressureConvergenceDiagnostic.smallCellStabilizationMode
              !== controls.collisionSmallCellStabilization
            || Math.abs(
              pressureConvergenceDiagnostic.parameters.minimumFluidFraction
                - controls.collisionMinimumFluidFraction,
            ) > 1e-6
            || Math.abs(
              pressureConvergenceDiagnostic.simulationTime
                - metrics.simulatedSeconds,
            ) > 1e-5,
        }
      : null,
    rigidMotionBoundaryDiagnostic: rigidMotionBoundaryDiagnostic
      ? {
          ...rigidMotionBoundaryDiagnostic,
          currentCollisionRevision: metrics.collisionRevision,
          currentReferenceCollisionRevision: metrics.collisionMotionReferenceRevision,
          currentEmitterId: metrics.collisionMotionEmitterId,
          currentMotionRequestedMode: metrics.collisionMotionRequestedMode,
          currentMotionActive: metrics.collisionMotionActive,
          currentWallCoupling: controls.collisionWallCoupling,
          currentSlip: controls.collisionSlip,
          staleAgainstCurrentRuntime:
            rigidMotionBoundaryDiagnostic.collisionRevision !== metrics.collisionRevision
            || rigidMotionBoundaryDiagnostic.referenceCollisionRevision
              !== metrics.collisionMotionReferenceRevision
            || rigidMotionBoundaryDiagnostic.emitterId !== metrics.collisionMotionEmitterId
            || metrics.collisionMotionRequestedMode !== 'selected-rigid'
            || Math.abs(
              rigidMotionBoundaryDiagnostic.motion.wallCoupling
                - controls.collisionWallCoupling,
            ) > 1e-6
            || Math.abs(
              rigidMotionBoundaryDiagnostic.motion.slip - controls.collisionSlip,
            ) > 1e-6,
        }
      : null,
    rigidMotionCampaign: rigidMotionCampaign
      ? {
          ...rigidMotionCampaign,
          currentSelectedEmitterId: metrics.selectedEmitterId,
          currentCollisionRevision: metrics.collisionRevision,
          currentReferenceCollisionRevision: metrics.collisionMotionReferenceRevision,
          historicalAfterSceneRestoration: true,
          staleAgainstCurrentRuntime:
            rigidMotionCampaign.emitterId !== metrics.selectedEmitterId,
        }
      : null,
    emitterScene: {
      ...emitterScene,
      maximumEmitters: emitterScene.maxEmitters,
      globalSampleCapacity: emitterScene.sampleCapacity,
      allocationPolicy: 'deterministic water-filling with a minimum fair share when possible',
      sharedSurfaceSampleBuffer: true,
      oneSharedAtomicAccumulator: true,
      oneSharedResolvePassPerSubstep: true,
      filesAreLocalOnly: true,
      meshoptSupported: true,
      dracoSupported: false,
      ktx2Supported: false,
      samplingSeed: '0x5f3759df xor stable emitter id hash',
      emitters: emitterScene.emitters.map((emitter) => {
        // Runtime report schema 25 predates F5b. Q0 will version material
        // instrumentation explicitly; do not extend this serialized schema by
        // accidentally spreading author-only scene state into it.
        const { material, ...runtimeEmitter } = emitter;
        void material;
        return {
          ...runtimeEmitter,
          lifecycleState: emitter.lifecycle,
          model: {
            ...emitter.model,
            surfaceAreaIsMeasuredAfterImportNormalization: true,
          },
        };
      }),
      accumulation: {
        type: 'uint32 fixed-point atomics',
        multiplier: 250_000,
        resolvedPerVoxelPerSubstep: true,
      },
    },
    timeline: {
      enabled: controls.timelineEnabled,
      currentSimulationTime: emitterScene.timelineTime,
      clearEnabled: controls.timelineClearEnabled,
      clearAt: controls.timelineClearAt,
      clearTriggered: emitterScene.timelineClearTriggered,
      clock: 'fixed-step simulated time',
    },
    controls,
    metrics,
    fieldMigration: metrics.fieldMigration,
    interpretation: {
      cpuTimingsOnly: metrics.gpuTimingStatus !== 'active',
      gpuTimingAvailable: metrics.gpuTimingStatus === 'active',
      gpuTimingStatus: metrics.gpuTimingStatus,
      gpuTimingResolution:
        'Three.js WebGPU timestamp-query pools, resolved asynchronously about every 150 ms',
      gpuTimingCaveat:
        'Compute and render totals are diagnostic aggregates; they are not guaranteed to describe the same presentation frame.',
      userTriggeredFieldReadback: true,
      perFrameGpuReadback: false,
      timestampReadbackIsLowFrequency: true,
      memoryIsEstimated: true,
      physicalCombustion: false,
      collisionVoxelizationIsApproximate: true,
      collisionDistanceIsNotEuclidean: false,
      collisionDistanceIsExactForVoxelBoundarySites: true,
      collisionDistanceIsNotExactToOriginalTriangles: true,
      collisionFractionIsHeuristicNotGeometricCutCell:
        metrics.collisionFaceApertureMode !== 'geometric-cutcell',
      collisionFaceAperturesAreStoredExplicitlyAndShared: true,
      collisionFaceAperturesAreLinearlyReprojectedAcrossGridResolutions: true,
      collisionFaceReprojectionPreservesSharedCoordinatesButIsNotConservativeClipping: true,
      collisionFaceApertureRequestedMode: metrics.collisionFaceApertureRequestedMode,
      collisionFaceApertureMode: metrics.collisionFaceApertureMode,
      collisionFaceApertureFallbackApplied: metrics.collisionFaceApertureFallbackApplied,
      collisionFaceApertureFallbackReason: metrics.collisionFaceApertureFallbackReason,
      collisionSdfAperturesAreHeuristicNotTriangleClipping:
        metrics.collisionFaceApertureMode === 'sdf',
      collisionGeometricAperturesUseTwoTimesOccupancySupersampling:
        metrics.collisionFaceApertureMode === 'geometric-supersampled',
      collisionGeometricAperturesAreNotExactTriangleFaceClipping:
        metrics.collisionFaceApertureMode === 'geometric-supersampled',
      collisionContourAperturesUseTrianglePlaneContours:
        metrics.collisionFaceApertureMode === 'geometric-contour',
      collisionContourAperturesUseEightRowScanlineQuadrature:
        metrics.collisionFaceApertureMode === 'geometric-contour',
      collisionContourAperturesIgnoreOpenOrNonManifoldComponents:
        metrics.collisionFaceApertureMode === 'geometric-contour',
      collisionContourAperturesFallbackToSdfWhenReferenceIsUnreliable:
        metrics.collisionFaceApertureRequestedMode === 'geometric-contour'
        && metrics.collisionFaceApertureFallbackApplied,
      collisionGeometricCutCellUsesSharedPolygonFaceFractions:
        metrics.collisionFaceApertureMode === 'geometric-cutcell',
      collisionGeometricCutCellUsesDivergenceTheoremCellVolumes:
        metrics.collisionFaceApertureMode === 'geometric-cutcell',
      collisionGeometricCutCellUsesThreeAxisMedianConsensus:
        metrics.collisionFaceApertureMode === 'geometric-cutcell',
      collisionGeometricCutCellRequiresClosedOrientedManifoldGeometry:
        metrics.collisionFaceApertureRequestedMode === 'geometric-cutcell',
      collisionGeometricCutCellFallbackToSdfWhenReferenceIsUnreliable:
        metrics.collisionFaceApertureRequestedMode === 'geometric-cutcell'
        && metrics.collisionFaceApertureFallbackApplied,
      collisionGeometricCutCellReliable:
        metrics.collisionGeometricCellVolumeReliable,
      collisionGeometricCutCellGlobalVolumeRelativeError:
        metrics.collisionGeometricCellVolumeRelativeError,
      collisionGeometricCutCellUsesExactCoplanarPolygonBooleanUnion:
        metrics.collisionFaceApertureMode === 'geometric-cutcell',
      collisionGeometricCutCellIsNotGeneralMeshBooleanUnion:
        metrics.collisionFaceApertureMode === 'geometric-cutcell',
      collisionGeometricCutCellIsNotProductionConservativeCutCell:
        metrics.collisionFaceApertureMode === 'geometric-cutcell',
      geometricApertureReferenceAvailable: geometricApertureReference !== null,
      geometricApertureReferenceIsUserTriggered: true,
      geometricApertureReferencePerFrameReadback: false,
      geometricApertureReferenceComparesSdfAndActivePackedSolverField: true,
      geometricApertureReferenceStale: geometricApertureReference !== null
        && (geometricApertureReference.collisionRevision !== metrics.collisionRevision
          || geometricApertureReference.activeSolver.requestedMode
            !== metrics.collisionFaceApertureRequestedMode
          || geometricApertureReference.activeSolver.activeMode
            !== metrics.collisionFaceApertureMode
          || geometricApertureReference.activeSolver.method
            !== metrics.collisionFaceApertureMethod),
      activeGeometricContourSolverIsExperimental:
        metrics.collisionFaceApertureMode === 'geometric-contour',
      activeGeometricCutCellSolverIsExperimental:
        metrics.collisionFaceApertureMode === 'geometric-cutcell',
      geometricFaceFractionReferenceUsesSharedFaces: true,
      geometricFaceFractionReferenceMethod:
        'plane-contour-even-odd-boolean-union-shared-face-v2',
      geometricFaceFractionReferenceSolverIntegration: true,
      geometricFaceCoplanarOverlapUsesBooleanUnion: true,
      geometricFaceContourCoplanarCombinationUsesBooleanOr: true,
      geometricPackedRgba8OperatorConsistencyMeasured: true,
      geometricContourSolverMethod: 'plane-contour-even-odd-scanline-8x-v1',
      geometricContourSolverIsScanlineQuadratureNotExactPolygonClipping: true,
      pressureProjectionUsesVariableFaceApertures: true,
      smallCellStabilizationUsesMinimumFluidFraction: true,
      smallCellDefaultStabilizationRemainsClamp: true,
      smallCellGpuPressureRhsRedistributionAvailable: true,
      smallCellGpuPressureRhsRedistributionActive:
        metrics.collisionSmallCellStabilization === 'redistribute-rhs'
        || metrics.collisionSmallCellStabilization === 'redistribute-rhs-ownership',
      smallCellGpuPressureRhsRedistributionMethod:
        metrics.collisionSmallCellRedistributionMethod,
      smallCellGpuPressureRhsRedistributionIsExperimental: true,
      smallCellGpuPressureRhsRedistributionUsesNormalizedOneRingWeights:
        metrics.collisionSmallCellStabilization === 'redistribute-rhs',
      smallCellGpuPressureRhsRedistributionUsesOwnershipCsrGather:
        metrics.collisionSmallCellStabilization === 'redistribute-rhs-ownership',
      smallCellGpuPressureRhsRedistributionPreservesGlobalDiscreteRhsSumInIdealArithmetic: true,
      smallCellGpuPressureRhsRedistributionStillUsesMinimumFluidFractionClamp: true,
      smallCellGpuPressureRhsRedistributionIsNotFullStateRedistribution: true,
      smallCellGpuPressureRhsRedistributionDoesNotRedistributeScalarsOrMomentum: true,
      smallCellGpuPressureRhsRedistributionHasNoBrowserValidationYet: true,
      smallCellGpuRhsDiagnosticAvailable: smallCellGpuRhsDiagnostic !== null,
      smallCellGpuRhsDiagnosticIsUserTriggered: true,
      smallCellGpuRhsDiagnosticPerFrameReadback: false,
      smallCellGpuRhsDiagnosticUsesSamePreProjectionVelocityForBothModes: true,
      smallCellGpuRhsDiagnosticResamplesPackedCollisionFieldToFluidGrid: true,
      smallCellGpuRhsDiagnosticUsesRgba16FloatReadback: true,
      smallCellGpuRhsDiagnosticRestoresPressureState: true,
      smallCellGpuRhsDiagnosticComparesGpuOutputWithCpuOneRingMirror: true,
      smallCellGpuRhsDiagnosticMeasuresPressureResidual: true,
      smallCellGpuRhsDiagnosticDoesNotProveGeneratedWgslParity: true,
      smallCellGpuRhsDiagnosticDoesNotProveLocalCutCellConservation: true,
      smallCellGpuRhsDiagnosticDoesNotImplementFullWeightedStateRedistribution: true,
      pressureConvergenceDiagnosticAvailable: pressureConvergenceDiagnostic !== null,
      pressureConvergenceDiagnosticIsUserTriggered: true,
      pressureConvergenceDiagnosticPerFrameReadback: false,
      pressureConvergenceDiagnosticUsesSameDivergenceForEveryIterationCount: true,
      pressureConvergenceDiagnosticUsesSamePressureWarmStartForEveryIterationCount: true,
      pressureConvergenceDiagnosticRestoresPressureState: true,
      pressureConvergenceDiagnosticUsesRgba16FloatReadback: true,
      pressureConvergenceDiagnosticRecommendationIsHeuristic: true,
      pressureConvergenceDiagnosticIsStateSpecific: true,
      pressureConvergenceDiagnosticDoesNotProveGeneratedWgslParity: true,
      pressureConvergenceDiagnosticDoesNotProveScientificAccuracy: true,
      smallCellStateRedistributionReferenceAvailable: true,
      smallCellStateRedistributionReferenceIsUserTriggered: true,
      smallCellStateRedistributionReferenceUsesOverlappingNeighborhoods: true,
      smallCellStateRedistributionReferenceUsesEqualOwnershipWeights: true,
      smallCellStateRedistributionReferenceIsCpuOracleOnly: true,
      smallCellStateRedistributionReferenceIsDistinctFromActiveGpuStabilization: true,
      smallCellStateRedistributionReferenceIsNotFullProductionSrd: true,
      smallCellStateRedistributionReferenceIsNotConservativeAdvection: true,
      smallCellStateRedistributionReferencePerFrameReadback: false,
      smallCellConservationStudyAvailable: smallCellStudy !== null,
      collisionFieldIsStaticBetweenRebuilds:
        metrics.collisionMotionRequestedMode === 'static',
      selectedRigidCollisionMotionAvailable: true,
      selectedRigidCollisionMotionActive: metrics.collisionMotionActive,
      selectedRigidCollisionMotionMethod: metrics.collisionMotionMethod,
      selectedRigidCollisionApertureMethod: metrics.collisionMotionApertureMethod,
      selectedRigidCollisionUsesReferenceFieldWarp: metrics.collisionMotionActive,
      selectedRigidCollisionUsesMovingWallVelocity: metrics.collisionMotionActive,
      selectedRigidCollisionSupportsTranslationAndRotationOnly: true,
      selectedRigidCollisionSupportsChangingScale: false,
      selectedRigidCollisionSupportsOneSelectedEmitterOnly: true,
      selectedRigidCollisionUsesWarpedSdfAperturesNotRotatedPackedFaces:
        metrics.collisionMotionUsesWarpedSdfApertures,
      selectedRigidCollisionIsExperimental: true,
      selectedRigidCollisionHasNoBrowserValidationYet: true,
      rigidMotionBoundaryDiagnosticAvailable: rigidMotionBoundaryDiagnostic !== null,
      rigidMotionBoundaryDiagnosticIsUserTriggered: true,
      rigidMotionBoundaryDiagnosticPerFrameReadback: false,
      rigidMotionBoundaryDiagnosticUsesWarpedReferenceSdf: true,
      rigidMotionBoundaryDiagnosticUsesFluidMinusCoupledWallVelocity: true,
      rigidMotionBoundaryDiagnosticFluxIsSampledAreaEstimate: true,
      rigidMotionBoundaryDiagnosticIsNotExactMovingCutCellIntegration: true,
      rigidMotionBoundaryDiagnosticDoesNotProvideTwoWayRigidBodyCoupling: true,
      rigidMotionCampaignAvailable: rigidMotionCampaign !== null,
      rigidMotionCampaignIsUserTriggered: true,
      rigidMotionCampaignPerFrameReadback: false,
      rigidMotionCampaignUsesSimulationTimeTrajectory: true,
      rigidMotionCampaignSamplesRepeatedRelativeWallDiagnostics: true,
      rigidMotionCampaignRestoresSceneAndOptionalFields: true,
      rigidMotionCampaignThresholdsAreProvisional: true,
      rigidMotionCampaignDoesNotProvideExactMovingCutCells: true,
      rigidMotionCampaignDoesNotProvideTwoWayRigidBodyCoupling: true,
      collisionMorphologyCanAlterTopology: controls.collisionClosingIterations > 0,
      collisionSmallComponentFilterCanRemoveGeometry:
        controls.collisionMinimumComponentVoxels > 0,
      collisionCacheIsSessionLocalAndNonPersistent: true,
      collisionValidationIsUserTriggeredOnly: true,
      collisionValidationPerFrameReadback: false,
      collisionValidationFluxIsSampledEstimate: true,
      collisionValidationInterfaceUsesSdfReconstruction: true,
      collisionValidationCutCellConservation: false,
      collisionValidationAvailable: collisionValidation !== null,
      collisionValidationStale: collisionValidation !== null
        && collisionValidation.collisionRevision !== metrics.collisionRevision,
      browserBaselineAvailable: browserBaseline !== null,
      browserBaselineOutcome: browserBaseline?.outcome ?? null,
      browserBaselinePerformanceThresholdsCalibrated: false,
      browserBaselineCanBeAutomatedByQuery: true,
      apertureCalibrationAvailable: apertureCalibration !== null,
      apertureCalibrationThresholdsAreProvisional: true,
      apertureCalibrationRecommendationIsHeuristic: true,
      aperturePressureOracleAvailable: true,
      faceTriangleClippingPrototypeAvailableButInactive: true,
      faceTriangleClippingReferenceAvailableAndUserTriggered: true,
      extinctionModel: 'per-emitter injection envelope plus cooling and dissipation only',
      lifecycleStates: ['off', 'igniting', 'burning', 'extinguishing'],
      tessellationIndependentEmissionIntent: true,
      emitterBoundsAreMeasuredInWorldSpace: true,
      interactiveDomainResizeReinterpretsExistingVoxelAddresses: true,
      interactiveDomainResizeIsNotConservative: true,
      qualityProfileFieldMigrationMode: fieldMigrationMode,
      qualityProfileFieldMigrationIsConservative: fieldMigrationMode === 'conservative',
      qualityProfileFieldMigrationIsNotConservative: fieldMigrationMode !== 'conservative',
      fieldMigrationMassReportAvailable: metrics.fieldMigration !== null,
      diagnosticView: controls.debugView,
      diagnosticSlice: controls.debugView === 'beauty'
        ? null
        : {
            axis: controls.sliceAxis,
            position: controls.slicePosition,
            gain: controls.diagnosticGain,
            referenceGrid: controls.diagnosticGrid,
          },
    },
  });
}
