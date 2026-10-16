import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { LiquidViewport, type LiquidViewportHandle } from './LiquidViewport';
import type { LiquidDisplayMode } from '../liquids/LiquidVisualRenderer';
import type { LiquidCommand } from '../liquids/commands';
import {
  decodeLiquidScene,
  createFiniteFuel5mlScene,
  FINITE_FUEL_5ML_SCENE_NAME,
  LiquidImportRevision,
  parseLiquidScene,
  type LiquidScene,
  type LiquidThermalMode,
} from '../liquids/scene';
import type { LiquidSnapshot, LiquidVelocityAdvection } from '../liquids/LiquidGpuSolver';
import type { RuntimeStatus } from '../types';
import { downloadJson } from '../utils/downloadBlob';
import '../liquid-lab.css';

interface Props {
  scene: LiquidScene;
  onSceneChange(scene: LiquidScene): void;
  paused: boolean;
  simulationSpeed: number;
  resetToken: number;
  onPausedChange(paused: boolean): void;
  onStatus(status: RuntimeStatus): void;
}

export type PlanarLabMode = 'flame' | 'liquid';

const asVolume = (m3: number) => {
  const litres = m3 * 1000;
  if (Math.abs(litres) >= 1) return `${litres.toFixed(2)} L`;
  const millilitres = m3 * 1_000_000;
  if (millilitres === 0) return '0 mL';
  if (Math.abs(millilitres) < 0.01) return `${millilitres.toExponential(2)} mL`;
  return `${millilitres.toFixed(2)} mL`;
};
const asResidual = (m3: number) => `${(m3 * 1_000_000).toExponential(2)} mL`;
const asGrams = (kg: number) => `${(kg * 1000).toPrecision(3)} g`;
const asJoules = (joules: number) => `${joules.toExponential(2)} J`;
const formatCaptureStamp = (date: Date) => {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
};
type SnapshotView = Pick<LiquidSnapshot, 'time' | 'steps' | 'ledger' | 'diagnostics'> & {
  capturedAt: string;
  thermal: Pick<NonNullable<LiquidSnapshot['thermal']>, 'mode' | 'ledger' | 'diagnostics'> | null;
};
type PendingScene = { scene: LiquidScene; source: 'file' | 'example' };
const isSmallBasin = (scene: LiquidScene) => scene.domain.width === 0.32
  && scene.domain.height === 0.24 && scene.domain.depth === 0.025;

