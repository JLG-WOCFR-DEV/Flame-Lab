import { useRef, useState, type ChangeEvent } from 'react';
import { DialRoot } from 'dialkit';
// DialKit vendor + host CSS load once from main.tsx — do not re-import here.
import type {
  DebugView,
  FlameControls,
  ObstacleMode,
  SimulationMetrics,
} from '../types';
import { usePanelShellWheelScroll } from '../hooks/usePanelShellWheelScroll';
import {
  ControlSection,
  IconButton,
  ResetButton,
  Slider,
  type PanelIconName,
} from './ControlPrimitives';
import { PanelCategoryBody, PanelCategoryNav } from './PanelChrome';
import { PLANAR_PANEL_CATEGORIES, type PanelCategoryId } from './panelCategories';
import {
  applyPlanarSmokeProfile,
  DEFAULT_PLANAR_CONTROLS,
  matchesPlanarPerformanceMode,
  matchesPlanarSmokeProfile,
  PLANAR_PERFORMANCE_KEYS,
  PLANAR_PERFORMANCE_VALUES,
  PLANAR_PRESETS,
  PLANAR_SMOKE_PROFILES,
} from './planarControlPresets';
import { PlanarDialBridge } from './PlanarDialBridge';
import { ViewportAppearanceControls } from './ViewportAppearanceControls';
import type { ViewportAppearance } from '../viewport/viewportAppearance';
import type { WorkbenchAudienceMode } from '../workbench/workbenchPreferences';

const PLANAR_PRESET_ICONS: Record<string, PanelIconName> = {
  Bougie: 'flame',
  Torche: 'spark',
  Fumée: 'wind',
  Déflecteur: 'shield',
};

const PLANAR_DIAL_KEYS = {
  Fluide: [
    'fuelRate',
    'fuelWidth',
    'sourceVelocity',
    'sourceTemperature',
    'buoyancy',
    'vorticity',
    'wind',
    'burnRate',
    'heatRelease',
    'cooling',
    'velocityDissipation',
    'scalarDissipation',
    'smokeTurbulence',
  ],
  Rendu: [
    'flameBrightness',
    'smokeAbsorption',
    'smokeShadow',
    'exposure',
  ],
} as const satisfies Record<string, readonly (keyof FlameControls)[]>;

function resetPlanarDialGroup(
  folder: keyof typeof PLANAR_DIAL_KEYS,
  onChange: PlanarControlPanelProps['onChange'],
) {
  for (const key of PLANAR_DIAL_KEYS[folder]) {
    onChange(key, DEFAULT_PLANAR_CONTROLS[key] as never);
  }
}

function activatePlanarPerformanceMode(onChange: PlanarControlPanelProps['onChange']) {
  for (const key of PLANAR_PERFORMANCE_KEYS) {
    onChange(key, PLANAR_PERFORMANCE_VALUES[key] as never);
  }
}

interface PlanarControlPanelProps {
  controls: FlameControls;
  metrics: SimulationMetrics;
  onChange: <Key extends keyof FlameControls>(key: Key, value: FlameControls[Key]) => void;
  onPreset: (preset: FlameControls) => void;
  onSwitchBackend?: (backend: 'planar2d' | 'volume3d') => void;
  onReset: () => void;
  onRestore: () => void;
  viewportAppearance: ViewportAppearance;
  onViewportAppearanceChange: (appearance: ViewportAppearance) => void;
  audienceMode?: WorkbenchAudienceMode;
}

