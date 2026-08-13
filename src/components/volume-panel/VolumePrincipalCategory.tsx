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
import {
  VOLUME_DOMAIN_LIMITS,
  VOLUME_DOMAIN_PRESETS,
  type VolumeDomainFields,
} from '../../volume/domain';
import { VOLUME_QUALITY_PROFILES } from '../../volume/quality';
import { ControlSection, ResetButton, Slider } from '../ControlPrimitives';
import { VOLUME_BUDGET_PRESETS, VOLUME_CONTROL_GROUPS } from '../volumeControlConfig';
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
  onUndoScene: () => void;
  onRedoScene: () => void;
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
  onUndoScene,
  onRedoScene,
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
  | 'onUndoScene'
  | 'onRedoScene'
  | 'onNewScene'
>) {
  const sceneInputRef = useRef<HTMLInputElement | null>(null);
  return (
    <ControlSection
      title="Scène & persistance"
      defaultOpen={false}
      hint="Import/export .flame-scene et politique de remap si la grille change. Qualité, domaine et émetteurs se règlent hors de cette section."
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
      <div className="scene-history-toolbar" aria-label="Historique du document logique">
        <button className="secondary-button" type="button" disabled={sceneBusy || !historyState.canUndo} title={historyState.nextUndoLabel ?? 'Aucune modification à annuler'} onClick={onUndoScene}>
          Annuler{historyState.undoCount > 0 ? ` (${historyState.undoCount})` : ''}
        </button>
        <button className="secondary-button" type="button" disabled={sceneBusy || !historyState.canRedo} title={historyState.nextRedoLabel ?? 'Aucune modification à rétablir'} onClick={onRedoScene}>
          Rétablir{historyState.redoCount > 0 ? ` (${historyState.redoCount})` : ''}
        </button>
      </div>
      <small className="scene-persistence-note">
        Historique logique : émetteurs, surfaces, paramètres, domaine et timeline. Un undo/redo
        réinitialise les champs volumétriques ; raccourcis Ctrl/Cmd+Z et Ctrl/Cmd+Maj+Z.
      </small>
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
        <button className="secondary-button" type="button" disabled={sceneBusy} onClick={() => sceneInputRef.current?.click()}>Importer un bundle</button>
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
}: Pick<VolumePrincipalCategoryProps, 'controls' | 'quality' | 'metricsStore' | 'onChange'>) {
  const metrics = useVolumeControlMetrics(metricsStore);
  const profile = VOLUME_QUALITY_PROFILES[quality];
  const costHint = estimateGpuCostHint(quality, controls);
  void quality; // profile grid lives in app bar; section reads active profile only
  return (
    <ControlSection
      title="Budget Look ↔ Physique"
      hint={`Profil grille = barre app (Perf/Équil./Réf./Cinéma). Actif : ${profile.label} · ${profile.grid.join('×')} · ~${profile.estimatedWorkingSetMiB.toFixed(0)} MiB. Preset 60 Hz look aussi en barre.`}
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
      <p
        className="control-note control-note--compact"
        data-tip={`${profile.roleHint} · ray ${profile.defaultRaySteps} · scale ${profile.defaultRenderScale} · P${profile.defaultPressureIterations}`}
      >
        <strong>{profile.label}</strong>
        {' · '}
        {profile.grid.join('×')}
        {' · '}
        ~{profile.estimatedWorkingSetMiB.toFixed(0)} MiB
        <span className="quality-bar-hint"> · grille en barre app</span>
      </p>
      <div className="quality-budget-summary" aria-label="Budget qualité demandé">
        <span data-tip="Politique hybrid">{controls.qualityPolicy === 'auto' ? 'Auto' : 'Fixe'}</span>
        <span data-tip="Pas de raymarch">{controls.raySteps}</span>
        <span data-tip="Échelle de rendu">{controls.renderScale.toFixed(2)}×</span>
        <span data-tip="Itérations pression">{controls.pressureIterations}</span>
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
          <span>Look</span>
          <strong data-tip="Curseur unique : approx. fluide ↔ solveur plein">
            {budgetTriadLabel(estimateBudgetTriad(controls))}
          </strong>
          <span>Physique</span>
        </div>
        <input
          type="range"
          className="budget-triad__slider"
          min={0}
          max={1}
          step={0.05}
          value={estimateBudgetTriad(controls)}
          aria-valuetext={budgetTriadLabel(estimateBudgetTriad(controls))}
          aria-label="Budget Look contre Physique"
          onChange={(event) => {
            applyVolumeControlGroup(onChange, applyBudgetTriad(Number(event.currentTarget.value)));
          }}
        />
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
      </div>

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

      <label className="toggle-row" data-tip="Suivi doux du pivot (inactif en vol libre V) — aussi dans l’overlay caméra">
        <span>Caméra suit l’émetteur</span>
        <input
          type="checkbox"
          checked={controls.cameraFollowEmitter}
          onChange={(event) => onChange('cameraFollowEmitter', event.currentTarget.checked)}
        />
      </label>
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

function DomainSection({
  controls,
  quality,
  emitterScene,
  onChange,
  onDomainChange,
  onFitDomainToEmitter,
}: Pick<VolumePrincipalCategoryProps, 'controls' | 'quality' | 'emitterScene' | 'onChange' | 'onDomainChange' | 'onFitDomainToEmitter'>) {
  const profile = VOLUME_QUALITY_PROFILES[quality];
  const selectedEmitter = emitterScene.emitters.find((item) => item.id === emitterScene.selectedEmitterId)
    ?? emitterScene.emitters[0]
    ?? null;
  const requestedCellWorldSize = [
    controls.domainWidth / profile.grid[0],
    controls.domainHeight / profile.grid[1],
    controls.domainDepth / profile.grid[2],
  ] as const;
  const smallestCell = Math.min(...requestedCellWorldSize);
  const largestCell = Math.max(...requestedCellWorldSize);
  const cellAnisotropy = largestCell / Math.max(smallestCell, 1e-6);
  const fitBoundsAvailable = selectedEmitter?.worldBoundsSize.some((value) => value > 0)
    ?? emitterScene.combinedBoundsSize.some((value) => value > 0);
  return (
    <ControlSection
      title="Domaine de simulation"
      defaultOpen={false}
      action={<ResetButton label="Réinit." onClick={() => applyVolumeControlGroup(onChange, VOLUME_CONTROL_GROUPS.domain)} />}
    >
      <div className="preset-row preset-row--domain" aria-label="Préréglages du domaine volumétrique">
        {Object.entries(VOLUME_DOMAIN_PRESETS).map(([key, preset]) => (
          <button key={key} type="button" data-tip={preset.description} onClick={() => onDomainChange(preset.values, true)}>{preset.label}</button>
        ))}
      </div>
      <button className="secondary-button domain-fit-button" type="button" disabled={!fitBoundsAvailable} onClick={onFitDomainToEmitter}>
        Ajuster à l’émetteur sélectionné
      </button>
      <Slider label="Largeur monde X" value={controls.domainWidth} min={VOLUME_DOMAIN_LIMITS.width.min} max={VOLUME_DOMAIN_LIMITS.width.max} step={0.5} unit=" u" onChange={(value) => onChange('domainWidth', value)} />
      <Slider label="Hauteur monde Y" value={controls.domainHeight} min={VOLUME_DOMAIN_LIMITS.height.min} max={VOLUME_DOMAIN_LIMITS.height.max} step={0.5} unit=" u" onChange={(value) => onChange('domainHeight', value)} />
      <Slider label="Profondeur monde Z" value={controls.domainDepth} min={VOLUME_DOMAIN_LIMITS.depth.min} max={VOLUME_DOMAIN_LIMITS.depth.max} step={0.5} unit=" u" onChange={(value) => onChange('domainDepth', value)} />
      <Slider label="Centre X" value={controls.domainCenterX} min={VOLUME_DOMAIN_LIMITS.centerX.min} max={VOLUME_DOMAIN_LIMITS.centerX.max} step={0.25} unit=" u" onChange={(value) => onChange('domainCenterX', value)} />
      <Slider label="Centre Z" value={controls.domainCenterZ} min={VOLUME_DOMAIN_LIMITS.centerZ.min} max={VOLUME_DOMAIN_LIMITS.centerZ.max} step={0.25} unit=" u" onChange={(value) => onChange('domainCenterZ', value)} />
      <Slider label="Altitude de base" value={controls.domainBottomOffset} min={VOLUME_DOMAIN_LIMITS.bottomOffset.min} max={VOLUME_DOMAIN_LIMITS.bottomOffset.max} step={0.1} unit=" u" onChange={(value) => onChange('domainBottomOffset', value)} />
      <label className="toggle-row" data-tip="Boîte filaire + grille au sol du volume fluide">
        <span>Limites de l’environnement</span>
        <input type="checkbox" checked={controls.showDomainBounds} onChange={(event) => onChange('showDomainBounds', event.currentTarget.checked)} />
      </label>
      <label className="toggle-row" data-tip="Masque le mesh solide sans arrêter l’émission">
        <span>Meshes émetteurs</span>
        <input
          type="checkbox"
          checked={controls.showEmitterMeshes !== false}
          onChange={(event) => onChange('showEmitterMeshes', event.currentTarget.checked)}
        />
      </label>
      <label className="toggle-row" data-tip="Wireframe pour lire le contact au plancher">
        <span>Wireframe émetteurs</span>
        <input
          type="checkbox"
          checked={controls.showEmitterWireframe !== false}
          onChange={(event) => onChange('showEmitterWireframe', event.currentTarget.checked)}
        />
      </label>
      <div
        className="domain-resolution-summary"
        data-state={cellAnisotropy <= 1.5 ? 'balanced' : 'anisotropic'}
        data-tip="Drag souris : plancher verrouillé (Y). Mode solide rigide sélectionné = 3D libre."
      >
        <span>Cellule monde</span>
        <strong>{requestedCellWorldSize.map((value) => value.toFixed(3)).join(' × ')} u</strong>
        <small>Anisotropie {cellAnisotropy.toFixed(2)}× · projection pondérée par axe.</small>
      </div>
    </ControlSection>
  );
}

export function VolumePrincipalCategory(props: VolumePrincipalCategoryProps) {
  const creation = (props.audienceMode ?? 'creation') === 'creation';
  if (creation) {
    return (
      <>
        <QualitySection {...props} />
        <ControlSection title="Domaine et fichier" defaultOpen={false}>
          <DomainSection {...props} />
          <SceneMigrationSection {...props} />
        </ControlSection>
      </>
    );
  }
  return (
    <>
      <QualitySection {...props} />
      <DomainSection {...props} />
      <SceneMigrationSection {...props} />
    </>
  );
}