export function LiquidLab({ scene, onSceneChange, paused, simulationSpeed, resetToken, onPausedChange, onStatus }: Props) {
  const [localResetToken, setLocalResetToken] = useState(0);
  const [tool, setTool] = useState<'water' | 'fuel' | 'ignite'>('water');
  const [rate, setRate] = useState(0.5);
  const [ignitionWatts, setIgnitionWatts] = useState(1000);
  const [radius, setRadius] = useState(0.045);
  const [zoom, setZoom] = useState(1);
  const [velocityAdvection, setVelocityAdvection] = useState<LiquidVelocityAdvection>('semi-lagrangian-v1');
  const [displayMode, setDisplayMode] = useState<LiquidDisplayMode>('visual');
  const [gridCandidate, setGridCandidate] = useState<64 | 128>(scene.domain.nx === 64 ? 64 : 128);
  const [pendingScene, setPendingScene] = useState<PendingScene | null>(null);
  const [notice, setNotice] = useState('Maintenez le pointeur dans le bac ou Espace au clavier pour verser.');
  const [snapshot, setSnapshot] = useState<SnapshotView | null>(null);
  const [diagnosing, setDiagnosing] = useState(false);
  const [stepping, setStepping] = useState(false);
  const diagnosingRef = useRef(false);
  const viewportRef = useRef<LiquidViewportHandle>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const importButtonRef = useRef<HTMLButtonElement>(null);
  const exampleButtonRef = useRef<HTMLButtonElement>(null);
  const pendingSceneRef = useRef<HTMLDivElement>(null);
  const importRevisionRef = useRef(new LiquidImportRevision());
  const parentResetSeenRef = useRef(resetToken);
  const mountedRef = useRef(true);
  const diagnosticRevisionRef = useRef(0);
  const stepRevisionRef = useRef(0);
  const stateRef = useRef({ scene, paused, rate, radius, ignitionWatts, tool, zoom, simulationSpeed, displayMode, velocityAdvection });
  stateRef.current = { scene, paused, rate, radius, ignitionWatts, tool, zoom, simulationSpeed, displayMode, velocityAdvection };

  const cancelPendingStep = () => {
    stepRevisionRef.current += 1;
    viewportRef.current?.cancelStep();
    setStepping(false);
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      importRevisionRef.current.invalidate();
      diagnosticRevisionRef.current += 1;
      viewportRef.current?.clearHeldCommands();
      viewportRef.current?.cancelStep();
    };
  }, []);

  useEffect(() => {
    if (parentResetSeenRef.current === resetToken) return;
    parentResetSeenRef.current = resetToken;
    importRevisionRef.current.invalidate();
    diagnosticRevisionRef.current += 1;
    viewportRef.current?.clearHeldCommands();
    cancelPendingStep();
    setPendingScene(null);
    setSnapshot(null);
    setNotice('Champs liquides réinitialisés depuis la scène logique.');
  }, [resetToken]);

  const reset = () => {
    importRevisionRef.current.invalidate();
    diagnosticRevisionRef.current += 1;
    viewportRef.current?.clearHeldCommands();
    cancelPendingStep();
    setPendingScene(null);
    setSnapshot(null);
    setLocalResetToken(value => value + 1);
    setNotice('Champs liquides réinitialisés depuis la scène logique.');
  };
  const stepOnce = async () => {
    if (stepping) return;
    const revision = ++stepRevisionRef.current;
    setStepping(true);
    try {
      const viewport = viewportRef.current;
      if (!viewport) throw new Error('Le viewport liquide n’est pas actif.');
      await viewport.step();
      if (mountedRef.current && revision === stepRevisionRef.current) {
        setNotice('Un pas isolé soumis. Capturez le bilan pour vérifier le temps intégré.');
      }
    } catch (error) {
      if (mountedRef.current && revision === stepRevisionRef.current) {
        setNotice(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (mountedRef.current && revision === stepRevisionRef.current) setStepping(false);
    }
  };
  const diagnose = async () => {
    if (diagnosingRef.current) {
      if (mountedRef.current) setNotice('Une lecture GPU est déjà en cours.');
      return null;
    }
    diagnosingRef.current = true;
    const revision = ++diagnosticRevisionRef.current;
    setDiagnosing(true);
    setNotice('Lecture GPU ponctuelle du bilan en cours…');
    try {
      const result = await viewportRef.current?.snapshot();
      if (!result) throw new Error('Le solveur liquide n’est pas prêt.');
      if (mountedRef.current && revision === diagnosticRevisionRef.current) {
        setSnapshot({
          time: result.time, steps: result.steps, ledger: result.ledger, diagnostics: result.diagnostics,
          capturedAt: formatCaptureStamp(new Date()),
          thermal: result.thermal ? {
            mode: result.thermal.mode,
            ledger: { ...result.thermal.ledger },
            diagnostics: { ...result.thermal.diagnostics },
          } : null,
        });
        setNotice('Bilan capturé sur demande. Les valeurs restent figées jusqu’à la prochaine capture.');
      }
      return result;
    } catch (error) {
      if (mountedRef.current && revision === diagnosticRevisionRef.current) {
        setNotice(error instanceof Error ? error.message : String(error));
      }
      throw error;
    } finally {
      diagnosingRef.current = false;
      if (mountedRef.current) setDiagnosing(false);
    }
  };
  const onImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    const revision = importRevisionRef.current.begin();
    setPendingScene(null);
    if (file.size > 128 * 1024) {
      setNotice('Scène trop volumineuse (128 Kio maximum).');
      return;
    }
    try {
      const next = decodeLiquidScene(await file.text());
      if (!mountedRef.current || !importRevisionRef.current.isCurrent(revision)) return;
      const domain = next.domain;
      const standard = domain.width === 2 && domain.height === 1.5 && domain.depth === 0.1
        && ((domain.nx === 128 && domain.ny === 96) || (domain.nx === 64 && domain.ny === 48));
      const experimental = isSmallBasin(next) && domain.nx === 64 && domain.ny === 48
        && next.thermalMode === 'reactive-v1';
      if (!standard && !experimental) {
        throw new Error('Domaines acceptés : 2 × 1,5 × 0,1 m à 128 × 96 ou 64 × 48 ; petit bac expérimental 0,32 × 0,24 × 0,025 m en thermique 64 × 48.');
      }
      setPendingScene({ scene: next, source: 'file' });
      setNotice(`« ${next.name} » validée. Appliquez pour réinitialiser les champs et la géométrie.`);
    } catch (error) {
      if (mountedRef.current && importRevisionRef.current.isCurrent(revision)) {
        setNotice(error instanceof Error ? error.message : String(error));
      }
    }
  };
  const previewExample = () => {
    importRevisionRef.current.invalidate();
    setPendingScene({ scene: createFiniteFuel5mlScene(), source: 'example' });
    setNotice('Exemple prêt à appliquer : 5 mL de carburant, grille 64 × 48, thermique expérimental. Appliquer réinitialisera les champs et mettra la simulation en pause. Ensuite, choisissez Allumer à 5 000 W ou Eau pour agir dans le bac.');
  };
  const applyImport = () => {
    if (!pendingScene) return;
    const { scene: nextScene, source } = pendingScene;
    importRevisionRef.current.invalidate();
    diagnosticRevisionRef.current += 1;
    viewportRef.current?.clearHeldCommands();
    cancelPendingStep();
    if (source === 'example' || isSmallBasin(nextScene)) onPausedChange(true);
    if (isSmallBasin(nextScene)) {
      setRadius(0.01);
      setIgnitionWatts(100);
      setTool('ignite');
    }
    onSceneChange(nextScene);
    if (nextScene.thermalMode === 'cold' && tool === 'ignite') setTool('water');
    setGridCandidate(nextScene.domain.nx === 64 ? 64 : 128);
    setPendingScene(null);
    setSnapshot(null);
    setLocalResetToken(value => value + 1);
    setNotice(isSmallBasin(nextScene)
      ? 'Petit bac expérimental appliqué en pause · allumeur 100 W, rayon 1 cm. Placez-le au-dessus du carburant. La combustion reste à observer.'
      : source === 'example'
      ? 'Exemple appliqué en pause ; champs dynamiques réinitialisés. Pour essayer l’allumeur, choisissez Allumer et réglez 5 000 W. Eau reste disponible dans le même bac.'
      : 'Scène logique chargée ; champs dynamiques réinitialisés.');
    requestAnimationFrame(() => (source === 'example' ? exampleButtonRef : importButtonRef).current?.focus());
  };
  const applyGrid = () => {
    if (gridCandidate === scene.domain.nx) return;
    if (isSmallBasin(scene) && gridCandidate !== 64) {
      setNotice('Le petit bac expérimental reste limité à 64 × 48.');
      return;
    }
    try {
      const next = parseLiquidScene({
        ...scene,
        domain: { ...scene.domain, nx: gridCandidate, ny: gridCandidate === 64 ? 48 : 96 },
      });
      importRevisionRef.current.invalidate();
      diagnosticRevisionRef.current += 1;
      viewportRef.current?.clearHeldCommands();
      cancelPendingStep();
      onSceneChange(next);
      setPendingScene(null);
      setSnapshot(null);
      setLocalResetToken(value => value + 1);
      setNotice(`Grille ${next.domain.nx} × ${next.domain.ny} appliquée ; champs réinitialisés.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    }
  };
  const applyThermalMode = (thermalMode: LiquidThermalMode) => {
    if (thermalMode === scene.thermalMode) return;
    if (isSmallBasin(scene) && thermalMode !== 'reactive-v1') {
      setNotice('Le petit bac expérimental reste limité au modèle thermique.');
      return;
    }
    try {
      const next = parseLiquidScene({ ...scene, thermalMode });
      importRevisionRef.current.invalidate();
      diagnosticRevisionRef.current += 1;
      viewportRef.current?.clearHeldCommands();
      cancelPendingStep();
      if (thermalMode === 'cold' && tool === 'ignite') setTool('water');
      onSceneChange(next);
      setPendingScene(null);
      setSnapshot(null);
      setLocalResetToken(value => value + 1);
      setNotice(thermalMode === 'cold'
        ? 'Modèle froid activé ; champs réinitialisés depuis la scène logique.'
        : 'Modèle chaleur et combustion expérimental activé ; champs réinitialisés depuis la scène logique.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    }
  };

  useEffect(() => {
    pendingSceneRef.current?.scrollIntoView({ block: 'nearest' });
  }, [pendingScene]);

  useEffect(() => {
    const ensureActive = () => {
      if (!mountedRef.current) throw new Error('Le laboratoire liquide n’est plus monté.');
    };
    const api: NonNullable<Window['__FLAME_LAB_LIQUID_TEST_API__']> = {
      waitUntilReady: () => {
        ensureActive();
        return viewportRef.current?.waitUntilReady() ?? Promise.reject(new Error('Viewport liquide absent.'));
      },
      getState: () => {
        ensureActive();
        return { ...stateRef.current, scene: structuredClone(stateRef.current.scene), ready: viewportRef.current?.isReady() ?? false };
      },
      setHeldCommands: (commands: readonly LiquidCommand[]) => {
        ensureActive();
        viewportRef.current?.setHeldCommands(commands);
      },
      pause: (next: boolean) => { ensureActive(); if (!next) cancelPendingStep(); onPausedChange(next); },
      step: (commands) => {
        ensureActive();
        return viewportRef.current?.step(commands) ?? Promise.reject(new Error('Viewport liquide absent.'));
      },
      cancelStep: () => { ensureActive(); cancelPendingStep(); },
      reset: () => { ensureActive(); reset(); },
      setVelocityAdvection: (mode) => {
        ensureActive();
        if (mode !== 'semi-lagrangian-v1' && mode !== 'maccormack-bounded-v1') {
          throw new Error('Variante de transport liquide inconnue.');
        }
        const current = stateRef.current;
        if (!current.paused || diagnosingRef.current) {
          throw new Error('Mettre en pause et terminer le bilan avant de changer de transport.');
        }
        if (mode === 'maccormack-bounded-v1' && (current.scene.thermalMode !== 'reactive-v1'
          || current.scene.domain.nx !== 64 || current.scene.domain.ny !== 48)) {
          throw new Error('Transport expérimental réservé au modèle réactif 64 × 48.');
        }
        viewportRef.current?.invalidateForReset();
        reset();
        setVelocityAdvection(mode);
        setNotice(mode === 'maccormack-bounded-v1'
          ? 'Transport corrigé expérimental sélectionné ; champs réinitialisés. Variante non qualifiée.'
          : 'Transport de référence rétabli ; champs réinitialisés.');
      },
      diagnostic: () => { ensureActive(); return diagnose(); },
    };
    window.__FLAME_LAB_LIQUID_TEST_API__ = api;
    return () => {
      if (window.__FLAME_LAB_LIQUID_TEST_API__ === api) delete window.__FLAME_LAB_LIQUID_TEST_API__;
    };
  });

  return (
    <div className="liquid-lab">
      <LiquidViewport
        ref={viewportRef}
        scene={scene}
        resetToken={resetToken + localResetToken}
        paused={paused}
        simulationSpeed={simulationSpeed}
        displayMode={displayMode}
        velocityAdvection={velocityAdvection}
        tool={tool}
        litresPerSecond={rate}
        ignitionWatts={ignitionWatts}
        radius={radius}
        zoom={zoom}
        onStatus={onStatus}
      />
      <div className="liquid-lab__panel" role="region" aria-label="Outils du laboratoire liquide">
        <div className="liquid-lab__heading">
          <p className="eyebrow">LABORATOIRE 2D · {scene.thermalMode === 'cold' ? 'FROID' : 'THERMIQUE EXPÉRIMENTAL'}</p>
          <h2>Liquides</h2>
          <p>{isSmallBasin(scene) ? 'Petit bac expérimental' : 'Bac fixe'} · {scene.domain.width} × {scene.domain.height} × {scene.domain.depth} m · {scene.domain.nx} × {scene.domain.ny}</p>
        </div>
        <p className="liquid-lab__lead">Expérimental. Chargez le bac de 5 mL, ou versez avec Eau.</p>
        <div className="liquid-lab__actions" role="group" aria-label="Exemples de scènes liquides">
          <button ref={exampleButtonRef} className="liquid-lab__example" type="button" onClick={previewExample}>{FINITE_FUEL_5ML_SCENE_NAME}</button>
        </div>
        {pendingScene && <div ref={pendingSceneRef} className="liquid-lab__import" role="group" aria-label="Scène à appliquer">
          <span>{pendingScene.scene.name} · {pendingScene.scene.solids.length} obstacles · {pendingScene.scene.domain.nx} × {pendingScene.scene.domain.ny}</span>
          {pendingScene.source === 'example' && <span>5 mL de carburant · modèle thermique expérimental · application en pause</span>}
          <button type="button" onClick={applyImport}>Appliquer et réinitialiser</button>
          <button type="button" onClick={() => {
            importRevisionRef.current.invalidate();
            const source = pendingScene.source;
            setPendingScene(null);
            requestAnimationFrame(() => (source === 'example' ? exampleButtonRef : importButtonRef).current?.focus());
          }}>Annuler</button>
        </div>}
        <fieldset className="liquid-lab__tools">
          <legend>Action dans le bac</legend>
          <button type="button" aria-pressed={tool === 'water'} onClick={() => { viewportRef.current?.clearHeldCommands(); setTool('water'); }}>Eau</button>
          <button type="button" aria-pressed={tool === 'fuel'} onClick={() => { viewportRef.current?.clearHeldCommands(); setTool('fuel'); }}>{scene.thermalMode === 'cold' ? 'Carburant froid' : 'Carburant'}</button>
          {scene.thermalMode === 'reactive-v1' && <button type="button" aria-pressed={tool === 'ignite'} onClick={() => { viewportRef.current?.clearHeldCommands(); setTool('ignite'); }}>Allumer</button>}
        </fieldset>
        {tool === 'ignite' && scene.thermalMode === 'reactive-v1' ? <label className="liquid-lab__rate">
          <span>Puissance de l’allumeur <strong className="tabular-nums">{ignitionWatts.toFixed(0)} W</strong></span>
          <input type="range" min="0" max="5000" step="50" value={ignitionWatts} onChange={event => setIgnitionWatts(Number(event.currentTarget.value))} />
        </label> : <label className="liquid-lab__rate">
          <span>Débit <strong className="tabular-nums">{rate.toFixed(2)} L/s</strong></span>
          <input type="range" min="0.05" max="5" step="0.05" value={rate} onChange={event => setRate(Number(event.currentTarget.value))} />
        </label>}
        <label className="liquid-lab__rate">
          <span>{tool === 'ignite' ? 'Rayon de l’allumeur' : 'Rayon de versement'} <strong className="tabular-nums">{(radius * 100).toFixed(1)} cm</strong></span>
          <input type="range" min="0.005" max="0.25" step="0.005" value={radius} onChange={event => setRadius(Number(event.currentTarget.value))} />
        </label>
        <div className="liquid-lab__actions" role="group" aria-label="Transport du bac">
          <button type="button" onClick={() => { if (paused) cancelPendingStep(); onPausedChange(!paused); }}>{paused ? 'Reprendre' : 'Pause'}</button>
          <button type="button" disabled={!paused || stepping} onClick={() => { void stepOnce(); }}>{stepping ? 'Pas en cours…' : 'Pas'}</button>
          <button type="button" onClick={reset}>Réinitialiser</button>
        </div>
        <fieldset className="liquid-lab__tools" aria-describedby="liquid-render-hint">
          <legend>Affichage</legend>
          <button type="button" aria-pressed={displayMode === 'visual'} onClick={() => setDisplayMode('visual')}>Visuel</button>
          <button type="button" aria-pressed={displayMode === 'diagnostic'} onClick={() => setDisplayMode('diagnostic')}>Diagnostic</button>
        </fieldset>
        <p className="liquid-lab__hint" id="liquid-render-hint">{displayMode === 'visual'
          ? 'Contours lissés et lumière. La simulation reste identique.'
          : 'Cellules et couleurs de contrôle, sans halo.'}</p>
        <div className="liquid-lab__actions" role="group" aria-label="Zoom visuel">
          <button type="button" aria-label="Réduire le zoom" disabled={zoom <= 1} onClick={() => setZoom(value => Math.max(1, Math.round((value - 0.25) * 100) / 100))}>−</button>
          <span className="tabular-nums">{Math.round(zoom * 100)} %</span>
          <button type="button" aria-label="Agrandir le zoom" disabled={zoom >= 2} onClick={() => setZoom(value => Math.min(2, Math.round((value + 0.25) * 100) / 100))}>+</button>
          <button type="button" onClick={() => setZoom(1)}>Cadrer</button>
        </div>
        <details className="liquid-lab__advanced">
          <summary aria-describedby="liquid-advanced-hint">Options avancées</summary>
          <p className="liquid-lab__hint" id="liquid-advanced-hint">Changer la grille ou le modèle réinitialise les champs. La grille 64 × 48 réduit le coût de simulation.</p>
          <fieldset className="liquid-lab__thermal">
            <legend>Modèle · changer réinitialise les champs</legend>
            <button type="button" disabled={isSmallBasin(scene)} aria-pressed={scene.thermalMode === 'cold'} onClick={() => applyThermalMode('cold')}>Froid</button>
            <button type="button" aria-pressed={scene.thermalMode === 'reactive-v1'} onClick={() => applyThermalMode('reactive-v1')}>Chaleur et combustion · expérimental</button>
          </fieldset>
          <div className="liquid-lab__grid">
            <label htmlFor="liquid-grid-size">Grille</label>
            <select id="liquid-grid-size" value={gridCandidate} onChange={event => setGridCandidate(Number(event.currentTarget.value) as 64 | 128)}>
              <option value={128} disabled={isSmallBasin(scene)}>128 × 96 · détail</option>
              <option value={64}>64 × 48 · budget</option>
            </select>
            <button type="button" disabled={gridCandidate === scene.domain.nx} onClick={applyGrid}>Appliquer et réinitialiser</button>
          </div>
        </details>
        <details className="liquid-lab__advanced">
          <summary>Fichiers et bilan</summary>
          <p className="liquid-lab__hint">La scène enregistre la configuration initiale, pas les champs simulés. Un import est présenté avant application et réinitialisation.</p>
          <div className="liquid-lab__actions">
            <button type="button" onClick={() => downloadJson('flame-lab-liquides-scene-v2.json', scene)}>Exporter scène</button>
            <button ref={importButtonRef} type="button" onClick={() => fileRef.current?.click()}>Importer scène</button>
          </div>
          <button className="liquid-lab__diagnostic" type="button" disabled={diagnosing} onClick={() => { void diagnose().catch(() => undefined); }}>
            {diagnosing ? 'Lecture en cours…' : 'Capturer le bilan'}
          </button>
          <p className="liquid-lab__hint">Le bilan est une capture sur demande, pas une mesure continue.</p>
          {snapshot && <div className="liquid-lab__balance" role="region" aria-label="Dernier bilan liquide">
            <strong>Dernier bilan figé · {snapshot.capturedAt} · t = {snapshot.time.toFixed(2)} s</strong>
          <span>Eau · initial {asVolume(snapshot.ledger.initialWaterM3)} · demandé {asVolume(snapshot.ledger.requestedWaterM3)} · admis {asVolume(snapshot.ledger.acceptedWaterM3)} · rejeté {asVolume(snapshot.ledger.rejectedWaterM3)}</span>
          <span>Présent {asVolume(snapshot.ledger.presentWaterM3)} · sorti {asVolume(snapshot.ledger.outWaterM3)} · résidu {asResidual(snapshot.ledger.residualWaterM3)}</span>
          <span>Carburant · initial {asVolume(snapshot.ledger.initialFuelM3)} · demandé {asVolume(snapshot.ledger.requestedFuelM3)} · admis {asVolume(snapshot.ledger.acceptedFuelM3)} · rejeté {asVolume(snapshot.ledger.rejectedFuelM3)}</span>
          <span>Présent {asVolume(snapshot.ledger.presentFuelM3)} · sorti {asVolume(snapshot.ledger.outFuelM3)} · résidu {asResidual(snapshot.ledger.residualFuelM3)}</span>
          <span>Air équivalent aux doses admises (est.) {asGrams(snapshot.ledger.displacedAirKg)} · CFL {snapshot.diagnostics.maxCfl.toFixed(2)}</span>
          {(snapshot.diagnostics.halt || snapshot.diagnostics.flag !== 0) && <span role="alert">Solveur arrêté ou invalide · code {snapshot.diagnostics.flag} · fraction {snapshot.diagnostics.maximumFractionViolation.toExponential(3)} · |dt × div| {snapshot.diagnostics.maxDivergenceDt.toExponential(3)} · pression {snapshot.diagnostics.pressureFailure}</span>}
          {snapshot.thermal && <>
            <strong>Bilan thermique figé · expérimental</strong>
            <span>Température max {snapshot.steps === 0
              ? 'indisponible avant le premier pas validé'
              : snapshot.thermal.diagnostics.maxTemperatureK > 0
              ? `${snapshot.thermal.diagnostics.maxTemperatureK.toFixed(1)} K`
              : 'indisponible (diagnostic nul)'} · combustible brûlé {asGrams(snapshot.thermal.ledger.burnedFuel)}</span>
            <span>Évaporation eau {asGrams(snapshot.thermal.ledger.evaporatedWater)} · carburant {asGrams(snapshot.thermal.ledger.evaporatedFuel)}</span>
            <span>Allumeur {asJoules(snapshot.thermal.ledger.igniterEnergy)} · perte thermique {asJoules(snapshot.thermal.ledger.heatLoss)}</span>
            <span>Résidu masse {asGrams(snapshot.thermal.diagnostics.massResidualKg)} · énergie {asJoules(snapshot.thermal.diagnostics.energyResidualJ)}</span>
          </>}
        </div>}
        </details>
        <p className="liquid-lab__hint">Quitter Liquides réinitialise les champs ; la configuration de scène reste disponible.</p>
        <input ref={fileRef} type="file" accept=".json,application/json" aria-label="Fichier de scène liquide" onChange={event => { void onImport(event); }} hidden />
        <p className="liquid-lab__notice" role="status" aria-live="polite">{notice}</p>
      </div>
    </div>
  );
}
