import type { ChangeEvent } from 'react';
import type {
  VolumeApertureCalibrationReport,
  VolumeBrowserBaselineFixture,
  VolumeBrowserBaselineReport,
  VolumeCollisionValidationReport,
  VolumeControls,
  VolumeDebugView,
  VolumeEmitterSceneInfo,
  VolumeFieldMigrationMode,
  VolumeQuality,
  VolumeSliceAxis,
} from '../../types';
import type { GeometricApertureReferenceReport } from '../../volume/geometricFaceFractions';
import type { VolumeSmallCellStudyReport } from '../../volume/smallCellStateRedistribution';
import type { VolumeSmallCellGpuRhsDiagnosticReport } from '../../volume/smallCellGpuRhsDiagnostics';
import type { VolumePressureConvergenceDiagnosticReport } from '../../volume/pressureConvergenceDiagnostics';
import type { VolumeRigidMotionBoundaryDiagnosticReport } from '../../volume/rigidMotionBoundaryDiagnostics';
import type { RigidMotionCampaignReport } from '../../volume/rigidMotionValidationCampaign';
import type { VolumeBrowserBaselinePreset } from '../../diagnostics/browserBaseline';
import {
  useVolumeControlMetrics,
  useVolumeMetrics,
  type RuntimeMetricsStore,
} from '../../metrics/runtimeMetricsStore';
import { VOLUME_QUALITY_PROFILES } from '../../volume/quality';
import {
  getBuiltinCollisionFixtureDescription,
  VOLUME_BROWSER_BASELINE_FIXTURE_LABELS,
} from '../../volume/collisionFixtureCatalog';
import { ControlSection, IconButton, Slider } from '../ControlPrimitives';
import { VOLUME_DEBUG_VIEW_LABELS } from '../volumeControlConfig';
import type { VolumeControlChange } from '../volumePanelShared';

const VOLUME_SLICE_AXIS_LABELS: Record<VolumeSliceAxis, string> = {
  xy: 'XY — profondeur Z',
  xz: 'XZ — hauteur Y',
  yz: 'YZ — largeur X',
};

interface VolumeLabCategoryProps {
  controls: VolumeControls;
  quality: VolumeQuality;
  metricsStore: RuntimeMetricsStore;
  emitterScene: VolumeEmitterSceneInfo;
  fieldMigrationMode: VolumeFieldMigrationMode;
  cellAnisotropy: number;
  operationBusy: boolean;
  browserBaselineBusy: boolean;
  browserBaselineFixture: VolumeBrowserBaselineFixture;
  browserBaselineReport: VolumeBrowserBaselineReport | null;
  apertureCalibrationReport: VolumeApertureCalibrationReport | null;
  collisionValidation: VolumeCollisionValidationReport | null;
  geometricApertureReport: GeometricApertureReferenceReport | null;
  smallCellStudyReport: VolumeSmallCellStudyReport | null;
  smallCellGpuRhsReport: VolumeSmallCellGpuRhsDiagnosticReport | null;
  pressureConvergenceReport: VolumePressureConvergenceDiagnosticReport | null;
  rigidMotionDiagnosticReport: VolumeRigidMotionBoundaryDiagnosticReport | null;
  rigidMotionCampaignReport: RigidMotionCampaignReport | null;
  onChange: VolumeControlChange;
  onBrowserBaselineFixtureChange: (fixture: VolumeBrowserBaselineFixture) => void;
  onRunBrowserBaseline: (preset: VolumeBrowserBaselinePreset) => void;
  onExportBrowserBaseline: () => void;
  onClearBrowserBaseline: () => void;
  onCapture: () => void;
  onReset: () => void;
  onRestore: () => void;
}

