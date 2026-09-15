import {
  VOLUME_QUALITY_VALUES,
  type GpuCapabilitySnapshot,
  type VolumeBrowserBaselineCheck,
  type VolumeBrowserBaselineFixture,
  type VolumeBrowserBaselineOptions,
  type VolumeBrowserBaselineOutcome,
  type VolumeBrowserBaselineReport,
  type VolumeBrowserBaselineRuntimeSample,
  type VolumeBrowserBaselineRuntimeSummary,
  type VolumeCollisionValidationReport,
  type VolumeMetrics,
  type VolumeQuality,
} from '../types.ts';
import { FLAME_LAB_VERSION } from '../version.ts';

export const VOLUME_BROWSER_BASELINE_SCHEMA_VERSION = 1 as const;

export type VolumeBrowserBaselinePreset = 'quick' | 'standard' | 'stress' | 'soak';

export interface VolumeBrowserBaselineAutoRun {
  quality: VolumeQuality;
  preset: VolumeBrowserBaselinePreset;
  options: VolumeBrowserBaselineOptions;
  autoDownload: boolean;
}

export interface CreateVolumeBrowserBaselineReportInput {
  quality: VolumeQuality;
  fixture: VolumeBrowserBaselineFixture;
  options: VolumeBrowserBaselineOptions;
  startedAt: string;
  finishedAt: string;
  collision: VolumeCollisionValidationReport | null;
  runtimeSamples: VolumeBrowserBaselineRuntimeSample[];
  runtimeStart: Pick<VolumeMetrics, 'simulatedSeconds' | 'droppedSimulationSeconds' | 'overloadFrames'>;
  runtimeEnd: VolumeMetrics;
  fixtureMetrics: VolumeMetrics;
  capture: {
    available: boolean;
    mimeType: string | null;
    byteLength: number;
    sha256: string | null;
  };
  restoration: VolumeBrowserBaselineReport['restoration'];
  runtimeIssues?: string[];
  errors?: string[];
}

const FIXTURES = new Set<VolumeBrowserBaselineFixture>([
  'teapot',
  'closed-cube',
  'open-plane',
  'cracked-box',
  'fragmented-solids',
]);
const QUALITIES = new Set<VolumeQuality>(VOLUME_QUALITY_VALUES);
const PRESETS = new Set<VolumeBrowserBaselinePreset>(['quick', 'standard', 'stress', 'soak']);

export const VOLUME_BROWSER_BASELINE_PRESETS: Record<VolumeBrowserBaselinePreset, Omit<VolumeBrowserBaselineOptions, 'fixture'>> = {
  quick: {
    rebuildIterations: 1,
    warmupSeconds: 2,
    soakSeconds: 5,
    coldCache: true,
    preserveSceneFields: true,
  },
  standard: {
    rebuildIterations: 10,
    warmupSeconds: 3,
    soakSeconds: 20,
    coldCache: true,
    preserveSceneFields: true,
  },
  stress: {
    rebuildIterations: 50,
    warmupSeconds: 3,
    soakSeconds: 60,
    coldCache: true,
    preserveSceneFields: true,
  },
  soak: {
    rebuildIterations: 10,
    warmupSeconds: 3,
    soakSeconds: 600,
    coldCache: true,
    preserveSceneFields: true,
  },
};

function finiteOrZero(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function clampInteger(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, Math.round(finiteOrZero(value))));
}

function clampNumber(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, finiteOrZero(value)));
}

function percentile(values: number[], ratio: number): number {
  const finite = values.filter(Number.isFinite).sort((left, right) => left - right);
  if (finite.length === 0) return 0;
  const index = Math.min(
    finite.length - 1,
    Math.max(0, Math.ceil(ratio * finite.length) - 1),
  );
  return finite[index];
}

function minimum(values: number[]): number {
  const finite = values.filter(Number.isFinite);
  return finite.length > 0 ? Math.min(...finite) : 0;
}

function maximum(values: number[]): number {
  const finite = values.filter(Number.isFinite);
  return finite.length > 0 ? Math.max(...finite) : 0;
}

