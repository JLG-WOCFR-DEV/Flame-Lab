import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import type { VolumeFireViewportHandle } from '../components/VolumeFireViewport';
import type { FlameViewportHandle } from '../components/FlameViewport';
import type { PlanarLabMode } from '../components/LiquidLab';
import { DebugViewLegend } from '../components/DebugViewLegend';
import { ViewportToolbar } from '../components/ViewportToolbar';
import { ViewportInteractionPalette } from '../components/ViewportInteractionPalette';
import {ViewportBurstControl} from '../components/ViewportBurstControl';
import {ViewportFireAudio} from '../components/ViewportFireAudio';
import {ViewportChallenges} from '../components/ViewportChallenges';
import {useFireAudio} from '../audio/useFireAudio';
import { ViewportInteractionSurface } from '../components/ViewportInteractionSurface';
import { PresentationCaptureControls } from '../components/PresentationCaptureControls';
import { MatchInteractionSurface } from '../components/MatchInteractionSurface';
import { VolumeEmitterLayers } from '../components/volume-panel/VolumeEmitterLayers';
import { seedRecipeCameraBookmarkA } from '../workbench/cameraBookmarks';
import type { AgentDebugSnapshot } from '../diagnostics/agentDebugSnapshot';
import type { RuntimeMetricsStore } from '../metrics/runtimeMetricsStore';
import type { VolumeOperationToken } from '../operations/volumeOperationCoordinator';
import type {
  BackendMode,
  FlameControls,
  RuntimeStatus,
  VolumeControls,
  VolumeQuality,
} from '../types';
import { FLAME_LAB_VERSION } from '../version';
import { VOLUME_QUALITY_PROFILES } from '../volume/quality';
import { VolumeLoadingPreview } from '../components/VolumeLoadingPreview';
import type { PerformanceScenarioIdentity } from '../hooks/usePerformanceScenario';
import { createBasinScene } from '../liquids/scene';
import type { VolumeOperationBusyState } from '../hooks/useVolumeOperationController';
import type { VolumeSceneWorkspace } from '../hooks/useVolumeSceneWorkspace';
import type { VolumeWelcomeController } from '../hooks/useVolumeWelcome';
import { VolumeWelcomeCard } from '../components/VolumeWelcomeCard';
import { presentationAllowsInteraction } from '../workbench/presentationMode';
import { usePlanarMetrics } from '../metrics/runtimeMetricsStore';
import {
  viewportPatternInk,
  type ViewportAppearance,
} from '../viewport/viewportAppearance';
import {
  DEFAULT_VOLUME_INTERACTION_SETTINGS,
  createInteractionStroke,
  sanitizeVolumeInteractionSettings,
  type InteractionStrokeV1,
  type VolumeInteractionSettings,
  type VolumeInteractionTool,
} from '../interactions/interactionStroke';
import '../liquid-lab.css';
import {DEFAULT_BREATH_SETTINGS,type BreathImpulseRequest,type BreathOutcome} from '../interactions/breathGesture';

function breathNotice(outcome:BreathOutcome):string {
  if(outcome==='queued')return 'Souffle visuel enregistré · impulsion orientée pendant 0,4 s de simulation.';
  if(outcome==='forces-full')return 'Les huit forces de la scène sont occupées. Retirez une force pour souffler ; vos forces sont conservées.';
  if(outcome==='outside')return 'Visez l’intérieur du domaine pour souffler.';
  return 'Le Souffle est indisponible pour ce geste. Réessayez après la préparation du volume.';
}

const FlameViewport = lazy(async () => {
  const module = await import('../components/FlameViewport');
  return { default: module.FlameViewport };
});

const LiquidLab = lazy(async () => {
  const module = await import('../components/LiquidLab');
  return { default: module.LiquidLab };
});

const VolumeFireViewport = lazy(async () => {
  const module = await import('../components/VolumeFireViewport');
  return { default: module.VolumeFireViewport };
});

const PerformanceHud = lazy(async () => {
  const module = await import('../components/PerformanceHud');
  return { default: module.PerformanceHud };
});

// Internal, build-time rollback. `0` keeps the historical whole-object bridge
// and never enables or allocates the lazy V1 storage resource.
const LOCAL_VISUAL_INTERACTIONS_ENABLED = import.meta.env.VITE_INTERACTIVE_MATERIALS !== '0';

