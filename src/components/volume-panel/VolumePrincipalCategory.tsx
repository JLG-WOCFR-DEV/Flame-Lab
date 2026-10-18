import { useRef, type ChangeEvent } from 'react';
import type { SceneHistoryState } from '../../scene/sceneHistory';
import type {
  SceneAssetGarbageCollectionReport,
  VolumeControls,
  VolumeEmitterSceneInfo,
  VolumeFieldMigrationMode,
  VolumeQuality,
} from '../../types';
import {
  useVolumeControlMetrics,
  type RuntimeMetricsStore,
} from '../../metrics/runtimeMetricsStore';
import type { VolumeDomainFields } from '../../volume/domain';
import { VOLUME_QUALITY_PROFILES } from '../../volume/quality';
import { ControlSection, ResetButton, Slider } from '../ControlPrimitives';
import { VolumeDomainInspector } from './VolumeDomainInspector';
import { VOLUME_BUDGET_PRESETS } from '../volumeControlConfig';
import {
  applyVolumeControlGroup,
  formatVolumeBytes,
  type VolumeControlChange,
} from '../volumePanelShared';
import {
  applyBudgetTriad,
  budgetTriadLabel,
  estimateBudgetTriad,
} from '../../workbench/budgetTriad';
import { estimateGpuCostHint } from '../../workbench/gpuCostHint';
import type { WorkbenchAudienceMode } from '../../workbench/workbenchPreferences';

interface VolumePrincipalCategoryProps {
  controls: VolumeControls;
  quality: VolumeQuality;
  metricsStore: RuntimeMetricsStore;
  emitterScene: VolumeEmitterSceneInfo;
  fieldMigrationMode: VolumeFieldMigrationMode;
  sceneBusy: boolean;
  sceneStatus: string;
  historyState: SceneHistoryState;
  assetGarbageCollection: SceneAssetGarbageCollectionReport | null;
  onChange: VolumeControlChange;
  onQualityChange: (quality: VolumeQuality) => void;
  onFieldMigrationModeChange: (mode: VolumeFieldMigrationMode) => void;
  onExportScene: (includeFields: boolean) => void;
  onImportScene: (file: File) => void;
  onSaveSceneLocal: () => void;
  onRestoreSceneLocal: () => void;
  onClearSceneLocal: () => void;
  onPurgeSceneAssets: () => void;
  onNewScene: () => void;
  onDomainChange: (domain: VolumeDomainFields, reset?: boolean) => void;
  onFitDomainToEmitter: () => void;
  audienceMode?: WorkbenchAudienceMode;
}