export function PlanarControlPanel({
  controls,
  metrics,
  onChange,
  onPreset,
  onSwitchBackend,
  onReset,
  onRestore,
  viewportAppearance,
  onViewportAppearanceChange,
  audienceMode = 'creation',
}: PlanarControlPanelProps) {
  // Backend switch lives in the app bar (single source of truth).
  void onSwitchBackend;
  const [panelCategory, setPanelCategory] = useState<PanelCategoryId>('principal');
  const visibleCategory = audienceMode === 'creation' && panelCategory === 'lab'
    ? 'principal'
    : panelCategory;
  const performanceModeActive = matchesPlanarPerformanceMode(controls);
  const creation = audienceMode === 'creation';
  const panelShellRef = useRef<HTMLDivElement | null>(null);
  usePanelShellWheelScroll(panelShellRef);

  const planarCategories = audienceMode === 'creation'
    ? PLANAR_PANEL_CATEGORIES.filter((category) => category.id !== 'lab')
    : PLANAR_PANEL_CATEGORIES;
  const activeCategory = planarCategories.find((category) => category.id === visibleCategory)
    ?? planarCategories[0];

  return (
    <div className="panel-shell" ref={panelShellRef}>
      <PanelCategoryNav
        categories={planarCategories}
        active={visibleCategory}
        onChange={setPanelCategory}
      />
      <div className="panel-shell__main">
      <div className="panel-shell__chrome panel-shell__chrome--compact">
      <div className="panel-intro panel-intro--compact">
        <h2 className="panel-shell__title">{activeCategory?.label ?? 'Panneau'}</h2>
      </div>
      {visibleCategory === 'principal' && (
        <div className="panel-sticky-actions panel-sticky-actions--compact" role="group" aria-label="Actions rapides 2D">
          <IconButton
            icon="speed"
            label="Performance 2D"
            iconOnly
            tone={performanceModeActive ? 'primary' : 'secondary'}
            aria-pressed={performanceModeActive}
            title="Performance 2D · multigrille allégée"
            onClick={() => activatePlanarPerformanceMode(onChange)}
          />
          <IconButton
            icon="trash"
            label="Vider le champ"
            iconOnly
            title="Vider le champ"
            onClick={onReset}
          />
          {Object.entries(PLANAR_PRESETS).map(([name, preset]) => (
            <IconButton
              key={name}
              icon={PLANAR_PRESET_ICONS[name] ?? 'spark'}
              label={name}
              iconOnly
              title={`Preset ${name}`}
              onClick={() => onPreset(preset)}
            />
          ))}
        </div>
      )}
      </div>

      <div className="panel-shell__scroll">
      <PanelCategoryBody active={visibleCategory}>
        {visibleCategory === 'principal' && (
          <>
            <ControlSection
              title="Source de fumée"
              hint="Suie froide indépendante de la combustion. Le preset Fumée l’active."
              action={(
                <ResetButton
                  label="Réinit."
                  onClick={() => onChange('sootSource', DEFAULT_PLANAR_CONTROLS.sootSource)}
                />
              )}
            >
              <Slider label="Suie directe" value={controls.sootSource} min={0} max={1.5} step={0.01} onChange={(value) => onChange('sootSource', value)} />
            </ControlSection>
            <ControlSection
              title="Obstacle SDF"
              hint="Mise à jour SDF live sans vider flamme/pression. Taille bornée pour ne pas sceller le domaine ni enterrer la source. Débit/injection dans Fluide."
              action={(
                <ResetButton
                  label="Réinit."
                  onClick={() => {
                    onChange('obstacleMode', DEFAULT_PLANAR_CONTROLS.obstacleMode);
                    onChange('obstacleX', DEFAULT_PLANAR_CONTROLS.obstacleX);
                    onChange('obstacleY', DEFAULT_PLANAR_CONTROLS.obstacleY);
                    onChange('obstacleSize', DEFAULT_PLANAR_CONTROLS.obstacleSize);
                    onChange('obstacleAspect', DEFAULT_PLANAR_CONTROLS.obstacleAspect);
                    onChange('obstacleAngle', DEFAULT_PLANAR_CONTROLS.obstacleAngle);
                    onChange('obstacleRoundness', DEFAULT_PLANAR_CONTROLS.obstacleRoundness);
                  }}
                />
              )}
            >
            <label className="select-row">
              <span>Géométrie</span>
              <select
                value={controls.obstacleMode}
                onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                  onChange('obstacleMode', event.currentTarget.value as ObstacleMode)
                }
              >
                <option value="none">Aucun</option>
                <option value="disc">Disque</option>
                <option value="baffle">Déflecteur</option>
                <option value="pillars">Deux piliers</option>
              </select>
            </label>
            {controls.obstacleMode !== 'none' && (
              <>
                <Slider label="Position X" value={controls.obstacleX} min={0.1} max={0.9} step={0.01} onChange={(value) => onChange('obstacleX', value)} />
                <Slider label="Position Y" value={controls.obstacleY} min={0.18} max={0.82} step={0.01} onChange={(value) => onChange('obstacleY', value)} />
                <Slider label="Taille" value={controls.obstacleSize} min={0.02} max={0.16} step={0.005} onChange={(value) => onChange('obstacleSize', value)} />
                {!creation && (
                  <>
                    <Slider label="Rapport d’aspect" value={controls.obstacleAspect} min={0.15} max={2.2} step={0.05} onChange={(value) => onChange('obstacleAspect', value)} />
                    <Slider label="Angle" value={controls.obstacleAngle} min={-90} max={90} step={1} unit="°" digits={0} onChange={(value) => onChange('obstacleAngle', value)} />
                    <Slider label="Arrondi" value={controls.obstacleRoundness} min={0} max={0.9} step={0.02} onChange={(value) => onChange('obstacleRoundness', value)} />
                  </>
                )}
              </>
            )}
            </ControlSection>
          </>
        )}

        {visibleCategory === 'simulation' && (
          <div className="dialkit-control-card">
            <div className="dialkit-control-card__header">
              <div className="dialkit-control-card__heading">
                <h3>Fluide et turbulence</h3>
              </div>
              <ResetButton
                label="Réinit. fluide"
                onClick={() => resetPlanarDialGroup('Fluide', onChange)}
              />
            </div>
            <div className="dialkit-inline-host" data-folder="Fluide">
              <PlanarDialBridge
                key={audienceMode}
                controls={controls}
                onChange={onChange}
                folder="Fluide"
                audienceMode={audienceMode}
              />
              <DialRoot mode="inline" theme="dark" productionEnabled defaultOpen />
            </div>
          </div>
        )}

        {visibleCategory === 'view' && (
          <ViewportAppearanceControls
            appearance={viewportAppearance}
            onChange={onViewportAppearanceChange}
          />
        )}

        {visibleCategory === 'look' && (
          <>
            <div className="smoke-profile-card">
              <div className="smoke-profile-card__heading">
                <h3 data-tip="Uniquement suie / dynamique / rendu — source, vent, obstacle et projection inchangés">
                  Profils de fumée
                </h3>
              </div>
              <div className="smoke-profile-grid" role="group" aria-label="Profils visuels de fumée">
                {PLANAR_SMOKE_PROFILES.map((profile) => {
                  const active = matchesPlanarSmokeProfile(controls, profile);
                  return (
                    <button
                      key={profile.id}
                      type="button"
                      data-active={active}
                      aria-pressed={active}
                      data-tip={profile.description}
                      onClick={() => onPreset(applyPlanarSmokeProfile(controls, profile))}
                    >
                      <strong>{profile.label}</strong>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="dialkit-control-card">
              <div className="dialkit-control-card__header">
                <div className="dialkit-control-card__heading">
                  <h3>Flamme et fumée</h3>
                </div>
                <ResetButton
                  label="Réinit. rendu"
                  onClick={() => resetPlanarDialGroup('Rendu', onChange)}
                />
              </div>
              <div className="dialkit-inline-host" data-folder="Rendu">
                <PlanarDialBridge
                  key={audienceMode}
                  controls={controls}
                  onChange={onChange}
                  folder="Rendu"
                  audienceMode={audienceMode}
                />
                <DialRoot mode="inline" theme="dark" productionEnabled defaultOpen />
              </div>
            </div>
            {!creation && (
            <ControlSection title="Vue diagnostic" defaultOpen={false}>
              <label className="select-row">
                <span>Vue diagnostic</span>
                <select
                  value={controls.debugView}
                  onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                    onChange('debugView', event.currentTarget.value as DebugView)
                  }
                >
                  <option value="beauty">Rendu final</option>
                  <option value="velocity">Vitesse MAC</option>
                  <option value="fuel">Fuel</option>
                  <option value="temperature">Température</option>
                  <option value="oxygen">Oxygène</option>
                  <option value="soot">Suie</option>
                  <option value="pressure">Pression</option>
                  <option value="divergence">Divergence</option>
                  <option value="obstacle">SDF obstacle</option>
                  <option value="cfl">Vitesse max CFL</option>
                </select>
              </label>
            </ControlSection>
            )}
          </>
        )}

        {visibleCategory === 'lab' && audienceMode === 'lab' && (
          <ControlSection
            title="Projection multigrille"
            action={(
              <ResetButton
                label="Réinit."
                onClick={() => {
                  onChange('cflNumber', DEFAULT_PLANAR_CONTROLS.cflNumber);
                  onChange('multigridCycles', DEFAULT_PLANAR_CONTROLS.multigridCycles);
                  onChange('preSmooth', DEFAULT_PLANAR_CONTROLS.preSmooth);
                  onChange('postSmooth', DEFAULT_PLANAR_CONTROLS.postSmooth);
                  onChange('coarseSmooth', DEFAULT_PLANAR_CONTROLS.coarseSmooth);
                }}
              />
            )}
          >
            <Slider label="Nombre CFL" value={controls.cflNumber} min={0.2} max={1.1} step={0.01} onChange={(value) => onChange('cflNumber', value)} />
            <Slider label="Cycles V" value={controls.multigridCycles} min={1} max={3} step={1} digits={0} onChange={(value) => onChange('multigridCycles', value)} />
            <Slider label="Pré-lissages" value={controls.preSmooth} min={1} max={4} step={1} digits={0} onChange={(value) => onChange('preSmooth', value)} />
            <Slider label="Post-lissages" value={controls.postSmooth} min={1} max={4} step={1} digits={0} onChange={(value) => onChange('postSmooth', value)} />
            <Slider label="Lissages grossiers" value={controls.coarseSmooth} min={4} max={32} step={2} digits={0} onChange={(value) => onChange('coarseSmooth', value)} />
            <dl className="facts-grid">
              <div>
                <dt>Grille</dt>
                <dd>
                  {metrics.gridResolution && metrics.gridResolution > 0
                    ? `MAC ${metrics.gridResolution} × ${metrics.gridResolution}`
                    : 'MAC —'}
                </dd>
              </div>
              <div><dt>Framerate</dt><dd>{metrics.fps ? `${metrics.fps.toFixed(1)} fps` : '—'}</dd></div>
              <div><dt>CPU frame p95</dt><dd>{metrics.frameCpuP95Ms ? `${metrics.frameCpuP95Ms.toFixed(2)} ms` : '—'}</dd></div>
              <div><dt>Sim / render</dt><dd>
                {metrics.simulationCpuMs != null ? `${metrics.simulationCpuMs.toFixed(1)}` : '—'}
                {' / '}
                {metrics.renderCpuMs != null ? `${metrics.renderCpuMs.toFixed(1)}` : '—'}
                {' ms'}
              </dd></div>
              <div><dt>Dispatches / pas</dt><dd>{metrics.dispatchesPerStep || '—'}</dd></div>
              <div><dt>Dispatches / image p95</dt><dd>{metrics.dispatchesPerFrameP95 || '—'}</dd></div>
              <div><dt>Soumissions / image p95</dt><dd>{metrics.submissionsPerFrameP95 || '—'}</dd></div>
              <div><dt>Niveaux pression</dt><dd>{metrics.pressureLevels || '—'}</dd></div>
              <div><dt>Niveaux CFL</dt><dd>{metrics.cflReductionLevels || '—'}</dd></div>
              <div><dt>Sous-pas image</dt><dd>{metrics.substeps}</dd></div>
              <div><dt>Sous-pas image p95</dt><dd>{metrics.substepsP95}</dd></div>
              <div><dt>Surcharge récente</dt><dd>{(metrics.recentOverloadRatio * 100).toFixed(0)} %</dd></div>
              <div><dt>Temps abandonné récent</dt><dd>{(metrics.recentDroppedSimulationSeconds * 1000).toFixed(1)} ms</dd></div>
              <div><dt>Surcharge cumulée</dt><dd>{metrics.overloadFrames ?? 0} images</dd></div>
              <div>
                <dt>Temps demandé</dt>
                <dd>{(metrics.requestedSimulationSeconds ?? metrics.simulatedSeconds).toFixed(1)} s</dd>
              </div>
              <div>
                <dt>Temps intégré CFL</dt>
                <dd title="Le pas effectif est clampé sur GPU et n’est pas lu automatiquement.">
                  {metrics.integratedSimulationSeconds == null
                    ? 'Non mesuré'
                    : `${metrics.integratedSimulationSeconds.toFixed(1)} s`}
                </dd>
              </div>
              <div><dt>Interop</dt><dd>ExternalTexture</dd></div>
              <div><dt>Readback</dt><dd>Aucun</dd></div>
            </dl>
          </ControlSection>
        )}
      </PanelCategoryBody>

      {audienceMode === 'lab' && (
      <button className="text-button" type="button" onClick={onRestore}>Restaurer les paramètres 2D</button>
      )}
      </div>
      </div>
    </div>
  );
}