function BrowserBaselineSection({
  browserBaselineFixture,
  browserBaselineReport,
  operationBusy,
  browserBaselineBusy,
  onBrowserBaselineFixtureChange,
  onRunBrowserBaseline,
  onExportBrowserBaseline,
  onClearBrowserBaseline,
}: Pick<
  VolumeLabCategoryProps,
  | 'browserBaselineFixture'
  | 'browserBaselineReport'
  | 'operationBusy'
  | 'browserBaselineBusy'
  | 'onBrowserBaselineFixtureChange'
  | 'onRunBrowserBaseline'
  | 'onExportBrowserBaseline'
  | 'onClearBrowserBaseline'
>) {
  const failedChecks = browserBaselineReport?.checks.filter((check) => check.status === 'fail') ?? [];
  const warningChecks = browserBaselineReport?.checks.filter((check) => check.status === 'warning') ?? [];
  return (
    <ControlSection title="Baseline navigateur">
      <label className="select-row">
        <span>Fixture</span>
        <select
          value={browserBaselineFixture}
          disabled={operationBusy}
          onChange={(event: ChangeEvent<HTMLSelectElement>) => onBrowserBaselineFixtureChange(
            event.currentTarget.value as VolumeBrowserBaselineFixture,
          )}
        >
          {Object.entries(VOLUME_BROWSER_BASELINE_FIXTURE_LABELS).map(([fixture, label]) => (
            <option key={fixture} value={fixture}>{label}</option>
          ))}
        </select>
      </label>
      <p
        className="control-note control-note--compact"
        data-tip={`${getBuiltinCollisionFixtureDescription(browserBaselineFixture)} La campagne remplace temporairement la scène, mesure, capture, puis restaure scène et champs RGBA16F si possible.`}
      >
        Fixture baseline · restore auto après campagne
      </p>
      <div className="browser-baseline-actions" aria-label="Campagnes de baseline navigateur">
        <button className="secondary-button" type="button" disabled={operationBusy} onClick={() => onRunBrowserBaseline('quick')}>Rapide · 1× / 5 s</button>
        <button className="secondary-button" type="button" disabled={operationBusy} onClick={() => onRunBrowserBaseline('standard')}>Standard · 10× / 20 s</button>
        <button className="secondary-button" type="button" disabled={operationBusy} onClick={() => onRunBrowserBaseline('stress')}>Stress · 50× / 60 s</button>
        <button className="secondary-button" type="button" disabled={operationBusy} onClick={() => onRunBrowserBaseline('soak')}>Soak · 10 min</button>
      </div>
      {browserBaselineBusy && (
        <div className="browser-baseline-running" role="status">
          <span className="status-dot" aria-hidden="true" />
          <span>Campagne en cours · conserver l’onglet visible.</span>
        </div>
      )}
      {browserBaselineReport && (
        <div className="browser-baseline-card" data-outcome={browserBaselineReport.outcome}>
          <div className="browser-baseline-card__header">
            <div>
              <span>Résultat</span>
              <strong>
                {browserBaselineReport.outcome === 'go'
                  ? 'GO'
                  : browserBaselineReport.outcome === 'conditional-go'
                    ? 'GO conditionnel'
                    : 'NO-GO'}
              </strong>
            </div>
            <small>
              {VOLUME_BROWSER_BASELINE_FIXTURE_LABELS[browserBaselineReport.fixture]} ·{' '}
              {browserBaselineReport.quality} · {browserBaselineReport.options.rebuildIterations} rebuild(s)
            </small>
          </div>
          <dl className="browser-baseline-grid">
            <div><dt>Échecs</dt><dd>{failedChecks.length}</dd></div>
            <div><dt>Avertissements</dt><dd>{warningChecks.length}</dd></div>
            <div><dt>FPS p50</dt><dd>{browserBaselineReport.runtime.fpsP50.toFixed(1)}</dd></div>
            <div><dt>CPU frame p95 max.</dt><dd>{browserBaselineReport.runtime.frameCpuP95Maximum.toFixed(2)} ms</dd></div>
            <div><dt>GPU compute p95 max.</dt><dd>{browserBaselineReport.runtime.gpuTimingAvailable ? `${browserBaselineReport.runtime.gpuComputeP95Maximum.toFixed(2)} ms` : '—'}</dd></div>
            <div><dt>Durée soak</dt><dd>{browserBaselineReport.runtime.completedSoakSeconds.toFixed(1)} s</dd></div>
            <div><dt>Cache</dt><dd>{browserBaselineReport.collision ? `${browserBaselineReport.collision.rebuild.cacheHits}/${browserBaselineReport.collision.rebuild.completedIterations}` : '—'}</dd></div>
            <div><dt>Capture</dt><dd>{browserBaselineReport.capture.available ? `${(browserBaselineReport.capture.byteLength / 1024).toFixed(0)} Kio` : 'absente'}</dd></div>
          </dl>
          <div className="browser-baseline-checks">
            {browserBaselineReport.checks.map((check) => (
              <div key={check.id} data-status={check.status}>
                <span>{check.label}</span><strong>{check.status}</strong><small>{check.detail}</small>
              </div>
            ))}
          </div>
          <div className="browser-baseline-card__actions">
            <button className="secondary-button" type="button" onClick={onExportBrowserBaseline}>Exporter JSON + PNG</button>
            <button className="text-button" type="button" onClick={onClearBrowserBaseline}>Effacer</button>
          </div>
        </div>
      )}
      <p
        className="control-note control-note--compact"
        data-tone="warn"
        data-tip="Seuils perf non calibrés avant campagne Windows 11 / Chrome / NVIDIA. Bloquants : erreurs WebGPU, non-finis, rebuilds incomplets, restore fail. Flux SDF / fumée dans solide = exploratoires."
      >
        Seuils Win/NVIDIA non calibrés · diagnostics exploratoires
      </p>
    </ControlSection>
  );
}