function SceneMigrationSection({
  fieldMigrationMode,
  sceneBusy,
  sceneStatus,
  historyState,
  assetGarbageCollection,
  onFieldMigrationModeChange,
  onExportScene,
  onImportScene,
  onSaveSceneLocal,
  onRestoreSceneLocal,
  onClearSceneLocal,
  onPurgeSceneAssets,
  onNewScene,
}: Pick<
  VolumePrincipalCategoryProps,
  | 'fieldMigrationMode'
  | 'sceneBusy'
  | 'sceneStatus'
  | 'historyState'
  | 'assetGarbageCollection'
  | 'onFieldMigrationModeChange'
  | 'onExportScene'
  | 'onImportScene'
  | 'onSaveSceneLocal'
  | 'onRestoreSceneLocal'
  | 'onClearSceneLocal'
  | 'onPurgeSceneAssets'
  | 'onNewScene'
>) {
  const sceneInputRef = useRef<HTMLInputElement | null>(null);
  return (
    <ControlSection
      title="Scène & persistance"
      defaultOpen={false}
      hint="À l’import, choisissez de reprendre l’état capturé ou de réinitialiser le feu et la fumée. La scène arrive en pause."
    >
      <input
        ref={sceneInputRef}
        className="visually-hidden"
        type="file"
        aria-label="Importer une scène Flame Lab"
        accept=".flame-scene,application/vnd.flame-lab.scene,application/x-flame-lab-scene"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0] ?? null;
          event.currentTarget.value = '';
          if (file) onImportScene(file);
        }}
      />
      <label
        className="select-row"
        data-tip="Reset : champs vides. Étirement : nearest-neighbor. Conservatif : masse de fumée globale (pas quantité de mouvement). Pression et accumulateurs toujours réinit."
      >
        <span>Migration de grille</span>
        <select
          value={fieldMigrationMode}
          disabled={sceneBusy}
          onChange={(event: ChangeEvent<HTMLSelectElement>) =>
            onFieldMigrationModeChange(event.currentTarget.value as VolumeFieldMigrationMode)}
        >
          <option value="reset">Réinitialiser les champs</option>
          <option value="stretch">Étirement nearest-neighbor</option>
          <option value="conservative">Conserver la masse de fumée</option>
        </select>
      </label>
      <div className="scene-local-status" role="status" aria-live="polite">
        <span>Persistance locale</span>
        <small>{sceneStatus}</small>
      </div>
      <p className="scene-history-toolbar scene-persistence-note" aria-label="Historique du document logique">
        Annuler / Rétablir : pilule en bas du viewport, ou ⌘Z / ⇧⌘Z.
        {historyState.undoCount > 0 ? ` ${historyState.undoCount} dans la pile.` : ''}
        Un undo réinitialise les champs volumétriques.
      </p>
      <div className="scene-persistence-actions">
        <button className="secondary-button" type="button" disabled={sceneBusy} onClick={onSaveSceneLocal}>Sauver dans ce navigateur</button>
        <button className="secondary-button" type="button" disabled={sceneBusy} onClick={onRestoreSceneLocal}>Restaurer la sauvegarde</button>
        <button className="text-button" type="button" disabled={sceneBusy} onClick={onClearSceneLocal}>Effacer la sauvegarde locale</button>
        <button
          className={assetGarbageCollection?.orphanedAssetIds.length ? 'danger-button' : 'secondary-button'}
          type="button"
          disabled={sceneBusy}
          onClick={onPurgeSceneAssets}
        >
          {assetGarbageCollection?.orphanedAssetIds.length
            ? `Confirmer la purge (${assetGarbageCollection.orphanedAssetIds.length})`
            : 'Analyser les assets orphelins'}
        </button>
      </div>
      {assetGarbageCollection && assetGarbageCollection.orphanedAssetIds.length > 0 && (
        <div className="asset-gc-preview" role="alert">
          <span>Purge préparée : aucune suppression effectuée</span>
          <strong>{assetGarbageCollection.orphanedAssetIds.length} asset(s) · {formatVolumeBytes(assetGarbageCollection.orphanedBytes)}</strong>
          <small>
            Le second clic réanalyse les références courantes et ne supprime que les IDs encore
            orphelins. La scène active, l’autosave et les deux branches undo/redo sont protégés.
          </small>
          <ul>
            {assetGarbageCollection.orphans.slice(0, 4).map((orphan) => (
              <li key={orphan.id}>
                <code>{orphan.id}</code>
                <span>{orphan.fileCount} fichier(s) · {formatVolumeBytes(orphan.byteLength)}</span>
              </li>
            ))}
          </ul>
          {assetGarbageCollection.orphans.length > 4 && <small>+ {assetGarbageCollection.orphans.length - 4} autre(s) asset(s).</small>}
        </div>
      )}
      <div className="scene-persistence-actions">
        <button className="secondary-button" type="button" disabled={sceneBusy} onClick={() => onExportScene(false)}>Exporter la scène</button>
        <button className="secondary-button" type="button" disabled={sceneBusy} onClick={() => onExportScene(true)}>Exporter + champs</button>
        <button className="secondary-button" data-scene-import-trigger type="button" disabled={sceneBusy} onClick={() => sceneInputRef.current?.click()}>Importer une scène</button>
        <button className="danger-button" type="button" disabled={sceneBusy} onClick={onNewScene}>Nouvelle scène</button>
      </div>
      <small className="scene-persistence-note">
        Format versionné <code>.flame-scene</code> v2 : manifeste binaire, checksums SHA-256,
        assets GLB/GLTF et, sur demande, champs RGBA16F. La sauvegarde navigateur conserve le document dans
        <code>localStorage</code> et les assets dans IndexedDB. Aucun upload réseau.
      </small>
    </ControlSection>
  );
}