export function sanitizeVolumeBrowserBaselineOptions(
  input: Partial<VolumeBrowserBaselineOptions> = {},
): VolumeBrowserBaselineOptions {
  const fixture = FIXTURES.has(input.fixture as VolumeBrowserBaselineFixture)
    ? input.fixture as VolumeBrowserBaselineFixture
    : 'closed-cube';
  return {
    fixture,
    rebuildIterations: clampInteger(input.rebuildIterations ?? 10, 1, 50),
    warmupSeconds: clampNumber(input.warmupSeconds ?? 3, 0.5, 30),
    soakSeconds: clampNumber(input.soakSeconds ?? 20, 1, 600),
    coldCache: input.coldCache !== false,
    preserveSceneFields: input.preserveSceneFields !== false,
  };
}

export function createVolumeBrowserBaselineOptions(
  preset: VolumeBrowserBaselinePreset,
  fixture: VolumeBrowserBaselineFixture,
): VolumeBrowserBaselineOptions {
  return sanitizeVolumeBrowserBaselineOptions({
    ...VOLUME_BROWSER_BASELINE_PRESETS[preset],
    fixture,
  });
}

function parseOptionalFiniteNumber(value: string | null): number | null {
  if (value === null || value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseVolumeBrowserBaselineQuery(
  search: string,
): VolumeBrowserBaselineAutoRun | null {
  const parameters = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  const requested = parameters.get('flameBaseline');
  if (!requested) return null;
  const preset = PRESETS.has(requested as VolumeBrowserBaselinePreset)
    ? requested as VolumeBrowserBaselinePreset
    : 'quick';
  const requestedFixture = parameters.get('fixture') as VolumeBrowserBaselineFixture | null;
  const fixture = requestedFixture && FIXTURES.has(requestedFixture)
    ? requestedFixture
    : 'closed-cube';
  const requestedQuality = parameters.get('quality') as VolumeQuality | null;
  const quality = requestedQuality && QUALITIES.has(requestedQuality)
    ? requestedQuality
    : 'safe';
  const defaults = createVolumeBrowserBaselineOptions(preset, fixture);
  const iterations = parseOptionalFiniteNumber(parameters.get('iterations'));
  const warmup = parseOptionalFiniteNumber(parameters.get('warmup'));
  const soak = parseOptionalFiniteNumber(parameters.get('soak'));
  return {
    quality,
    preset,
    options: sanitizeVolumeBrowserBaselineOptions({
      ...defaults,
      rebuildIterations: iterations ?? defaults.rebuildIterations,
      warmupSeconds: warmup ?? defaults.warmupSeconds,
      soakSeconds: soak ?? defaults.soakSeconds,
      coldCache: parameters.get('coldCache') !== '0',
      preserveSceneFields: parameters.get('preserveFields') !== '0',
    }),
    autoDownload: parameters.get('autoDownload') === '1',
  };
}

export function captureVolumeBrowserEnvironment(
  metrics: VolumeMetrics,
): VolumeBrowserBaselineReport['environment'] {
  const browserNavigator = typeof navigator !== 'undefined'
    ? navigator as Navigator & { deviceMemory?: number }
    : null;
  return {
    secureContext: typeof window !== 'undefined' ? window.isSecureContext : false,
    userAgent: browserNavigator?.userAgent ?? 'unknown',
    language: browserNavigator?.language ?? 'unknown',
    hardwareConcurrency: browserNavigator?.hardwareConcurrency ?? null,
    deviceMemoryGiB: browserNavigator?.deviceMemory ?? null,
    capabilities: metrics.capabilities,
    viewport: {
      width: metrics.canvasWidth,
      height: metrics.canvasHeight,
      pixelRatio: metrics.pixelRatio,
    },
  };
}

export function createVolumeBrowserBaselineRuntimeSample(
  metrics: VolumeMetrics,
  wallSeconds: number,
): VolumeBrowserBaselineRuntimeSample {
  return {
    wallSeconds,
    simulatedSeconds: metrics.simulatedSeconds,
    fps: metrics.fps,
    frameCpuMs: metrics.frameCpuMs,
    frameCpuP95Ms: metrics.frameCpuP95Ms,
    simulationCpuMs: metrics.simulationCpuMs,
    simulationCpuP95Ms: metrics.simulationCpuP95Ms,
    renderCpuMs: metrics.renderCpuMs,
    renderCpuP95Ms: metrics.renderCpuP95Ms,
    gpuTimingStatus: metrics.gpuTimingStatus,
    gpuComputeMs: metrics.gpuComputeMs,
    gpuComputeP95Ms: metrics.gpuComputeP95Ms,
    gpuRenderMs: metrics.gpuRenderMs,
    gpuRenderP95Ms: metrics.gpuRenderP95Ms,
    droppedSimulationSeconds: metrics.droppedSimulationSeconds,
    overloadFrames: metrics.overloadFrames,
    collisionStatus: metrics.collisionStatus,
    collisionRevision: metrics.collisionRevision,
    collisionSolidVoxelCount: metrics.collisionSolidVoxelCount,
  };
}

export function summarizeVolumeBrowserBaselineRuntime(
  samples: VolumeBrowserBaselineRuntimeSample[],
  requestedSoakSeconds: number,
  start: Pick<VolumeMetrics, 'simulatedSeconds' | 'droppedSimulationSeconds' | 'overloadFrames'>,
  end: VolumeMetrics,
): VolumeBrowserBaselineRuntimeSummary {
  const fps = samples.reduce<number[]>((values, sample) => {
    if (sample.fps > 0) values.push(sample.fps);
    return values;
  }, []);
  const collisionRevisions = samples.map((sample) => sample.collisionRevision);
  const solidCounts = samples.map((sample) => sample.collisionSolidVoxelCount);
  const completedSoakSeconds = samples.length > 0
    ? Math.max(...samples.map((sample) => sample.wallSeconds))
    : 0;
  return {
    sampleCount: samples.length,
    requestedSoakSeconds,
    completedSoakSeconds,
    simulationSecondsAdvanced: Math.max(0, end.simulatedSeconds - start.simulatedSeconds),
    fpsMinimum: minimum(fps),
    fpsP50: percentile(fps, 0.5),
    fpsP95: percentile(fps, 0.95),
    frameCpuP95Maximum: maximum(samples.map((sample) => sample.frameCpuP95Ms)),
    simulationCpuP95Maximum: maximum(samples.map((sample) => sample.simulationCpuP95Ms)),
    renderCpuP95Maximum: maximum(samples.map((sample) => sample.renderCpuP95Ms)),
    gpuTimingAvailable: samples.some((sample) => sample.gpuTimingStatus === 'active'),
    gpuComputeP95Maximum: maximum(samples.map((sample) => sample.gpuComputeP95Ms)),
    gpuRenderP95Maximum: maximum(samples.map((sample) => sample.gpuRenderP95Ms)),
    droppedSimulationSecondsDelta: Math.max(
      0,
      end.droppedSimulationSeconds - start.droppedSimulationSeconds,
    ),
    overloadFramesDelta: Math.max(0, end.overloadFrames - start.overloadFrames),
    collisionReadySampleCount: samples.filter((sample) => sample.collisionStatus === 'ready').length,
    collisionRevisionMinimum: minimum(collisionRevisions),
    collisionRevisionMaximum: maximum(collisionRevisions),
    collisionSolidVoxelMinimum: minimum(solidCounts),
    collisionSolidVoxelMaximum: maximum(solidCounts),
  };
}

function makeCheck(
  id: string,
  label: string,
  status: VolumeBrowserBaselineCheck['status'],
  measured: VolumeBrowserBaselineCheck['measured'],
  expected: string,
  detail: string,
): VolumeBrowserBaselineCheck {
  return { id, label, status, measured, expected, detail };
}

function evaluateFixtureGeometry(
  fixture: VolumeBrowserBaselineFixture,
  metrics: VolumeMetrics,
): VolumeBrowserBaselineCheck[] {
  const checks: VolumeBrowserBaselineCheck[] = [];
  if (metrics.collisionSolidVoxelCount <= 0) {
    checks.push(makeCheck(
      'fixture-solid-field',
      'Champ solide non vide',
      'fail',
      metrics.collisionSolidVoxelCount,
      '> 0 voxel solide',
      'La fixture n’a produit aucun obstacle exploitable.',
    ));
    return checks;
  }
  checks.push(makeCheck(
    'fixture-solid-field',
    'Champ solide non vide',
    'pass',
    metrics.collisionSolidVoxelCount,
    '> 0 voxel solide',
    'La fixture est représentée dans la grille collision.',
  ));

  if (fixture === 'closed-cube') {
    const closed = metrics.collisionInteriorVoxelCount > 0
      && metrics.collisionLeakRisk !== 'high';
    checks.push(makeCheck(
      'fixture-closed-volume',
      'Cube fermé reconnu',
      closed ? 'pass' : 'fail',
      `${metrics.collisionInteriorVoxelCount} intérieur(s), risque ${metrics.collisionLeakRisk}`,
      'intérieur > 0 et risque différent de high',
      closed
        ? 'Le flood-fill distingue un intérieur fermé.'
        : 'Le cube fermé est interprété comme ouvert ou sous-résolu.',
    ));
  } else if (fixture === 'open-plane') {
    const open = metrics.collisionInteriorVoxelCount === 0
      || metrics.collisionLeakRisk === 'medium'
      || metrics.collisionLeakRisk === 'high';
    checks.push(makeCheck(
      'fixture-open-surface',
      'Surface ouverte reconnue',
      open ? 'pass' : 'warning',
      `${metrics.collisionInteriorVoxelCount} intérieur(s), risque ${metrics.collisionLeakRisk}`,
      'absence d’intérieur fermé ou risque de fuite signalé',
      open
        ? 'Le plan ouvert ne se présente pas comme un volume fermé fiable.'
        : 'La fermeture discrète a pu créer un volume artificiel.',
    ));
  } else if (fixture === 'cracked-box') {
    const leakDetected = metrics.collisionLeakRisk !== 'none'
      || metrics.collisionInteriorVoxelCount === 0;
    checks.push(makeCheck(
      'fixture-crack-detected',
      'Fissure détectée',
      leakDetected ? 'pass' : 'warning',
      `${metrics.collisionInteriorVoxelCount} intérieur(s), risque ${metrics.collisionLeakRisk}`,
      'risque de fuite ou intérieur absent',
      leakDetected
        ? 'La fente volontaire affecte le diagnostic de fermeture.'
        : 'La résolution ou la fermeture morphologique a pu reboucher la fissure.',
    ));
  } else if (fixture === 'fragmented-solids') {
    const components = Math.max(
      metrics.collisionSourceSolidComponentCount,
      metrics.collisionSolidComponentCount,
    );
    checks.push(makeCheck(
      'fixture-components',
      'Composantes fragmentées',
      components >= 2 ? 'pass' : 'warning',
      components,
      'au moins 2 composantes avant filtrage',
      components >= 2
        ? 'Le solide principal et le fragment déconnecté sont distingués.'
        : 'Le fragment a été fusionné, filtré ou perdu à la résolution active.',
    ));
  }
  return checks;
}

function evaluateCollision(
  collision: VolumeCollisionValidationReport | null,
  options: VolumeBrowserBaselineOptions,
): VolumeBrowserBaselineCheck[] {
  if (!collision) {
    return [makeCheck(
      'collision-report',
      'Rapport collision',
      'fail',
      false,
      'rapport présent',
      'La campagne n’a pas produit de rapport de frontière.',
    )];
  }
  const boundary = collision.boundary;
  const rebuild = collision.rebuild;
  const nonFiniteCount = boundary.nonFiniteVelocityComponentCount
    + boundary.nonFiniteDyeComponentCount
    + boundary.nonFiniteDivergenceSampleCount;
  const expectedMisses = options.coldCache ? 1 : 0;
  const cachePatternStable = rebuild.cacheMisses <= expectedMisses
    && rebuild.completedIterations === options.rebuildIterations;
  const solidCounts = rebuild.samples.map((sample) => sample.solidVoxelCount);
  const minimumSolidCount = solidCounts.length > 0 ? Math.min(...solidCounts) : null;
  const maximumSolidCount = solidCounts.length > 0 ? Math.max(...solidCounts) : null;
  const geometryStable = minimumSolidCount !== null
    && maximumSolidCount !== null
    && minimumSolidCount === maximumSolidCount;
  const checks = [
    makeCheck(
      'collision-report',
      'Rapport collision',
      'pass',
      true,
      'rapport présent',
      'Le readback ponctuel et l’analyse Worker ont terminé.',
    ),
    makeCheck(
      'rebuild-complete',
      'Reconstructions terminées',
      rebuild.completedIterations === options.rebuildIterations ? 'pass' : 'fail',
      rebuild.completedIterations,
      `${options.rebuildIterations} reconstruction(s)`,
      'Toutes les itérations demandées doivent produire un champ ready.',
    ),
    makeCheck(
      'non-finite',
      'Valeurs finies',
      nonFiniteCount === 0 ? 'pass' : 'fail',
      nonFiniteCount,
      '0 valeur non finie',
      'Les champs velocity, dye et divergence ne doivent contenir aucun NaN/Infinity échantillonné.',
    ),
    makeCheck(
      'cache-pattern',
      'Motif cache stable',
      cachePatternStable ? 'pass' : 'fail',
      `${rebuild.cacheHits} hit(s), ${rebuild.cacheMisses} miss`,
      options.coldCache
        ? 'au plus 1 miss froid puis hits'
        : 'aucun miss inattendu',
      'Une signature géométrique stable doit réutiliser le cache après le premier build froid.',
    ),
    makeCheck(
      'geometry-stability',
      'Géométrie déterministe',
      geometryStable ? 'pass' : 'fail',
      geometryStable
        ? solidCounts[0]
        : minimumSolidCount === null || maximumSolidCount === null
          ? 'aucun échantillon'
          : `${minimumSolidCount} → ${maximumSolidCount}`,
      'nombre de voxels solides constant',
      'Les reconstructions répétées doivent produire le même compte de voxels solides.',
    ),
  ];
  if (boundary.penetrationSampleRatio > 0.05) {
    checks.push(makeCheck(
      'penetration-observation',
      'Pénétration de frontière',
      'warning',
      boundary.penetrationSampleRatio,
      'seuil non calibré ; observation préférée < 5 %',
      'Le seuil reste provisoire jusqu’à la première baseline NVIDIA réelle.',
    ));
  } else {
    checks.push(makeCheck(
      'penetration-observation',
      'Pénétration de frontière',
      'pass',
      boundary.penetrationSampleRatio,
      'observation < 5 %',
      'La proportion échantillonnée reste sous le seuil exploratoire.',
    ));
  }
  if (boundary.smokeInsideSolidRatio > 0.01) {
    checks.push(makeCheck(
      'smoke-inside-solid',
      'Fumée dans le solide',
      'warning',
      boundary.smokeInsideSolidRatio,
      'seuil non calibré ; observation préférée < 1 %',
      'Cette métrique emploie la fraction solide heuristique et doit être calibrée sur GPU réel.',
    ));
  } else {
    checks.push(makeCheck(
      'smoke-inside-solid',
      'Fumée dans le solide',
      'pass',
      boundary.smokeInsideSolidRatio,
      'observation < 1 %',
      'La fumée résiduelle mesurée dans la fraction solide reste faible.',
    ));
  }
  return checks;
}

function evaluateRuntime(
  runtime: VolumeBrowserBaselineRuntimeSummary,
  options: VolumeBrowserBaselineOptions,
  runtimeIssues: string[],
): VolumeBrowserBaselineCheck[] {
  const soakCompleted = runtime.completedSoakSeconds >= options.soakSeconds * 0.9;
  const collisionReadyRatio = runtime.sampleCount > 0
    ? runtime.collisionReadySampleCount / runtime.sampleCount
    : 0;
  const checks = [
    makeCheck(
      'runtime-issues',
      'Erreurs WebGPU non capturées',
      runtimeIssues.length === 0 ? 'pass' : 'fail',
      runtimeIssues.length,
      '0 erreur ou device loss',
      runtimeIssues.length === 0
        ? 'Aucune erreur runtime n’a été signalée pendant la campagne.'
        : runtimeIssues.join(' · '),
    ),
    makeCheck(
      'soak-complete',
      'Durée de stabilité',
      soakCompleted ? 'pass' : 'fail',
      runtime.completedSoakSeconds,
      `≥ ${(options.soakSeconds * 0.9).toFixed(1)} s`,
      'La fenêtre de mesure doit arriver à son terme sans annulation.',
    ),
    makeCheck(
      'runtime-samples',
      'Échantillons runtime',
      runtime.sampleCount >= Math.max(2, Math.floor(options.soakSeconds)) ? 'pass' : 'warning',
      runtime.sampleCount,
      `au moins ${Math.max(2, Math.floor(options.soakSeconds))}`,
      'Un échantillonnage insuffisant rend les percentiles peu représentatifs.',
    ),
    makeCheck(
      'collision-ready-soak',
      'Champ collision stable pendant le soak',
      collisionReadyRatio >= 0.9 ? 'pass' : 'fail',
      collisionReadyRatio,
      '≥ 90 % des échantillons en ready',
      'Le champ collision ne doit pas basculer durablement en dirty/building/error.',
    ),
    makeCheck(
      'gpu-timestamps',
      'Timestamps GPU',
      runtime.gpuTimingAvailable ? 'pass' : 'warning',
      runtime.gpuTimingAvailable,
      'disponibles de préférence',
      runtime.gpuTimingAvailable
        ? 'Les temps compute/rendu GPU ont été résolus.'
        : 'La campagne reste valide structurellement, mais ne fournit que les timings CPU.',
    ),
  ];
  if (runtime.fpsP50 > 0 && runtime.fpsP50 < 30) {
    checks.push(makeCheck(
      'fps-observation',
      'Framerate médian',
      'warning',
      runtime.fpsP50,
      'seuil produit non calibré ; observation préférée ≥ 30 fps',
      'La performance dépend du profil, de la taille du canvas et du GPU.',
    ));
  }
  return checks;
}

function determineOutcome(checks: VolumeBrowserBaselineCheck[]): VolumeBrowserBaselineOutcome {
  if (checks.some((check) => check.status === 'fail')) return 'no-go';
  if (checks.some((check) => check.status === 'warning')) return 'conditional-go';
  return 'go';
}

export function createVolumeBrowserBaselineReport({
  quality,
  fixture,
  options,
  startedAt,
  finishedAt,
  collision,
  runtimeSamples,
  runtimeStart,
  runtimeEnd,
  fixtureMetrics,
  capture,
  restoration,
  runtimeIssues = [],
  errors = [],
}: CreateVolumeBrowserBaselineReportInput): VolumeBrowserBaselineReport {
  const runtime = summarizeVolumeBrowserBaselineRuntime(
    runtimeSamples,
    options.soakSeconds,
    runtimeStart,
    runtimeEnd,
  );
  const checks = [
    ...evaluateFixtureGeometry(fixture, fixtureMetrics),
    ...evaluateCollision(collision, options),
    ...evaluateRuntime(runtime, options, runtimeIssues),
    makeCheck(
      'capture',
      'Capture PNG',
      capture.available && capture.byteLength > 0 && capture.sha256 !== null ? 'pass' : 'fail',
      capture.byteLength,
      'PNG non vide avec SHA-256',
      capture.available
        ? 'La capture de référence peut être archivée avec le rapport.'
        : 'Aucune capture exploitable n’a été produite.',
    ),
    makeCheck(
      'scene-restoration',
      'Restauration de la scène utilisateur',
      restoration.succeeded ? 'pass' : 'fail',
      restoration.succeeded,
      'restauration réussie',
      restoration.message,
    ),
  ];
  for (const error of errors) {
    checks.push(makeCheck(
      `error-${checks.length + 1}`,
      'Erreur de campagne',
      'fail',
      error,
      'aucune erreur',
      error,
    ));
  }
  const outcome = determineOutcome(checks);
  const warnings = checks.reduce<string[]>((messages, check) => {
    if (check.status === 'warning') messages.push(`${check.label} : ${check.detail}`);
    return messages;
  }, []);
  return {
    schemaVersion: VOLUME_BROWSER_BASELINE_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    startedAt,
    finishedAt,
    applicationVersion: FLAME_LAB_VERSION,
    quality,
    fixture,
    options,
    environment: captureVolumeBrowserEnvironment(runtimeEnd),
    collision,
    runtime,
    capture,
    restoration,
    runtimeIssues: [...runtimeIssues],
    checks,
    outcome,
    warnings,
    errors: [...errors],
    interpretation: {
      userTriggered: true,
      perFrameReadback: false,
      collisionFluxIsSampledEstimate: true,
      cutCellConservationProof: false,
      performanceThresholdsCalibrated: false,
      physicalCombustion: false,
    },
  };
}

export function createEmptyVolumeMetricsForBaseline(
  capabilities: GpuCapabilitySnapshot | null,
): Pick<VolumeMetrics, 'simulatedSeconds' | 'droppedSimulationSeconds' | 'overloadFrames' | 'capabilities'> {
  return {
    simulatedSeconds: 0,
    droppedSimulationSeconds: 0,
    overloadFrames: 0,
    capabilities,
  };
}