function VolumeRuntimeFacts({
  controls,
  emitterScene,
  cellAnisotropy,
  quality,
  metricsStore,
}: Pick<VolumeLabCategoryProps, 'controls' | 'emitterScene' | 'cellAnisotropy' | 'quality' | 'metricsStore'>) {
  const metrics = useVolumeMetrics(metricsStore);
  const profile = VOLUME_QUALITY_PROFILES[quality];
  const hasRuntimeMetrics = metrics.fps > 0;
  const hasGpuTimings = metrics.gpuTimingStatus === 'active' && metrics.gpuTimingSamples > 0;
  return (
    <dl className="facts-grid">
      <div><dt>Émetteurs</dt><dd>{emitterScene.emitters.length}/{emitterScene.maxEmitters}</dd></div>
      <div><dt>Actifs</dt><dd>{emitterScene.activeEmitterCount}</dd></div>
      <div><dt>Budget points</dt><dd>{emitterScene.allocatedSamples.toLocaleString('fr-FR')} / {emitterScene.sampleCapacity.toLocaleString('fr-FR')}</dd></div>
      <div><dt>Timeline</dt><dd>{emitterScene.timelineTime.toFixed(2)} s</dd></div>
      <div><dt>Grille</dt><dd>{metrics.grid[0] ? metrics.grid.join(' × ') : profile.grid.join(' × ')}</dd></div>
      <div><dt>Voxels</dt><dd>{(metrics.voxels || profile.grid[0] * profile.grid[1] * profile.grid[2]).toLocaleString('fr-FR')}</dd></div>
      <div><dt>Domaine</dt><dd>{controls.domainWidth.toFixed(1)} × {controls.domainHeight.toFixed(1)} × {controls.domainDepth.toFixed(1)}</dd></div>
      <div><dt>Anisotropie</dt><dd>{cellAnisotropy.toFixed(2)}×</dd></div>
      <div><dt>Framerate</dt><dd>{metrics.fps ? `${metrics.fps.toFixed(1)} fps` : '—'}</dd></div>
      <div><dt>CPU p95</dt><dd>{hasRuntimeMetrics ? `${metrics.frameCpuP95Ms.toFixed(2)} ms` : '—'}</dd></div>
      <div><dt>GPU compute p95</dt><dd>{hasGpuTimings ? `${metrics.gpuComputeP95Ms.toFixed(2)} ms` : '—'}</dd></div>
      <div><dt>GPU rendu p95</dt><dd>{hasGpuTimings ? `${metrics.gpuRenderP95Ms.toFixed(2)} ms` : '—'}</dd></div>
      <div><dt>Dispatches frame</dt><dd>{metrics.dispatches || '—'}</dd></div>
      <div><dt>Temps abandonné</dt><dd>{metrics.droppedSimulationSeconds.toFixed(3)} s</dd></div>
      <div><dt>Mémoire estimée</dt><dd>~{(metrics.estimatedWorkingSetMiB || profile.estimatedWorkingSetMiB).toFixed(0)} MiB</dd></div>
      <div><dt>Timestamp query</dt><dd>{metrics.gpuTimingStatus}</dd></div>
      <div><dt>Collision</dt><dd>{metrics.collisionStatus}</dd></div>
      <div><dt>Solides</dt><dd>{metrics.collisionSolidVoxelCount.toLocaleString('fr-FR')}</dd></div>
    </dl>
  );
}