export interface AppViewportStageProps {
  backend: BackendMode;
  status: RuntimeStatus;
  metricsStore: RuntimeMetricsStore;
  planarControls: FlameControls;
  planarResetToken: number;
  planarLabMode: PlanarLabMode;
  liquidResetToken: number;
  liquidPaused: boolean;
  liquidSimulationSpeed: number;
  onLiquidPausedChange: (paused: boolean) => void;
  volumeControls: VolumeControls;
  volumeQuality: VolumeQuality;
  volumeCaptureToken: number;
  volumeViewportRef: MutableRefObject<VolumeFireViewportHandle | null>;
  planarViewportRef: MutableRefObject<FlameViewportHandle | null>;
  workspace: VolumeSceneWorkspace;
  operation: {
    active: VolumeOperationToken | null;
    busy: VolumeOperationBusyState;
  };
  performanceScenario: PerformanceScenarioIdentity;
  appearance: ViewportAppearance;
  /** When true, long profiler panels leave the HUD for the workbench drawer. */
  profilerDrawerOpen?: boolean;
  /** Création = quiet chrome (status strip owns metrics); Labo = full HUD. */
  audienceMode?: 'creation' | 'lab';
  debugLegendVisible?: boolean;
  presentationActive?: boolean;
  welcome?: VolumeWelcomeController;
  onDebugLegendVisibleChange?: (visible: boolean) => void;
  onExitPresentation?: () => void;
  onCameraFollowChange?: (enabled: boolean) => void;
  createDebugSnapshot(): AgentDebugSnapshot;
  setStatus: Dispatch<SetStateAction<RuntimeStatus>>;
  onPreferLowQuality?: () => void;
  autoQualityFallback?: boolean;
  allowFallbackLowQuality?: boolean;
}

function BackendViewportFallback({ isVolume }: { isVolume: boolean }) {
  return <>
    <canvas className="flame-canvas" aria-hidden="true" />
    {isVolume && <VolumeLoadingPreview />}
  </>;
}

function formatPlanarMacLabel(resolution: number | undefined): string {
  if (typeof resolution === 'number' && Number.isFinite(resolution) && resolution > 0) {
    return `${Math.round(resolution)}²`;
  }
  return '—';
}

function PlanarMetricsCaption({ metricsStore }: { metricsStore: RuntimeMetricsStore }) {
  const metrics = usePlanarMetrics(metricsStore);
  return (
    <>
      MILESTONE 0.3 · MAC {formatPlanarMacLabel(metrics.gridResolution)} · {metrics.pressureLevels || '—'} NIVEAUX MG
    </>
  );
}

function ViewportTitle({
  isVolume,
  metricsStore,
  quality,
  emitterCount,
}: {
  isVolume: boolean;
  metricsStore: RuntimeMetricsStore;
  quality: VolumeQuality;
  emitterCount: number;
}) {
  if (!isVolume) {
    return (
      <header className="title-block title-block--compact">
        <p className="eyebrow"><PlanarMetricsCaption metricsStore={metricsStore} /></p>
        <h1>Planar2D</h1>
      </header>
    );
  }
  const grid = VOLUME_QUALITY_PROFILES[quality].grid;
  return (
    <header className="title-block title-block--compact">
      <p className="eyebrow">
        {FLAME_LAB_VERSION} · {grid.join('×')} · {emitterCount} ém.
      </p>
      <h1>Volume3D</h1>
    </header>
  );
}

function VolumeOperationOverlays({ busy }: { busy: VolumeOperationBusyState }) {
  return (
    <>
      {busy.collisionValidation && (
        <div className="browser-baseline-overlay" role="status" aria-live="polite">
          <strong>Validation collision en cours</strong>
          <span>Les readbacks restent ponctuels et déclenchés uniquement par cette opération.</span>
        </div>
      )}
      {busy.browserBaseline && (
        <div className="browser-baseline-overlay" role="status" aria-live="polite">
          <strong>Baseline navigateur en cours</strong>
          <span>La scène utilisateur sera restaurée à la fin de la campagne.</span>
        </div>
      )}
      {busy.apertureCalibration && (
        <div className="browser-baseline-overlay" role="status" aria-live="polite">
          <strong>Sweep des apertures en cours</strong>
          <span>Cinq clamps sont comparés ; la scène utilisateur sera restaurée à la fin.</span>
        </div>
      )}
      {busy.smallCellStudy && (
        <div className="browser-baseline-overlay" role="status" aria-live="polite">
          <strong>Étude petites cellules en cours</strong>
          <span>Les voisinages recouvrants et l’oracle conservatif sont calculés dans un Worker, sans modifier le solveur actif.</span>
        </div>
      )}
      {busy.smallCellGpuRhs && (
        <div className="browser-baseline-overlay" role="status" aria-live="polite">
          <strong>Validation RHS GPU en cours</strong>
          <span>Les chemins clamp et redistribution sont rejoués sur le même champ, puis comparés au miroir CPU.</span>
        </div>
      )}
      {busy.ownershipCsr && (
        <div className="browser-baseline-overlay" role="status" aria-live="polite">
          <strong>Diagnostic ownership CSR en cours</strong>
          <span>Le RHS brut est lu, le finalize ownership est forcé une fois, puis la divergence GPU est comparée au miroir CPU.</span>
        </div>
      )}
      {busy.pressureConvergence && (
        <div className="browser-baseline-overlay" role="status" aria-live="polite">
          <strong>Convergence de pression en cours</strong>
          <span>Le même RHS et le même warm start sont rejoués pour plusieurs nombres d’itérations Jacobi.</span>
        </div>
      )}
      {busy.rigidMotionCampaign && (
        <div className="browser-baseline-overlay" role="status" aria-live="polite">
          <strong>Campagne de mouvement rigide en cours</strong>
          <span>La trajectoire avance au temps simulé, mesure plusieurs phases puis restaure la scène et les champs préservés.</span>
        </div>
      )}
      {busy.rigidMotionDiagnostic && (
        <div className="browser-baseline-overlay" role="status" aria-live="polite">
          <strong>Diagnostic de paroi mobile en cours</strong>
          <span>La vitesse, la fumée et la divergence sont lues ponctuellement puis comparées à la vitesse rigide couplée.</span>
        </div>
      )}
      {busy.geometricAperture && (
        <div className="browser-baseline-overlay" role="status" aria-live="polite">
          <strong>Référence géométrique en cours</strong>
          <span>Les contours de faces sont assemblés dans un Worker puis comparés au champ réellement utilisé par le solveur.</span>
        </div>
      )}
    </>
  );
}