function QualitySection({
  controls,
  quality,
  metricsStore,
  onChange,
  audienceMode,
}: Pick<VolumePrincipalCategoryProps, 'controls' | 'quality' | 'metricsStore' | 'onChange' | 'audienceMode'>) {
  const metrics = useVolumeControlMetrics(metricsStore);
  const profile = VOLUME_QUALITY_PROFILES[quality];
  const costHint = estimateGpuCostHint(quality, controls);
  const creation = (audienceMode ?? 'creation') === 'creation';
  const triad = estimateBudgetTriad(controls);
  return (
    <ControlSection
      title="Budget Look ↔ Physique"
      hint={`Le profil global se choisit dans l’en-tête Qualité 3D. Actif : ${profile.label} · ${profile.grid.join('×')} · ~${profile.estimatedWorkingSetMiB.toFixed(0)} MiB. Ce curseur répartit ensuite le budget entre rendu et simulation.`}
      action={(
        <ResetButton
          label="Réinit."
          onClick={() => applyVolumeControlGroup(onChange, {
            pressureIterations: profile.defaultPressureIterations,
            raySteps: profile.defaultRaySteps,
            renderScale: profile.defaultRenderScale,
            denoise: profile.defaultDenoise,
            bloom: profile.defaultBloom,
            sharpen: profile.defaultSharpen,
            sharpenAmount: profile.defaultSharpenAmount,
          })}
        />
      )}
    >
      <div className="quality-budget-summary" aria-label="Budget qualité demandé">
        <span data-tip={`${profile.roleHint} · ${profile.grid.join('×')}`}>{profile.grid.join('×')}</span>
        <button
          type="button"
          className="quality-policy-toggle"
          data-tip={controls.qualityPolicy === 'auto'
            ? 'Adaptation GPU active · cliquer pour verrouiller les valeurs demandées'
            : 'Valeurs demandées verrouillées · cliquer pour réactiver l’adaptation GPU'}
          aria-label={controls.qualityPolicy === 'auto'
            ? 'Verrouiller la qualité sur les valeurs demandées'
            : 'Activer la qualité adaptative selon les timings GPU'}
          aria-pressed={controls.qualityPolicy === 'fixed'}
          onClick={() => onChange(
            'qualityPolicy',
            controls.qualityPolicy === 'auto' ? 'fixed' : 'auto',
          )}
        >
          {controls.qualityPolicy === 'auto' ? 'Auto GPU' : 'Fixe'}
        </button>
        <span data-tip="Pas de raymarch">{controls.raySteps}</span>
        <span data-tip="Échelle de rendu">{controls.renderScale.toFixed(2)}×</span>
        <span data-tip="Fidélité simulation">{Math.round(controls.simulationQuality * 100)}%</span>
        <span
          className="gpu-cost-chip"
          data-band={costHint.band}
          data-tip={`Estimation relative (pas un SLA) · ${costHint.detail}`}
        >
          {costHint.label}
        </span>
      </div>

      <div className="budget-triad" aria-label="Priorité Look contre Physique">
        <div className="budget-triad__header">
          <button
            type="button"
            className="text-button"
            data-tip="Look d’abord : simu allégée, rendu prioritaire"
            onClick={() => applyVolumeControlGroup(onChange, applyBudgetTriad(0))}
          >
            Look
          </button>
          <strong data-tip="Curseur unique : approx. fluide ↔ solveur plein">
            {budgetTriadLabel(triad)}
          </strong>
          <button
            type="button"
            className="text-button"
            data-tip="Physique d’abord : solveur plein, échelle plus basse"
            onClick={() => applyVolumeControlGroup(onChange, applyBudgetTriad(1))}
          >
            Physique
          </button>
        </div>
        <input
          type="range"
          className="budget-triad__slider"
          min={0}
          max={1}
          step={0.05}
          value={triad}
          aria-valuetext={budgetTriadLabel(triad)}
          aria-label="Budget Look contre Physique"
          onChange={(event) => {
            applyVolumeControlGroup(onChange, applyBudgetTriad(Number(event.currentTarget.value)));
          }}
        />
        {!creation && (
          <div className="preset-row preset-row--budget" aria-label="Raccourcis budget">
            {VOLUME_BUDGET_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-tip={preset.hint}
                onClick={() => applyVolumeControlGroup(onChange, preset.patch)}
              >
                {preset.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {!creation && (
        <Slider
          label="Fidélité simulation"
          value={controls.simulationQuality}
          min={0.25}
          max={1}
          step={0.05}
          digits={2}
          valueText={(value) => `${Math.round(value * 100)} %`}
          onChange={(value) => onChange('simulationQuality', value)}
        />
      )}

      {metrics.fieldMigration && (
        <div className="migration-report" data-mode={metrics.fieldMigration.mode}>
          <span>Dernière migration · {metrics.fieldMigration.mode}</span>
          <strong>erreur masse fumée {(metrics.fieldMigration.relativeSmokeMassErrorAfter * 100).toFixed(4)} %</strong>
          <small>
            masse {metrics.fieldMigration.sourceSmokeMass.toExponential(3)} →{' '}
            {metrics.fieldMigration.targetSmokeMassAfterCorrection.toExponential(3)} ·
            erreur avant {(metrics.fieldMigration.relativeSmokeMassErrorBefore * 100).toFixed(4)} % ·
            {metrics.fieldMigration.densityRedistributionIterations} itération(s) de correction
          </small>
          <small>{metrics.fieldMigration.sourceGrid.join('×')} → {metrics.fieldMigration.targetGrid.join('×')} · {' '}{metrics.fieldMigration.algorithm}</small>
        </div>
      )}
    </ControlSection>
  );
}

export function VolumePrincipalCategory(props: VolumePrincipalCategoryProps) {
  const creation = (props.audienceMode ?? 'creation') === 'creation';
  if (creation) {
    return (
      <>
        <QualitySection {...props} />
        <ControlSection title="Fichier" defaultOpen={false}>
          <SceneMigrationSection {...props} />
        </ControlSection>
      </>
    );
  }
  return (
    <>
      <QualitySection {...props} />
      <VolumeDomainInspector
        variant="full"
        controls={props.controls}
        quality={props.quality}
        emitterScene={props.emitterScene}
        onChange={props.onChange}
        onDomainChange={props.onDomainChange}
        onFitDomainToEmitter={props.onFitDomainToEmitter}
      />
      <SceneMigrationSection {...props} />
    </>
  );
}