function DiagnosticsSection(props: VolumeLabCategoryProps) {
  const metrics = useVolumeControlMetrics(props.metricsStore);
  const hasRuntimeMetrics = metrics.grid[0] > 0;
  return (
    <>
      <ControlSection title="Diagnostics du volume">
        <label className="select-row">
          <span>Vue</span>
          <select value={props.controls.debugView} onChange={(event) => props.onChange('debugView', event.currentTarget.value as VolumeDebugView)}>
            {Object.entries(VOLUME_DEBUG_VIEW_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        {props.controls.debugView !== 'beauty' && (
          <>
            <label className="select-row">
              <span>Plan de coupe</span>
              <select value={props.controls.sliceAxis} onChange={(event) => props.onChange('sliceAxis', event.currentTarget.value as VolumeSliceAxis)}>
                {Object.entries(VOLUME_SLICE_AXIS_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <Slider label="Position de coupe" value={props.controls.slicePosition} min={0} max={1} step={0.005} onChange={(value) => props.onChange('slicePosition', value)} />
            <Slider label="Gain diagnostique" value={props.controls.diagnosticGain} min={0.05} max={10} step={0.05} onChange={(value) => props.onChange('diagnosticGain', value)} />
            <label className="toggle-row"><span>Grille de référence</span><input type="checkbox" checked={props.controls.diagnosticGrid} onChange={(event) => props.onChange('diagnosticGrid', event.currentTarget.checked)} /></label>
          </>
        )}
      </ControlSection>
      <div className="export-row export-row--icons">
        <IconButton
          icon="download"
          label="Rapport JSON"
          disabled={!hasRuntimeMetrics}
          onClick={() => {
            void import('../../diagnostics/exportVolumeReport').then(({ exportVolumeRuntimeReport }) => {
              exportVolumeRuntimeReport({
            controls: props.controls,
            metrics,
            quality: props.quality,
            emitterScene: props.emitterScene,
            fieldMigrationMode: props.fieldMigrationMode,
            collisionValidation: props.collisionValidation,
            browserBaseline: props.browserBaselineReport,
            apertureCalibration: props.apertureCalibrationReport,
            apertureCalibrationFixture: props.browserBaselineFixture,
            geometricApertureReference: props.geometricApertureReport,
            smallCellStudy: props.smallCellStudyReport,
            smallCellGpuRhsDiagnostic: props.smallCellGpuRhsReport,
            pressureConvergenceDiagnostic: props.pressureConvergenceReport,
            rigidMotionBoundaryDiagnostic: props.rigidMotionDiagnosticReport,
            rigidMotionCampaign: props.rigidMotionCampaignReport,
              });
            });
          }}
        />
        <IconButton icon="camera" label="Capture PNG HQ" title="Capture déterministe : seed fixe, volume 1×, 96 pas minimum ; jusqu’à 256 si le budget manuel Extrême est sélectionné, puis restauration" disabled={!hasRuntimeMetrics} onClick={props.onCapture} />
        <IconButton icon="trash" label="Vider volume" tone="text" onClick={props.onReset} />
        <IconButton icon="refresh" label="Restaurer Volume3D" tone="text" onClick={props.onRestore} />
      </div>
      <VolumeRuntimeFacts {...props} />
    </>
  );
}

export function VolumeLabCategory(props: VolumeLabCategoryProps) {
  return (
    <>
      <BrowserBaselineSection {...props} />
      <DiagnosticsSection {...props} />
    </>
  );
}