export function AppViewportStage({
  backend,
  status,
  metricsStore,
  planarControls,
  planarResetToken,
  planarLabMode,
  liquidResetToken,
  liquidPaused,
  liquidSimulationSpeed,
  onLiquidPausedChange,
  volumeControls,
  volumeQuality,
  volumeCaptureToken,
  volumeViewportRef,
  planarViewportRef,
  workspace,
  operation,
  performanceScenario,
  appearance,
  profilerDrawerOpen = false,
  audienceMode = 'creation',
  debugLegendVisible = true,
  presentationActive = false,
  welcome,
  onDebugLegendVisibleChange,
  onExitPresentation,
  onCameraFollowChange,
  createDebugSnapshot,
  setStatus,
  onPreferLowQuality,
  autoQualityFallback = false,
  allowFallbackLowQuality = false,
}: AppViewportStageProps) {
  const isVolume = backend === 'volume3d';
  const liquidActive = !isVolume && planarLabMode === 'liquid';
  const fireAudio=useFireAudio(isVolume&&!operation.active,()=>volumeViewportRef.current?.getFireAudioActivity()??null);
  const quietChrome = audienceMode === 'creation';
  const { state, actions, history } = workspace;
  const [planarZoom, setPlanarZoom] = useState(1);
  const [planarResolution, setPlanarResolution] = useState(768);
  const [liquidScene, setLiquidScene] = useState(createBasinScene);
  const [interactionTool, setInteractionTool] = useState<VolumeInteractionTool>('select');
  const [challengeLayout,setChallengeLayout]=useState(0);
  const beginChallengeLayout=useCallback(()=>setChallengeLayout(value=>value+1),[]);
  const [burstPreparing,setBurstPreparing]=useState(false);
  const [burstNotice,setBurstNotice]=useState<{id:string;message:string}|null>(null);
  const [interactionSettings, setInteractionSettings] = useState<VolumeInteractionSettings>(
    DEFAULT_VOLUME_INTERACTION_SETTINGS,
  );
  const [breathSettings,setBreathSettings]=useState<VolumeInteractionSettings>(DEFAULT_BREATH_SETTINGS);
  const activeInteractionSettings=interactionTool==='breath'?breathSettings:interactionSettings;
  const [interactionNotice, setInteractionNotice] = useState(
    'Choisissez un outil puis visez un objet visible.',
  );
  const [interactionPreparing, setInteractionPreparing] = useState(false);
  const [matchHeight,setMatchHeight] = useState(1.37);
  const [matchBounds,setMatchBounds] = useState({minimum:.82,maximum:12.7});
  const [matchSelectionActive,setMatchSelectionActive] = useState(false);
  const clearMatchSelection = useCallback(()=>setMatchSelectionActive(false),[]);
  const interactionsEnabled = presentationAllowsInteraction(presentationActive, welcome?.active);
  const chromeTool = interactionsEnabled ? interactionTool : 'select';
  const interactionWarmupGenerationRef = useRef(0);
  const selectionInteractionSerialRef = useRef(0);
  const waterHistoryStrokeRef = useRef<string|null>(null);
  const captureGpuPassProfile = useCallback(async (options?: { sampleCount?: number }) => {
    if (isVolume) {
      const viewport = volumeViewportRef.current;
      if (!viewport) throw new Error('Volume3D n’est pas encore prêt pour le profilage GPU.');
      return await viewport.captureGpuPassProfile(options);
    }
    if (liquidActive) throw new Error('Le profiler Planar2D ne s’applique pas au solveur liquide. Utilisez « Capturer le bilan ».');
    const viewport = planarViewportRef.current;
    if (!viewport) throw new Error('Planar2D n’est pas encore prêt pour le profilage GPU.');
    return await viewport.captureGpuPassProfile(options);
  }, [isVolume, liquidActive, volumeViewportRef, planarViewportRef]);
  const operationBlocksSurface = operation.busy.any;
  useEffect(() => {
    if (!isVolume || operationBlocksSurface) {
      interactionWarmupGenerationRef.current += 1;
      setInteractionPreparing(false);
      setInteractionTool('select');
    }
  }, [isVolume, operationBlocksSurface]);

  const changeInteractionTool = useCallback((nextTool: VolumeInteractionTool) => {
    const generation = ++interactionWarmupGenerationRef.current;
    volumeViewportRef.current?.setMatchSource(null);
    setMatchSelectionActive(false);
    setInteractionTool(nextTool);
    if(nextTool==='match'){
      const viewport=volumeViewportRef.current;
      if(!viewport?.isReady()){setInteractionTool('select');return;}
      const bounds=viewport.getMatchPlaneBounds();
      if(bounds){setMatchBounds(bounds);setMatchHeight(bounds.initial);}
      setInteractionPreparing(true);setInteractionNotice('Préparation de la petite flamme VFX…');
      void viewport.prepareMatchSource().then(ready=>{
        if(generation!==interactionWarmupGenerationRef.current)return;
        setInteractionPreparing(false);
        if(!ready){setInteractionTool('select');return;}
        setInteractionNotice('Allumage visuel par proximité — pas un transfert de chaleur simulé. Approchez du bois ou du tissu ; molette pour la hauteur.');
      }).catch(error=>{
        if(generation!==interactionWarmupGenerationRef.current)return;
        setInteractionPreparing(false);setInteractionTool('select');
        setInteractionNotice(error instanceof Error?error.message:'L’Allumette n’a pas pu être préparée.');
      });
      return;
    }
    if (nextTool === 'select') {
      setInteractionPreparing(false);
      setInteractionNotice('Sélection active · la caméra et le déplacement d’objet sont disponibles.');
      return;
    }
    if(nextTool==='breath'){
      const viewport=volumeViewportRef.current;
      if(!viewport?.isReady()){setInteractionTool('select');return;}
      setInteractionPreparing(true);setInteractionNotice('Préparation du Souffle…');
      void viewport.prepareBreathInteraction().then(ready=>{
        if(generation!==interactionWarmupGenerationRef.current)return;
        setInteractionPreparing(false);if(!ready)setInteractionTool('select');
        setInteractionNotice(ready?'Cliquez-glissez puis relâchez pour orienter le souffle visuel. Alt ou clic droit contrôle la caméra.':'Le Souffle n’a pas pu être préparé.');
      }).catch(()=>{
        if(generation!==interactionWarmupGenerationRef.current)return;
        setInteractionPreparing(false);setInteractionTool('select');setInteractionNotice('Le Souffle n’a pas pu être préparé.');
      });
      return;
    }
    if (!LOCAL_VISUAL_INTERACTIONS_ENABLED) return;
    const viewport = volumeViewportRef.current;
    if (!viewport?.isReady()) {
      setInteractionPreparing(false);
      setInteractionNotice('Le runtime 3D se prépare encore ; le pont objet entier reste disponible.');
      return;
    }
    setInteractionPreparing(true);
    setInteractionNotice('Préparation du VFX local…');
    void viewport.prepareInteractiveMaterials().then((state) => {
      if (generation !== interactionWarmupGenerationRef.current) return;
      setInteractionPreparing(false);
      if (state?.warmupStatus === 'error') {
        setInteractionNotice('VFX local indisponible ; le pont objet entier reste disponible.');
      }
    });
  }, [volumeViewportRef]);

  const changeInteractionSettings = useCallback((next: VolumeInteractionSettings) => {
    if(interactionTool==='breath'){setBreathSettings(sanitizeVolumeInteractionSettings(next));return;}
    setInteractionSettings(sanitizeVolumeInteractionSettings(next));
  }, [interactionTool]);

  const commitBreath=useCallback((request:BreathImpulseRequest)=>{
    setInteractionNotice(breathNotice(volumeViewportRef.current?.queueBreathImpulse(request)??'unavailable'));
  },[volumeViewportRef]);

  const commitInteractionStroke = useCallback((stroke: InteractionStrokeV1) => {
    const emitter = state.emitterScene.emitters.find((item) => item.id === stroke.targetEmitterId);
    const label = emitter?.model.name || (stroke.targetEmitterId ? 'Objet' : 'Sol');
    const viewport = volumeViewportRef.current;
    if (LOCAL_VISUAL_INTERACTIONS_ENABLED) {
      viewport?.setInteractiveMaterialsEnabled(true);
    }
    const localResult = LOCAL_VISUAL_INTERACTIONS_ENABLED
      ? viewport?.queueInteractionStroke(stroke) ?? null
      : null;
    const localQueued = localResult?.outcome === 'enqueued'
      || localResult?.outcome === 'coalesced';
    const waterQueued=localQueued&&stroke.kind==='water'&&stroke.waterResponse==='visual-water-steam-v1';
    if(waterQueued&&waterHistoryStrokeRef.current!==stroke.id){
      history.record(`Étouffer visuellement ${label}`,`interaction:${stroke.id}:water`);
      waterHistoryStrokeRef.current=stroke.id;
    }
    if (!localQueued && !emitter) {
      setInteractionNotice('Geste local indisponible. Le décor n’allume pas la source entière ; visez une surface émettrice ou réessayez.');
      return;
    }
    if (stroke.kind === 'ignition') {
      if (emitter && stroke.targetEmitterId) {
        actions.issueEmitterCommand(
          { kind: 'ignite', emitterId: stroke.targetEmitterId },
          { label: `Allumer la source VFX de ${label}`, key: `interaction:${stroke.id}:ignition` },
        );
      }
      setInteractionNotice(
        localQueued
          ? emitter
            ? `${label} · source VFX entière allumée et chaleur locale appliquée.`
            : `${label} · chaleur locale appliquée. Le carburant voisin s’enflamme si le film est assez chaud.`
          : `${label} · source VFX allumée. Zone locale indisponible ; fallback objet entier.`,
      );
      return;
    }
    if (stroke.kind === 'water') {
      if(waterQueued){
        setInteractionNotice(`${label} · eau et vapeur au temps simulé. Étouffe visuellement — pas une extinction physique.`);
        return;
      }
      if (emitter && stroke.targetEmitterId) {
        actions.issueEmitterCommand(
          { kind: 'extinguish', emitterId: stroke.targetEmitterId },
          { label: `Refroidir visuellement ${label}`, key: `interaction:${stroke.id}:water` },
        );
      }
      setInteractionNotice(
        localQueued
          ? emitter
            ? `${label} · source VFX entière coupée et eau locale appliquée. Pas d’extinction physique.`
            : `${label} · refroidissement visuel. L’eau abaisse aussi le carburant local, sans extinction physique.`
          : `${label} · refroidissement visuel appliqué à la source entière ; zone locale indisponible.`,
      );
      return;
    }
    if (stroke.kind === 'flamethrower') {
      setInteractionNotice(
        localQueued
          ? 'Lance-flammes · jet collimaté jusqu’à l’impact. Le fluide porte la flamme ; le carburant non brûlé peut allumer une flaque.'
          : 'Lance-flammes indisponible tant que le VFX local n’est pas prêt.',
      );
      return;
    }
    setInteractionNotice(
      localQueued
        ? `${label} · carburant déposé. Il ne s’enflamme pas tout seul : passez sur Allumer ou le lance-flammes.`
        : `${label} · dépôt local indisponible ; visez à nouveau le sol ou un objet.`,
    );
  }, [actions, history, state.emitterScene.emitters, volumeViewportRef]);

  const selectedInteractionTarget = state.emitterScene.emitters.find(
    (item) => item.id === state.emitterScene.selectedEmitterId,
  ) ?? null;
  const applyInteractionToSelection = useCallback(() => {
    if (interactionTool === 'select' || !selectedInteractionTarget) return;
    if(interactionTool==='breath'){
      const outcome=volumeViewportRef.current?.queueSelectionBreath(breathSettings)??'unavailable';
      setInteractionNotice(outcome==='queued'?'Souffle visuel vers la droite de la vue, pendant 0,4 s de simulation.':breathNotice(outcome));return;
    }
    const point = volumeViewportRef.current?.getInteractionSelectionPoint(selectedInteractionTarget.id, interactionSettings.radius);
    if (!point) {
      setInteractionNotice('Sélectionnez au moins une surface émettrice avant d’appliquer le geste.');
      return;
    }
    if(interactionTool==='match'){
      const active=!matchSelectionActive;
      const accepted=volumeViewportRef.current?.setMatchSource(active?point:null,interactionSettings.radius);
      setMatchSelectionActive(active&&accepted===true);
      if(active&&accepted)setMatchHeight(point[1]);
      setInteractionNotice(active&&accepted
        ? 'Allumette approchée de la sélection. Allumage visuel par proximité — pas un transfert de chaleur simulé.'
        : 'Allumette retirée. La dose visuelle de proximité décroît.');
      return;
    }
    selectionInteractionSerialRef.current += 1;
    const stroke = createInteractionStroke({
      id: `selection-interaction-${String(selectionInteractionSerialRef.current).padStart(6, '0')}`,
      kind: interactionTool,
      ...(interactionTool==='water'?{waterResponse:'visual-water-steam-v1' as const}:{}),
      startedAtSimulationTime: state.emitterScene.timelineTime,
      targetEmitterId: selectedInteractionTarget.id,
      radius: interactionSettings.radius,
      amountPerSecond: interactionSettings.amountPerSecond,
      point,
      direction: interactionTool === 'flamethrower' ? [0, 0.25, 1] : undefined,
    });
    if (stroke) commitInteractionStroke(stroke);
  }, [
    breathSettings,
    commitInteractionStroke,
    interactionSettings.amountPerSecond,
    interactionSettings.radius,
    interactionTool,
    matchSelectionActive,
    selectedInteractionTarget,
    state.emitterScene.timelineTime,
    volumeViewportRef,
  ]);
  const triggerBurst=useCallback(async()=>{
    const id=selectedInteractionTarget?.id,viewport=volumeViewportRef.current;if(!id||!viewport||burstPreparing)return;
    setBurstPreparing(true);
    try{
      if(!await viewport.prepareBurstInteraction()){setBurstNotice({id,message:'Le Boum n’a pas pu être préparé.'});return;}
      const available=viewport.burstAvailability(id);
      if(available!=='ready'){setBurstNotice({id,message:available==='forces-full'?'Les huit forces sont occupées. Libérez une force pour Boum.':available==='timeline-full'?'La timeline contient déjà 32 Boum pour cet objet.':'Sélectionnez un émetteur disponible.'});return;}
      actions.issueEmitterCommand({kind:'burst',emitterId:id},{label:'Boum sur '+selectedInteractionTarget.model.name,key:'burst:'+id});
      setBurstNotice({id,message:'Boum enregistré dans la timeline · effet visuel.'});
    }catch{setBurstNotice({id,message:'Le Boum n’a pas pu être préparé.'});}
    finally{setBurstPreparing(false);}
  },[actions,burstPreparing,selectedInteractionTarget,volumeViewportRef]);
  const clearBursts=useCallback(()=>{
    const id=selectedInteractionTarget?.id;if(!id)return;
    actions.issueEmitterCommand({kind:'update-settings',emitterId:id,patch:{burstEvents:[]}},{label:'Effacer les Boum',key:'burst:'+id});
    setBurstNotice({id,message:'Les Boum enregistrés ont été retirés.'});
  },[actions,selectedInteractionTarget]);
  const viewportStyle = {
    '--viewport-background': appearance.color,
    '--viewport-pattern-ink': viewportPatternInk(appearance.color),
  } as CSSProperties;

  return (
    <section
      className="viewport-shell"
      data-baseline-busy={operationBlocksSurface ? 'true' : 'false'}
      data-background-pattern={appearance.pattern}
      data-audience={audienceMode}
      data-quiet-chrome={quietChrome ? 'true' : 'false'}
      data-presentation={presentationActive ? 'true' : 'false'}
      data-planar-lab-mode={!isVolume ? planarLabMode : undefined}
      style={viewportStyle}
      aria-label={liquidActive ? 'Laboratoire WebGPU de liquides expérimental' : 'Simulation WebGPU de flamme'}
    >
      {isVolume && autoQualityFallback && (
        <div className="quality-fallback-notice" role="status">
          <span>Profil Économe choisi automatiquement pour cette machine</span>
          <button
            type="button"
            className="secondary-button"
            disabled={operationBlocksSurface || status.phase !== 'ready'}
            onClick={() => { void actions.changeQuality('safe'); }}
          >Essayer Fluide</button>
        </div>
      )}
      <Suspense fallback={<BackendViewportFallback isVolume={isVolume} />}>
        {isVolume ? (
          <VolumeFireViewport
            key={`volume-${state.runtimeGeneration}`}
            ref={volumeViewportRef}
            controls={volumeControls}
            backgroundColor={appearance.color}
            quality={volumeQuality}
            resetToken={state.resetToken}
            captureToken={volumeCaptureToken}
            emitterCommand={state.emitterCommand}
            initialSceneSnapshot={state.pendingRestore}
            onInitialSceneRestored={actions.handleInitialSceneRestored}
            onStatus={setStatus}
            onMetrics={metricsStore.publishVolume}
            onEmitterInfo={actions.setEmitterScene}
            onEmitterTransformStart={(emitterId: string) => {
              const name = state.emitterScene.emitters.find((item) => item.id === emitterId)?.model.name;
              history.record(`Déplacer ${name ?? 'un émetteur'}`, `emitter:${emitterId}:transform`);
            }}
            onPreferLowQuality={onPreferLowQuality}
            allowFallbackLowQuality={allowFallbackLowQuality}
          />
        ) : liquidActive ? (
          <LiquidLab
            scene={liquidScene}
            onSceneChange={setLiquidScene}
            paused={liquidPaused}
            simulationSpeed={liquidSimulationSpeed}
            resetToken={liquidResetToken}
            onPausedChange={onLiquidPausedChange}
            onStatus={setStatus}
          />
        ) : (
          <FlameViewport
            ref={planarViewportRef}
            controls={planarControls}
            backgroundColor={appearance.color}
            resetToken={planarResetToken}
            onStatus={setStatus}
            onMetrics={metricsStore.publishPlanar}
            onViewChange={(view) => {
              setPlanarZoom(view.zoom);
              if (typeof view.resolution === 'number' && view.resolution > 0) {
                setPlanarResolution(view.resolution);
              }
            }}
          />
        )}
      </Suspense>
      <div className="viewport-backdrop-pattern" aria-hidden="true" />
      {isVolume&&LOCAL_VISUAL_INTERACTIONS_ENABLED&&<ViewportChallenges volumeRef={volumeViewportRef} actions={actions} hidden={presentationActive||welcome?.active} disabled={operationBlocksSurface||interactionPreparing} onToolChange={changeInteractionTool} onBegin={beginChallengeLayout}/>}

      {isVolume && presentationActive && !welcome?.active && status.phase === 'ready' && (
        <div className="presentation-fire-audio"><ViewportFireAudio audio={fireAudio}/></div>
      )}
      {isVolume && presentationActive && !welcome?.active && status.phase === 'ready' && (
        <PresentationCaptureControls
          key={state.runtimeGeneration}
          volumeRef={volumeViewportRef}
          disabled={operationBlocksSurface}
        />
      )}

      {presentationActive && !welcome?.active && (
        <button
          id="presentation-exit"
          type="button"
          className="presentation-exit"
          data-tip="Revenir à l’édition (Échap)"
          aria-label="Revenir à l’édition (Échap)"
          aria-keyshortcuts="Escape"
          onClick={onExitPresentation}
        >
          Revenir à l’édition
        </button>
      )}

      {isVolume && (
        <ViewportInteractionSurface
          tool={chromeTool==='match'?'select':chromeTool}
          settings={activeInteractionSettings}
          disabled={operationBlocksSurface || interactionPreparing || !interactionsEnabled}
          volumeRef={volumeViewportRef}
          onCommit={commitInteractionStroke}
          onBreath={commitBreath}
          onNotice={setInteractionNotice}
        />
      )}
      {isVolume && chromeTool==='match' && !operationBlocksSurface && !interactionPreparing && (
        <MatchInteractionSurface volumeRef={volumeViewportRef} height={matchHeight}
          minimum={matchBounds.minimum} maximum={matchBounds.maximum} radius={interactionSettings.radius}
          onHeightChange={setMatchHeight} onPointerAim={clearMatchSelection} />
      )}

      {isVolume && welcome?.active && <VolumeWelcomeCard
        tool={chromeTool}
        disabled={operationBlocksSurface || interactionPreparing}
        onToolChange={changeInteractionTool}
        onExplore={welcome.explore}
      />}

      <div className="viewport-overlay-top">
        {!quietChrome && !presentationActive && !liquidActive && (
          <ViewportTitle
            isVolume={isVolume}
            metricsStore={metricsStore}
            quality={volumeQuality}
            emitterCount={state.emitterScene.emitters.length}
          />
        )}
        {/* Création: metrics live in the bottom status strip (quieter viewport).
            Labo / Profiler drawer: full PerformanceHud. */}
        {!quietChrome && !presentationActive && !liquidActive && (
          <Suspense fallback={null}>
            <PerformanceHud
              backend={backend}
              quality={volumeQuality}
              metricsStore={metricsStore}
              phase={status.phase}
              scenarioKey={performanceScenario.key}
              scenarioLabel={performanceScenario.label}
              detailPlacement={profilerDrawerOpen ? 'drawer' : 'hud'}
              onCreateAgentDebugSnapshot={createDebugSnapshot}
              onCaptureGpuPassProfile={captureGpuPassProfile}
              onDownloadSnapshot={() => window.__FLAME_LAB_TEST_API__?.downloadPerformanceSnapshot()}
            />
          </Suspense>
        )}
      </div>

      {!presentationActive && (
      !liquidActive &&
      <ViewportToolbar
        audioControl={isVolume?<ViewportFireAudio audio={fireAudio}/>:undefined}
        backend={backend}
        volumeRef={volumeViewportRef}
        planarRef={planarViewportRef}
        followEnabled={volumeControls.cameraFollowEmitter}
        onFollowChange={onCameraFollowChange}
        zoom={planarZoom}
        resolution={planarResolution}
        onStatus={setStatus}
        onExportPortableScene={isVolume
          ? () => { void workspace.actions.exportSceneBundle(false); }
          : undefined}
        sceneHistory={isVolume
          ? {
            canUndo: state.history.canUndo,
            canRedo: state.history.canRedo,
            undoLabel: state.history.nextUndoLabel,
            redoLabel: state.history.nextRedoLabel,
            busy: operation.busy.scene,
            onUndo: () => { void history.navigate('undo'); },
            onRedo: () => { void history.navigate('redo'); },
          }
          : undefined}
      />
      )}

      {isVolume && !presentationActive && (
        <ViewportInteractionPalette
          burstControl={<ViewportBurstControl label={selectedInteractionTarget?.model.name??null}
            events={selectedInteractionTarget?.settings.burstEvents??[]} disabled={operationBlocksSurface||interactionPreparing}
            preparing={burstPreparing} notice={burstNotice?.id===selectedInteractionTarget?.id?burstNotice?.message??'':''}
            onBurst={triggerBurst} onClear={clearBursts}/>}
          tool={chromeTool}
          settings={activeInteractionSettings}
          realism={state.realism}
          notice={interactionNotice}
          selectedTargetLabel={selectedInteractionTarget?.model.name ?? null}
          disabled={operationBlocksSurface}
          preparing={interactionPreparing}
          onToolChange={changeInteractionTool}
          onSettingsChange={changeInteractionSettings}
          onApplyToSelection={applyInteractionToSelection}
          matchHeight={matchHeight} matchMinimum={matchBounds.minimum} matchMaximum={matchBounds.maximum}
          matchSelectionActive={matchSelectionActive} onMatchHeightChange={setMatchHeight}
        />
      )}

      {isVolume && !presentationActive && (
        <VolumeEmitterLayers
          key={challengeLayout}
          initiallyCollapsed={challengeLayout>0}
              audienceMode={audienceMode}
          scene={state.emitterScene}
          busy={operation.busy.any || status.phase !== 'ready'}
          onApplyScene={actions.applySceneLibrary}
          onApplySourceRecipe={actions.applySourceRecipe}
          onStartSourceRecipe={actions.startSourceRecipe}
          onStartScene={actions.startSceneLibrary}
          emissionEnabled={volumeControls.emissionEnabled}
          onSelect={(emitterId) => actions.issueEmitterCommand({ kind: 'select', emitterId })}
          onIgnite={(emitterId) => actions.issueEmitterCommand(
            { kind: 'ignite', emitterId },
            { label: 'Allumer un émetteur', key: `emitter:${emitterId}:ignite` },
          )}
          onExtinguish={(emitterId) => actions.issueEmitterCommand(
            { kind: 'extinguish', emitterId },
            { label: 'Couper la source VFX', key: `emitter:${emitterId}:extinguish` },
          )}
          onDuplicate={(emitterId) => actions.issueEmitterCommand(
            { kind: 'duplicate', emitterId },
            { label: 'Dupliquer un émetteur', key: `emitter:${emitterId}:duplicate` },
          )}
          onRemove={(emitterId) => actions.issueEmitterCommand(
            { kind: 'remove', emitterId },
            { label: 'Retirer un émetteur', key: `emitter:${emitterId}:remove` },
          )}
          onAddGroundFlame={() => actions.issueEmitterCommand(
            { kind: 'add-ground-flame' },
            { label: 'Ajouter une flamme au sol', key: 'emitter:add-ground-flame' },
          )}
          onAddTeapot={() => actions.issueEmitterCommand(
            { kind: 'add-teapot' },
            { label: 'Ajouter une théière', key: 'emitter:add-teapot' },
          )}
          onAddPrimitive={(shape) => actions.issueEmitterCommand(
            { kind: 'add-primitive', shape },
            { label: `Ajouter ${shape}`, key: `emitter:add-primitive:${shape}` },
          )}
          onImportFiles={(files) => { void actions.requestEmitterImport(files); }}
          onApplyEffect={(controls) => actions.applyPreset(controls)}
          onApplyReference={actions.applyEffectRecipe}
          onApplyFrame={(frame, recipeId) => {
            volumeViewportRef.current?.applyCameraPose({
              position: frame.position,
              target: frame.target,
              fov: frame.fov,
              freeFly: false,
            });
            if (recipeId) seedRecipeCameraBookmarkA(frame);
          }}
        />
      )}

      <div className="viewport-overlay-bottom">
        <div className="visually-hidden" role="status" aria-live="polite">
          {status.phase === 'ready' ? status.message : ''}
        </div>
        <div
          className={`runtime-status runtime-status--${status.phase}`}
          data-quiet={status.phase === 'ready' ? 'true' : 'false'}
          hidden={status.phase === 'ready'}
        >
          <span className="status-dot" aria-hidden="true" />
          <span>{status.message}</span>
        </div>
        {!liquidActive && <DebugViewLegend
          backend={backend}
          planarView={planarControls.debugView}
          volumeView={volumeControls.debugView}
          slice={isVolume
            ? `${volumeControls.sliceAxis.toUpperCase()} · ${Math.round(volumeControls.slicePosition * 100)} % · gain ${volumeControls.diagnosticGain.toFixed(2)}`
            : undefined}
          visible={debugLegendVisible && !presentationActive}
          onHide={() => onDebugLegendVisibleChange?.(false)}
          onShow={() => onDebugLegendVisibleChange?.(true)}
        />}
      </div>
      <VolumeOperationOverlays busy={operation.busy} />
    </section>
  );
}
