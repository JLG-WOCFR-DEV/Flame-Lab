import { VOLUME_LOOK_PRESETS, type VolumeLookPresetId } from '../../workbench/lookPresets';
import { DialRoot } from 'dialkit';
import type { VolumeControls, VolumeQuality } from '../../types';
import { VOLUME_QUALITY_PROFILES } from '../../volume/quality';
import type { RuntimeMetricsStore } from '../../metrics/runtimeMetricsStore';
import { ControlHelp, ControlSection, ResetButton, Slider } from '../ControlPrimitives';
import { VolumeDialBridge, VolumeLookExtras } from '../VolumeDialBridge';
import {
  DEFAULT_VOLUME_CONTROLS,
  VOLUME_CONTROL_GROUPS,
  VOLUME_RENDER_SCALE_PRESETS,
} from '../volumeControlConfig';
import { toneLutLabel } from '../../volume/toneLut';
import {
  applyVolumeControlGroup,
  type VolumeControlChange,
} from '../volumePanelShared';
import { useEffect, useState } from 'react';
import { useVolumeMetrics } from '../../metrics/runtimeMetricsStore';
import {
  compareLookSnapshots,
  createLookSnapshot,
  lookSnapshotFileName,
  nextLookAbSlot,
  applyLookSnapshot,
  type LookSnapshot,
} from '../../diagnostics/lookSnapshot';
import { downloadJson } from '../../utils/downloadBlob';
import { LOOK_SLOTS_CHANGE_EVENT, loadLookSlots, saveLookSlots } from '../../workbench/lookSlots';
import type { WorkbenchAudienceMode } from '../../workbench/workbenchPreferences';
import type { LookImageComparisonController } from '../../hooks/useLookImageComparison';

const RAYMARCH_OPT_IN_PRESETS = [
  { steps: 64, label: '64 · Détail', title: 'Détail élevé · coût GPU modéré' },
  { steps: 128, label: '128 · Fin', title: 'Très haute qualité · coût GPU élevé' },
  { steps: 192, label: '192 · Cinéma', title: 'Cinéma opt-in · coût GPU très élevé' },
  { steps: 256, label: '256 · Extrême', title: 'Extrême · coût GPU maximal, usage ponctuel' },
] as const;

function HybridRuntimeNotice({
  controls,
  metricsStore,
}: {
  controls: VolumeControls;
  metricsStore: RuntimeMetricsStore;
}) {
  const metrics = useVolumeMetrics(metricsStore);
  if (!metrics.adaptiveRayActive) return null;
  return (
    <p className="control-note" data-tone="warn">
      Qualité automatique · <strong>{metrics.hybridMode ?? '—'}</strong>
      {' · '}rendu {metrics.effectiveRaySteps} pas (cible {controls.raySteps})
      {' · '}pression {metrics.effectivePressureIterations ?? '—'}/{controls.pressureIterations}
      {' · '}échelle {(metrics.effectiveRenderScale ?? controls.renderScale).toFixed(2)}
      {' · '}sous-pas max {metrics.maxSubstepsBudget ?? '—'}
      {' · '}qualité conservée {((metrics.hybridQualityRetention ?? 1) * 100).toFixed(0)}&nbsp;%
    </p>
  );
}

interface VolumeLookCategoryProps {
  controls: VolumeControls;
  quality: VolumeQuality;
  metricsStore: RuntimeMetricsStore;
  onChange: VolumeControlChange;
  audienceMode?: WorkbenchAudienceMode;
  lookImageComparison?: LookImageComparisonController;
}

export function VolumeLookCategory({
  controls,
  quality,
  metricsStore,
  onChange,
  audienceMode = 'lab',
  lookImageComparison,
}: VolumeLookCategoryProps) {
  const creation = audienceMode === 'creation';
  const profile = VOLUME_QUALITY_PROFILES[quality];
  const [lookSlots, setLookSlots] = useState(loadLookSlots);
  const [lookHint, setLookHint] = useState<string | null>(null);
  useEffect(() => {
    const sync = () => setLookSlots(loadLookSlots());
    window.addEventListener(LOOK_SLOTS_CHANGE_EVENT, sync);
    return () => window.removeEventListener(LOOK_SLOTS_CHANGE_EVENT, sync);
  }, []);
  const lookA = lookSlots.a;
  const lookB = lookSlots.b;
  const lookCompare = lookA && lookB ? compareLookSnapshots(lookA, lookB) : null;
  const commitSlots = (next: { a: LookSnapshot | null; b: LookSnapshot | null }) => {
    setLookSlots(next);
    saveLookSlots(next);
  };
  const storeSlot = (slot: 'a' | 'b') => {
    commitSlots({
      ...lookSlots,
      [slot]: createLookSnapshot({ controls, label: slot.toUpperCase() }),
    });
    setLookHint(`Look ${slot.toUpperCase()} mémorisé`);
  };
  const applySlot = (snapshot: LookSnapshot | null) => {
    if (!snapshot) return;
    applyLookSnapshot(snapshot, onChange);
    setLookHint(`Look ${snapshot.label}`);
  };
  const swapSlot = nextLookAbSlot(lookSlots, controls);
  const canSwap = Boolean(lookA && lookB && lookCompare && !lookCompare.identical);
  return (
    <>
      {lookImageComparison && <button type="button" className="secondary-button" onClick={lookImageComparison.takes.show}>Comparer les prises</button>}
      <div className="look-ab-bar" role="group" aria-label="Look A / B">
        {(['a', 'b'] as const).map((slot) => {
          const snapshot = slot === 'a' ? lookA : lookB;
          const name = slot.toUpperCase();
          return (
            <div key={slot} className="look-ab-bar__slot">
              <button
                type="button"
                className="secondary-button"
                data-filled={snapshot ? 'true' : 'false'}
                aria-label={snapshot
                  ? `Appliquer le look ${name}`
                  : `Mémoriser le look courant dans ${name}`}
                data-tip={snapshot
                  ? `Appliquer ${name} · ${snapshot.fingerprint.values.raySteps} pas`
                  : `Mémoriser le look courant dans ${name}`}
                onClick={() => (snapshot ? applySlot(snapshot) : storeSlot(slot))}
              >
                {name}
              </button>
              {snapshot && (
                <button
                  type="button"
                  className="text-button"
                  data-tip={`Écraser ${name} avec le look courant`}
                  aria-label={`Écraser le slot ${name}`}
                  onClick={() => storeSlot(slot)}
                >
                  ↻
                </button>
              )}
            </div>
          );
        })}
        <button
          type="button"
          className="text-button"
          disabled={!canSwap || !swapSlot}
          data-tip="Basculer entre les looks A et B"
          aria-label="Basculer Look A / B"
          onClick={() => {
            if (!swapSlot) return;
            applySlot(swapSlot === 'a' ? lookA : lookB);
          }}
        >
          ⇄
        </button>
        <button
          type="button"
          className="text-button"
          disabled={!lookCompare}
          data-tip="Exporter la comparaison JSON (pas de PNG, pas de GPU)"
          aria-label="Exporter la comparaison Look A / B"
          onClick={() => {
            if (!lookCompare) return;
            downloadJson(lookSnapshotFileName('compare-ab'), lookCompare);
          }}
        >
          Δ
        </button>
        <button
          type="button"
          className="secondary-button"
          data-look-compare="images"
          disabled={!lookImageComparison || Boolean(lookImageComparison.disabledReason) || lookImageComparison.busy}
          data-tip={lookImageComparison?.disabledReason ?? 'Capturer deux PNG figés A/B, même seed et même caméra'}
          aria-label="Comparer les images A/B"
          onClick={() => lookImageComparison?.run()}
        >
          {lookImageComparison?.busy ? 'Capture…' : 'Comparer les images A/B'}
        </button>
      </div>
      {lookImageComparison?.disabledReason && (
        <p className="control-note control-note--compact" data-tone="warn" data-look-compare-gate="true">
          {lookImageComparison.disabledReason}
        </p>
      )}
      {(lookHint || lookCompare) && (
        <p className="control-note control-note--compact" data-tone={lookCompare?.identical ? 'ok' : 'warn'}>
          {lookHint ? `${lookHint}${lookCompare ? ` · ${lookCompare.summary}` : ''}` : lookCompare?.summary}
        </p>
      )}

      <div className="look-tone">
        <Slider
          label={`Courbe tonale · ${toneLutLabel(controls.toneLut)}`}
          value={controls.toneLut}
          min={0}
          max={1}
          step={0.01}
          digits={2}
          valueText={(value) => toneLutLabel(value)}
          onChange={(value) => onChange('toneLut', value)}
        />
        <ControlHelp
          label="Aide · courbe tonale"
          tip="Doux · ACES · Contrasté — look seulement, pas Beer–Lambert. Contraste filmique après ACES. N’altère pas l’absorption volumétrique."
        />
      </div>

      <label
        className="select-row"
        data-tip="Auto suit le profil (Fluide/Équil. coupées, Cinéma on). Forcer allume un second raymarch d’ombre. Pas un SLA, pas un slider de pas."
      >
        <span>Ombres volume</span>
        <select
          value={
            controls.volumeShadows === 'off' || controls.volumeShadows === 'on'
              ? controls.volumeShadows
              : 'auto'
          }
          onChange={(event) => {
            const value = event.currentTarget.value;
            onChange(
              'volumeShadows',
              value === 'off' || value === 'on' ? value : 'auto',
            );
          }}
        >
          <option value="auto">Auto · profil</option>
          <option value="off">Coupées</option>
          <option value="on">Forcées</option>
        </select>
      </label>

      <div className="dialkit-control-card">
        <div className="dialkit-inline-host" data-folder="Rendu">
          <VolumeDialBridge
            key={audienceMode}
            controls={controls}
            onChange={onChange}
            folder="Rendu"
            audienceMode={audienceMode}
          />
          <DialRoot mode="inline" theme="dark" productionEnabled defaultOpen />
        </div>
        <div className="preset-row preset-row--look" role="group" aria-label="Presets look">
          {VOLUME_LOOK_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              data-tip={preset.hint}
              data-look-preset={preset.id as VolumeLookPresetId}
              onClick={() => {
                for (const [key, value] of Object.entries(preset.patch)) {
                  onChange(key as keyof typeof controls, value as never);
                }
              }}
            >
              <span>{preset.label}</span>
            </button>
          ))}
        </div>
        <details className="look-quality-more">
          <summary>
            Paliers manuels
            <ControlHelp
              label="Aide · paliers manuels"
              tip="Pas de raymarch, résolution interne et débruitage. Le curseur Look ↔ Physique est dans Fichier. 192/256 pas = budgets ponctuels, jamais auto par profil."
            />
          </summary>
          <div className="preset-row preset-row--four preset-row--raymarch" role="group" aria-label="Paliers raymarch manuels">
            {RAYMARCH_OPT_IN_PRESETS.map((preset) => (
              <button
                key={preset.steps}
                type="button"
                data-active={controls.raySteps === preset.steps ? 'true' : 'false'}
                aria-pressed={controls.raySteps === preset.steps}
                data-tip={preset.title}
                data-look-quality="raymarch"
                onClick={() => onChange('raySteps', preset.steps)}
              >
                <span>{preset.label}</span>
              </button>
            ))}
          </div>
          <div className="preset-row preset-row--three" role="group" aria-label="Résolution interne du volume">
            {VOLUME_RENDER_SCALE_PRESETS.map((preset) => {
              const active = Math.abs(controls.renderScale - preset.scale) < 0.02;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-active={active ? 'true' : 'false'}
                  aria-pressed={active}
                  data-tip={preset.hint}
                  data-look-quality="resolution"
                  onClick={() => onChange('renderScale', preset.scale)}
                >
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>
          <label className="toggle-row" data-look-quality="denoise">
            <span>Débruitage spatial</span>
            <input
              type="checkbox"
              checked={controls.denoise}
              onChange={(event) => onChange('denoise', event.currentTarget.checked)}
            />
          </label>
          <label className="toggle-row" data-look-quality="emission-reconstruction">
            <span>
              Lisser l’émission · expérimental
              <ControlHelp label="Aide · lisser l’émission" tip="Atténue le grain des flammes. Ajoute un coût GPU et peut adoucir les détails. Désactivé par défaut ; sauvegardé avec la scène." />
            </span>
            <input
              type="checkbox"
              checked={controls.emissionReconstruction === true}
              aria-label="Lisser l’émission · expérimental"
              onChange={(event) => onChange('emissionReconstruction', event.currentTarget.checked)}
            />
          </label>
          <div className="dialkit-reset-row" aria-label="Réinitialiser le budget du profil">
            <span>Réinitialiser</span>
            <ResetButton
              label="Profil"
              onClick={() => applyVolumeControlGroup(onChange, {
                qualityPolicy: DEFAULT_VOLUME_CONTROLS.qualityPolicy,
                adaptiveSimulationQuality: DEFAULT_VOLUME_CONTROLS.adaptiveSimulationQuality,
                pressureIterations: profile.defaultPressureIterations,
                raySteps: profile.defaultRaySteps,
                renderScale: profile.defaultRenderScale,
                denoise: profile.defaultDenoise,
                emissionReconstruction: false,
                denoiseStrength: DEFAULT_VOLUME_CONTROLS.denoiseStrength,
                sharpen: profile.defaultSharpen,
                sharpenAmount: profile.defaultSharpenAmount,
              })}
            />
          </div>
        </details>
      </div>

      {!creation && (
        <ControlSection
          title="Budget hybride & anti-grain"
          defaultOpen={false}
          hint="Plus de pas + dither blue-noise + denoise soft. Hybride CPU/GPU : le CPU lit les timestamps et assouplit ray/scale sans muter les curseurs. Pression/sous-pas s’adaptent seulement si « Adaptation simulation » est on. Mode Fixe = budgets exacts."
        >
          <HybridRuntimeNotice controls={controls} metricsStore={metricsStore} />
        </ControlSection>
      )}

      {!creation && (
      <>
      <ControlSection
        title="Ombre volumétrique"
        defaultOpen={false}
        action={<ResetButton label="Réinit." onClick={() => applyVolumeControlGroup(onChange, VOLUME_CONTROL_GROUPS.lookShadow)} />}
      >
        <Slider label="Powder" value={controls.powderStrength} min={0} max={1} step={0.01} onChange={(value) => onChange('powderStrength', value)} />
        <Slider label="Asymétrie phase" value={controls.asymmetry} min={-0.5} max={0.5} step={0.01} onChange={(value) => onChange('asymmetry', value)} />
      </ControlSection>

      <ControlSection
        title="Post-process"
        defaultOpen={false}
        hint="Temporel = historique GPU (pas de readback). Un damp trop haut laisse des traînées sur panaches rapides. RCAS restaure le micro-contraste sans remonter la grille."
        action={<ResetButton label="Réinit." onClick={() => applyVolumeControlGroup(onChange, VOLUME_CONTROL_GROUPS.lookPost)} />}
      >
        <label className="toggle-row">
          <span>Denoise spatial</span>
          <input
            type="checkbox"
            checked={controls.denoise}
            onChange={(event) => onChange('denoise', event.currentTarget.checked)}
          />
        </label>
        <label className="select-row">
          <span>Noyau spatial</span>
          <select
            value={controls.denoiseMode}
            disabled={!controls.denoise}
            onChange={(event) => onChange(
              'denoiseMode',
              event.currentTarget.value as 'gaussian' | 'bilateral',
            )}
          >
            <option value="bilateral">Bilatéral · bords préservés</option>
            <option value="gaussian">Gaussian · plus doux</option>
          </select>
        </label>
        <label className="toggle-row">
          <span>Denoise temporel (after-image)</span>
          <input
            type="checkbox"
            checked={controls.temporalDenoise}
            onChange={(event) => onChange('temporalDenoise', event.currentTarget.checked)}
          />
        </label>
        <Slider
          label="Persistance temporelle"
          value={controls.temporalDenoiseDamp}
          min={0.5}
          max={0.95}
          step={0.01}
          digits={2}
          onChange={(value) => onChange('temporalDenoiseDamp', value)}
        />
        <label className="toggle-row">
          <span>Accentuation RCAS</span>
          <input
            type="checkbox"
            checked={controls.sharpen}
            onChange={(event) => onChange('sharpen', event.currentTarget.checked)}
          />
        </label>
        <Slider
          label="Force accentuation"
          value={controls.sharpenAmount}
          min={0}
          max={1}
          step={0.01}
          digits={2}
          onChange={(value) => onChange('sharpenAmount', value)}
        />
        <Slider label="Rayon bloom" value={controls.bloomRadius} min={0} max={2} step={0.05} onChange={(value) => onChange('bloomRadius', value)} />
        <Slider label="Seuil bloom" value={controls.bloomThreshold} min={0} max={2} step={0.05} onChange={(value) => onChange('bloomThreshold', value)} />
      </ControlSection>

      <ControlSection
        title="Lumières scène"
        defaultOpen={false}
        action={<ResetButton label="Réinit." onClick={() => applyVolumeControlGroup(onChange, VOLUME_CONTROL_GROUPS.lookLights)} />}
      >
        <Slider label="Émissif mesh" value={controls.teapotEmissive} min={0} max={4} step={0.01} onChange={(value) => onChange('teapotEmissive', value)} />
      </ControlSection>

      <ControlSection title="Vue diagnostic" defaultOpen={false}>
        <VolumeLookExtras controls={controls} onChange={onChange} />
      </ControlSection>
      </>
      )}
    </>
  );
}
