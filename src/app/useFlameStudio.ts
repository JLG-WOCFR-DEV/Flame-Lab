import type { WindGust } from '../core/sim/windGust.ts';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import type { CameraPose } from '../core/FlameCore.ts';
import type { PaddlePose } from '../core/ScenePaddle.ts';
import type { FlameEngine, SimulationPlayback } from '../core/engine/FlameEngine.ts';
import { carriesTool, getPreset, presetSupportsPaddle, type PresetId } from '../core/presets.ts';
import { DEFAULT_DOMAIN_STEPS, type GridTier } from '../core/sim/gridSpec.ts';
import { createSceneDocument, createShareUrl, serializeSceneDocument, validateSceneDocument, type SceneDocument, type WindOrientation } from '../core/persistence/index.ts';
import { CARRIED_TOOL, HANDHELD_TOOL, TOOLS, type ToolId } from '../core/tools.ts';
import { createCoreHost, createStudioEngine } from './coreHost.ts';
import { applyParameter, type ParameterDescriptor } from './parameters.ts';
import { useToolInput } from './useToolInput.ts';
import { usePourInput, type FloorMode } from './usePourInput.ts';
import { useFirstPersonInput } from './useFirstPersonInput.ts';
import { useHandheldInput } from './useHandheldInput.ts';
import { useGrimoireInput } from './useGrimoireInput.ts';
import type { SpellId } from '../core/spells/grimoire.ts';
import { applySceneDelta, parametersFromScene, readStudioScene, resetSceneParameter, sceneWithParameter } from './sceneState.ts';
import { effectiveSimplePatch, sceneWithSimplePatch, SIMPLE_CONTROLS, simpleControlPatch, simpleControlPositions, type SimpleControlId, type SimplePatch } from './simpleControls.ts';
import { AIR_CHOICES, currentChoice, fuelChoices } from './fireChoices.ts';
import { createSimpleControlPreview } from './simpleControlPreview.ts';
import { sceneWithWind } from './windPresets.ts';
import { spectacleScore, startStudioPyroVj, startStudioSpectacle } from './studioSpectacle.ts';
import { DEFAULT_FLOW } from '../core/sim/FlameSolver.ts';
import { cameraPosesEqual, watchSceneCamera } from './sceneCamera.ts';
import { hasEntryFraming } from './entryFraming.ts';
import { useStudioFraming } from './useStudioFraming.ts';
import { useStudioAudio } from './audio/useStudioAudio.ts';
import { usePyroVj } from './audio/usePyroVj.ts';
import { requestedFoyer } from '../core/engine/select.ts';
import type { FoyerMode } from '../core/foyer.ts';
import { LOGS_PREVIEW, openingFire, rememberWelcomeFire, showsLogs, urlWithFire } from './welcomeFire.ts';
import { movedStudioScene, sceneDefaults, studioSceneUrl, withoutStudioDecorAnchor } from './scenes/catalogue.ts';
import { createSceneSaves, sceneSlotKey, slotRevision, type SceneSaveView } from './sceneSaves.ts';
import { createSceneHistory, settingsNeedRebuild, type HistoryDirection } from './sceneHistory.ts';
import { createSceneSession, prepareMovedDecor, prepareSceneDecor } from './scenes/session.ts';
import { disposeDecor } from './scenes/disposeDecor.ts';
import { hasScenePositions, preparePlacedRecipe } from './placedRecipe.ts';
import { detectStartupTier, saveStartupTier, startupRenderProfile } from './startupTier.ts';

import type { RenderProfileId } from '../core/renderProfiles.ts';
import { applyStudioScene, canDetectStudioProfile, initialStudioProfile, requestedStudioEngine, saveStudioProfile, studioRenderOverrides } from './studioProfiles.ts';
import { acceptsStudioShortcut, isSettingControl, studioHistoryShortcut } from './keyboardShortcuts.ts';
import { resolveAllActionCapabilities, type ActionId } from './actionCapabilities.ts';
import { requestedPaper } from '../core/engine/select.ts';
import { studioEngineForProfile } from './studioProfiles.ts';

type Phase = 'loading' | 'warming' | 'ready' | 'error';
type CoreWindow = Window & { __FLAME_CORE__?: FlameEngine };
type PaddleChange = 'adding' | 'removing' | 'cancelling';
/**
 * C123: the undo step an edit records (false: selection or an undo/redo itself).
 * `discrete` edits are steps of their own; `cameraFrom` splits a pending camera
 * written together with a grid change into its own step.
 */
type HistoryEntry = { label: string; group?: string; discrete?: boolean; before?: SceneDocument; cameraFrom?: SceneDocument } | false;
type RebuildOptions = {
  paddle?: boolean; cancel?: AbortSignal; retainDecor?: boolean; restore?: boolean; message?: string;
  edit?: { basis: SceneSaveView; action: string; recover?: boolean; history?: HistoryEntry };
};
type PreparedRestore = {
  document: SceneDocument;
  scene: ReturnType<typeof movedStudioScene>;
  recipe: Awaited<ReturnType<typeof preparePlacedRecipe>>;
  decor: Awaited<ReturnType<typeof prepareMovedDecor>>;
  view?: SceneSaveView;
  message: string;
};

/** React owns UI values; the effect and refs own the GPU lifetime. */
export function useFlameStudio() {
  const [{ initial, saves, settingsHistory }] = useState(() => {
    const entryState = history.state;
    const saves = createSceneSaves(undefined, entryState);
    const initial = readStudioScene(location.href, undefined, { saves, entryState });
    // Session memory only: a reload starts with an empty history (C123).
    const settingsHistory = createSceneHistory();
    settingsHistory.focus(sceneSlotKey(initial.document.preset, initial.scene));
    return { initial, saves, settingsHistory };
  });
  const [initialFires] = useState(() => {
    const fire = openingFire(location.href);
    return initial.scene ? { recipe: openingFire(urlWithFire(new URL('.', location.href).href, null)), decor: requestedFoyer(location.search) } : { recipe: fire, decor: null };
  });
  const [historyView, setHistoryView] = useState(settingsHistory.view);
  const [historyNotice, setHistoryNotice] = useState('');
  const [profile, setProfile] = useState(() => initialStudioProfile(requestedStudioEngine(initial.document.preset), location.search));
  const profileRef = useRef(profile);
  const [showHud, setShowHud] = useState(false);
  const [sceneDocument, setSceneDocument] = useState(initial.document);
  const [preparationTarget, setPreparationTarget] = useState({ preset: initial.document.preset, sceneId: initial.scene?.id ?? null });
  const [notice, setNotice] = useState(initial.message);
  const [saveNotice, setSaveNotice] = useState(initial.slot?.message ?? '');
  const [canRecoverDraft, setCanRecoverDraft] = useState(Boolean(initial.slot?.recoverableDraft));
  const initialSlotRef = useRef(initial.slot);
  const documentRef = useRef(sceneDocument);
  const startupTierPending = useRef(initial.startupTierEligible);
  const studioSceneRef = useRef(initial.scene);
  const decorRef = useRef<ReturnType<typeof createSceneSession> | null>(null);
  const decorReadyRef = useRef(false);
  // C172: fire of « Feu de bois », alone or in a decor (which keeps the historical fire until asked).
  const fires = useRef<{ recipe: FoyerMode | null; decor: FoyerMode | null }>(initialFires);
  const fireIn = (scene: { readonly id: string } | null | undefined) => scene ? fires.current.decor : fires.current.recipe;
  const addressOf = (scene: typeof studioSceneRef.current, document: SceneDocument) =>
    urlWithFire(studioSceneUrl(location.href, scene, document.preset, document.tier), document.preset === 'bois' ? fireIn(scene) : null);
  const { preset: presetId, tier } = sceneDocument;
  const [toolSelection, setToolSelection] = useState(0);
  const [tool, setTool] = useState<ToolId>('none');
  const [phase, setPhase] = useState<Phase>('loading');
  const [paused, setPaused] = useState(false);
  // User intent survives temporary stops, device loss and retry creation.
  const pausedRef = useRef(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [expertOpen, setExpertOpen] = useState(false);
  const [cinemaEnabled, setCinemaEnabled] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const shortcutsEnabled = sceneDocument.shortcutsEnabled ?? true;
  const setShortcutsEnabled = (enabled: boolean) => saveToolSettings({ shortcutsEnabled: enabled });
  const [toolNotice, setToolNotice] = useState('');
  // C68: the grimoire is the current tool while open (orbit recipes only).
  const [grimoireOpen, setGrimoireOpen] = useState(false);
  const [grimoireNotice, setGrimoireNotice] = useState('');
  const [paddleActive, setPaddleActive] = useState(false);
  const [paddleChange, setPaddleChange] = useState<PaddleChange | null>(null);
  const [paddleNotice, setPaddleNotice] = useState('');
  const [exporting, setExporting] = useState(false);
  const paddleRequestRef = useRef<AbortController | null>(null);
  const values = parametersFromScene(sceneDocument);
  const simplePositions = useMemo(() => simpleControlPositions(sceneDocument), [sceneDocument]);
  const [hud, setHud] = useState<{ fps: number; dims: readonly number[]; suggestedTier: GridTier | null; soaked: number }>({ fps: 0, dims: [], suggestedTier: null, soaked: 0 });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const coreRef = useRef<FlameEngine | null>(null);
  const spectacleRef = useRef<SimulationPlayback | null>(null);
  const [spectacleCue, setSpectacleCue] = useState('');
  const stopSpectacle = useCallback(() => spectacleRef.current?.stop(), []);
  const simplePreviewRef = useRef<ReturnType<typeof createSimpleControlPreview> | null>(null);
  const hostRef = useRef<ReturnType<typeof createCoreHost<FlameEngine>> | null>(null);
  const engineRestoreRef = useRef<PreparedRestore | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const cameraWatchRef = useRef<ReturnType<typeof watchSceneCamera> | null>(null);
  const preparingRef = useRef(true);
  const preset = getPreset(presetId);
  const ready = phase === 'ready';
  const cinema = ready && cinemaEnabled;
  const toggleCinema = useCallback(() => {
    stopSpectacle();
    setCinemaEnabled((enabled) => !enabled);
  }, [stopSpectacle]);
  const openHelp = () => {
    stopSpectacle();
    setHelpOpen(true);
  };
  const closeHelp = () => setHelpOpen(false);
  const audio = useStudioAudio(ready);
  const { attachCore: attachAudio } = audio;
  const pyroVj = usePyroVj({
    ready, paused, recipe: presetId,
    begin: () => {
      if (!coreRef.current?.setSimulationPlayback || preparingRef.current || paddleRequestRef.current) return false;
      stopSpectacle();
      simplePreviewRef.current?.cancel();
      return true;
    },
    attach: (read) => {
      const core = coreRef.current;
      if (!core?.setSimulationPlayback || preparingRef.current || core.isPaused) return;
      return startStudioPyroVj(core, preset, documentRef.current.gust, read);
    },
  });
  const { stop: stopPyroVj, suspend: suspendPyroVj } = pyroVj;

  const commitDocument = (document: SceneDocument, url?: string) => {
    documentRef.current = document;
    setSceneDocument(document);
    settingsHistory.focus(sceneSlotKey(document.preset, studioSceneRef.current));
    if (url) history.replaceState(null, '', url);
  };
  const dropHistory = (key: string, message = 'Historique d’annulation effacé : la scène a été enregistrée dans un autre onglet.') => {
    if (settingsHistory.invalidate(key)) setHistoryNotice(message);
  };
  /** After a successful save: the pile follows the revision this tab just wrote. */
  const recordHistory = (view: SceneSaveView, before: SceneDocument, after: SceneDocument, entry: HistoryEntry = { label: 'Réglage' }) => {
    const revision = slotRevision(view);
    if (!entry) { settingsHistory.retoken(view.key, revision); return; }
    const start = entry.before ?? before;
    if (entry.cameraFrom) settingsHistory.record(view.key, entry.cameraFrom, start, 'Caméra', { group: 'camera', discrete: true, revision });
    settingsHistory.record(view.key, start, after, entry.label, { group: entry.group, discrete: entry.discrete, revision });
    setHistoryNotice('');
  };
  /** Before accepting a reloaded revision: a pile built on another one is dropped, even with equal values. */
  const checkHistory = (view: SceneSaveView, message?: string) => {
    if (settingsHistory.validate(view.key, slotRevision(view))) {
      setHistoryNotice(message ?? 'Historique d’annulation effacé : la scène a été enregistrée dans un autre onglet.');
      return true;
    }
    return false;
  };
  const showSaveFeedback = (view?: SceneSaveView, message = '') => {
    setSaveNotice([message, view?.message].filter(Boolean).join(' '));
    setCanRecoverDraft(Boolean(view?.recoverableDraft));
  };
  const editDocument = (edited: SceneDocument, reload = true, action = 'Enregistrement du réglage', entry?: HistoryEntry) => {
    const previous = documentRef.current;
    if (edited === previous || serializeSceneDocument(edited) === serializeSceneDocument(previous)) return 'unchanged';
    // The shown document and the pile keep the canonical form that saves.save writes.
    const next = validateSceneDocument(edited);
    const scene = studioSceneRef.current;
    const result = saves.save(next, scene);
    if (result.status === 'conflict') {
      dropHistory(result.view.key, 'Historique d’annulation effacé.');
      if (reload) void rebuildDocument(defaultSceneDocument(next.preset, documentRef.current.tier), {
        restore: true, message: `${action} annulé. La sauvegarde a changé dans un autre onglet.`,
      });
      return 'conflict';
    }
    commitDocument(next, location.hash ? addressOf(scene, next) : undefined);
    saves.accept(result.view);
    showSaveFeedback(result.view);
    recordHistory(result.view, previous, next, entry);
    return result.status;
  };

  const documentWithCamera = (document: SceneDocument, camera?: CameraPose) => {
    if (!camera || cameraPosesEqual(camera, document.camera)) return document;
    try { return validateSceneDocument({ ...document, camera }); }
    catch {
      setNotice('Caméra hors des limites de sauvegarde. Rapprochez la vue de la scène.');
      return document;
    }
  };
  const editCamera = useEffectEvent((camera: CameraPose, reload = true) => {
    if (!preparingRef.current) editDocument(documentWithCamera(documentRef.current, camera), reload, undefined, { label: 'Caméra', group: 'camera', discrete: true });
  });
  const flushCameraBefore = (action: string) => {
    const document = documentRef.current;
    editDocument(documentWithCamera(document, cameraWatchRef.current?.take()), true, action, { label: 'Caméra', group: 'camera', discrete: true });
    return !preparingRef.current;
  };
  // A newer save from another tab invalidates the pile of its slot, shown or not.
  const noteForeignSave = useEffectEvent(() => {
    let dropped = false;
    for (const key of settingsHistory.keys()) {
      const revision = saves.observedRevision(key);
      if (revision !== undefined && settingsHistory.validate(key, revision)) dropped = true;
    }
    if (dropped) setHistoryNotice('Historique d’annulation effacé : la scène a été enregistrée dans un autre onglet.');
  });

  useEffect(() => settingsHistory.subscribe(setHistoryView), [settingsHistory]);
  // Gesture ends seal the open step, but only the end of the gesture that opened it:
  // a slider or arrow drag is one step until its own pointer is released, a held or
  // quickly repeated key is one step; a click on another setting opens a new step.
  // Pointers outside the settings (scene, second finger) never cut a gesture.
  useEffect(() => {
    const start = (event: PointerEvent) => settingsHistory.pointerStart(event.pointerId, isSettingControl(event.target));
    const end = (event: PointerEvent) => settingsHistory.pointerEnd(event.pointerId);
    const click = (event: MouseEvent) => settingsHistory.click(isSettingControl(event.target));
    const key = (event: KeyboardEvent) => settingsHistory.keyGesture(event.key, event.repeat);
    const options = { capture: true, passive: true };
    window.addEventListener('pointerdown', start, options);
    window.addEventListener('pointerup', end, options);
    window.addEventListener('pointercancel', end, options);
    // A release the page never sees: lost capture, or the window or tab left mid-gesture.
    window.addEventListener('lostpointercapture', end, options);
    const leave = () => settingsHistory.endGesture();
    const hidden = () => { if (document.visibilityState === 'hidden') leave(); };
    window.addEventListener('blur', leave);
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('click', click, options);
    window.addEventListener('keydown', key, options);
    return () => {
      window.removeEventListener('pointerdown', start, options);
      window.removeEventListener('pointerup', end, options);
      window.removeEventListener('pointercancel', end, options);
      window.removeEventListener('lostpointercapture', end, options);
      window.removeEventListener('blur', leave);
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('click', click, options);
      window.removeEventListener('keydown', key, options);
    };
  }, [settingsHistory]);
  useEffect(() => {
    const listener = (event: StorageEvent) => {
      saves.onStorage(event);
      noteForeignSave();
    };
    window.addEventListener('storage', listener);
    return () => window.removeEventListener('storage', listener);
  }, [saves]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let unsubscribe: (() => void) | undefined;
    let detachAudio: (() => void) | undefined;
    let lastHudTime = 0;
    let alive = true;
    let disposing = false;
    let restored = engineRestoreRef.current;
    engineRestoreRef.current = null;
    let stagedDecor = restored?.decor;
    const fail = (failure: unknown) => {
      if (!alive) return;
      setPaddleChange(null);
      setPaddleActive(false);
      preparingRef.current = true;
      dispose();
      const message = failure instanceof Error ? failure.message : String(failure);
      if (restored) {
        setToolNotice(message);
        retry();
        return;
      }
      setError(message);
      setPhase('error');
    };
    // create() includes warmup; the host waits for cancelled initializations
    // and in-flight rebuilds before a subsequent StrictMode mount can create.
    const host = createCoreHost(
      async (signal) => {
        if (profileRef.current === 'approx') startupTierPending.current = false;
        if (startupTierPending.current) {
          const startupTier = await detectStartupTier(signal);
          signal.throwIfAborted();
          startupTierPending.current = false;
          // Separate marker rather than an autosave: an unedited first visit stays a default scene.
          if (canDetectStudioProfile(requestedStudioEngine(documentRef.current.preset), new URL(location.href))) {
            const detected = startupRenderProfile(startupTier, 'gpu' in navigator);
            profileRef.current = detected;
            setProfile(detected);
            saveStudioProfile(detected, location.href);
          }
          saveStartupTier(startupTier);
          commitDocument({ ...documentRef.current, tier: startupTier });
        }
        const document = restored?.document ?? documentRef.current;
        const scene = restored ? restored.scene : studioSceneRef.current;
        let moved = restored ? stagedDecor : await prepareMovedDecor(scene, document, signal);
        stagedDecor = undefined;
        try {
          const core = await createStudioEngine({ canvas, renderProfile: profileRef.current, preset: document.preset, tier: document.tier, domainScale: document.domainScale, domainSteps: document.domainSteps,
            preparedRecipe: restored?.recipe, foyer: fireIn(scene) ?? undefined, signal, onDeviceLost: (message) => fail(new Error(message)) }, document);
          if (pausedRef.current) core.setPaused(true);
          const decor = createSceneSession(core);
          decorRef.current = decor;
          try {
            decorReadyRef.current = false;
            signal.throwIfAborted();
            if (moved) { decor.adopt(moved); moved = undefined; }
            else await decor.load(core.engineId === 'approx' ? null : scene, signal);
            signal.throwIfAborted();
            decorReadyRef.current = true;
            return core;
          } catch (failure) {
            decor.dispose();
            core.dispose();
            throw failure;
          }
        } finally {
          if (moved) disposeDecor(moved.decor);
        }
      },
      (core) => {
        const document = restored?.document ?? documentRef.current;
        core.setCameraPose(document.camera);
        applyStudioScene(core, document);
        if (hasScenePositions(document) && profileRef.current === 'approx') {
          profileRef.current = 'balanced';
          setProfile('balanced');
        }
        if (restored) {
          const { scene, view } = restored;
          let { message } = restored;
          studioSceneRef.current = scene;
          const url = addressOf(scene, document);
          commitDocument(document, view?.linked ? createShareUrl(document, url) : url);
          if (view) {
            const latest = saves.inspect(document.preset, scene);
            checkHistory(latest);
            if (slotRevision(latest) === slotRevision(view)) saves.accept(view);
            else {
              saves.release(view.key);
              message = [message, 'La sauvegarde a changé pendant la préparation. Elle sera rechargée au prochain réglage.'].filter(Boolean).join(' ');
            }
          }
          showSaveFeedback(view, message);
          restored = null;
        }
        coreRef.current = core;
        if (core.paddle) setPaddleActive(true);
        if (initialSlotRef.current) {
          saves.accept(initialSlotRef.current);
          const scene = studioSceneRef.current;
          if (scene && !location.hash && new URL(location.href).searchParams.get('scene') !== scene.id) {
            const document = documentRef.current;
            history.replaceState(history.state, '', addressOf(scene, document));
          }
          initialSlotRef.current = undefined;
        }
        detachAudio = attachAudio(core);
        (window as CoreWindow).__FLAME_CORE__ = core;
        cameraWatchRef.current = watchSceneCamera(core, (camera) => {
          if (alive) editCamera(camera, !disposing);
        }, canvas);
        unsubscribe = core.onMetrics((metrics) => {
          if (!alive) return;
          if (core.isPaused !== pausedRef.current) {
            pausedRef.current = core.isPaused;
            setPaused(core.isPaused);
          }
          if (preparingRef.current && decorReadyRef.current && (core.isPaused || metrics.simulationTime >= 0.25)) {
            preparingRef.current = false;
            setPhase('ready');
          }
          const now = performance.now();
          if (now - lastHudTime < 500) return;
          lastHudTime = now;
          setHud({ fps: Math.round(metrics.fps), dims: metrics.dims, suggestedTier: metrics.quality.suggestedTier, soaked: Math.round((metrics.activity?.soaked ?? 0) * 20) / 20 });
        });
        core.start();
      }, fail,
    );
    hostRef.current = host;
    const dispose = () => {
      if (!alive) return;
      disposing = true;
      stopSpectacle();
      stopPyroVj();
      paddleRequestRef.current?.abort();
      paddleRequestRef.current = null;
      simplePreviewRef.current?.discard();
      cameraWatchRef.current?.flush();
      cameraWatchRef.current?.dispose();
      cameraWatchRef.current = null;
      alive = false;
      if (stagedDecor) { disposeDecor(stagedDecor.decor); stagedDecor = undefined; }
      unsubscribe?.();
      detachAudio?.();
      decorReadyRef.current = false;
      decorRef.current?.dispose();
      decorRef.current = null;
      if ((window as CoreWindow).__FLAME_CORE__ === coreRef.current) delete (window as CoreWindow).__FLAME_CORE__;
      coreRef.current = null;
      host.dispose();
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setPaddleActive(false);
        setPaddleChange(null);
        preparingRef.current = true;
        setPhase('loading');
        setAttempt((value) => value + 1);
      }
    };
    window.addEventListener('pagehide', dispose);
    window.addEventListener('pageshow', restore);
    return () => {
      dispose();
      window.removeEventListener('pagehide', dispose);
      window.removeEventListener('pageshow', restore);
      if (hostRef.current === host) hostRef.current = null;
    };
  }, [attempt, attachAudio, saves, stopSpectacle, stopPyroVj]);

  // C66: a first-person recipe hands the carried tool; leaving it puts the tool away.
  const firstPerson = preset.firstPerson !== undefined;
  const engine = coreRef.current?.engineId ?? studioEngineForProfile(requestedStudioEngine(presetId), profile);
  const paperEnabled = requestedPaper(location.search) === 'on';
  const livePaperSheets = typeof coreRef.current?.paperSheets === 'number' ? coreRef.current.paperSheets : 0;
  const hasPositions = hasScenePositions(sceneDocument);
  const capabilities = useMemo(() => resolveAllActionCapabilities({
    engine,
    preset: presetId,
    profile,
    phase,
    hasPositions,
    paddleActive,
    exporting,
    firstPerson,
    paperEnabled,
    paperSheets: livePaperSheets,
  }), [engine, presetId, profile, phase, hasPositions, paddleActive, exporting, firstPerson, paperEnabled, livePaperSheets]);
  const grimoireActive = grimoireOpen && !firstPerson;
  const score = spectacleScore(presetId, paddleActive);
  const spectacleAvailable = capabilities.spectacle.state !== 'unavailable' && Boolean(score && coreRef.current?.setSimulationPlayback);
  const toggleSpectacle = () => {
    if (spectacleRef.current) { stopSpectacle(); return; }
    const core = coreRef.current;
    if (capabilities.spectacle.state === 'unavailable') {
      if (capabilities.spectacle.reason) setToolNotice(capabilities.spectacle.reason);
      return;
    }
    if (!core?.setSimulationPlayback || !score || !ready || preparingRef.current || paddleRequestRef.current) return;
    stopPyroVj();
    spectacleRef.current = startStudioSpectacle(core, preset, score, documentRef.current.gust, setSpectacleCue, () => {
      spectacleRef.current = null;
      setSpectacleCue('');
    });
  };
  // Capture before the manual control applies its input. Pause and playback
  // have their own commands, including when activated with the keyboard.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const interact = (event: Event) => {
      if (!spectacleRef.current || !(event.target instanceof Element)) return;
      const target = event.target;
      if (target.closest('[data-spectacle-toggle], .playback-toggle, [aria-controls="extra-tools"]')) return;
      if (target === canvas || isSettingControl(target) || target.closest('summary')) stopSpectacle();
    };
    const key = (event: KeyboardEvent) => {
      if (!spectacleRef.current) return;
      if (event.key === 'Escape' ||
        (event.target === canvas && (event.key.startsWith('Arrow') || event.code === 'Space' ||
          ['+', '=', '-', '−', 'q', 'e', 'pageup', 'pagedown'].includes(event.key.toLowerCase()))) ||
        (grimoireActive && shortcutsEnabled && /^[1-6]$/.test(event.key) && acceptsStudioShortcut(event))) stopSpectacle();
    };
    window.addEventListener('pointerdown', interact, true);
    window.addEventListener('click', interact, true);
    window.addEventListener('input', interact, true);
    window.addEventListener('change', interact, true);
    window.addEventListener('keydown', key, true);
    canvas.addEventListener('wheel', stopSpectacle, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', interact, true);
      window.removeEventListener('click', interact, true);
      window.removeEventListener('input', interact, true);
      window.removeEventListener('change', interact, true);
      window.removeEventListener('keydown', key, true);
      canvas.removeEventListener('wheel', stopSpectacle, true);
    };
  }, [attempt, grimoireActive, shortcutsEnabled, stopSpectacle]);
  const [floorRequest, setFloorMode] = useState<FloorMode | null>(null);
  const floorMode = grimoireActive || firstPerson ? null : floorRequest;
  // C251: the weapon in hand has its own input (useHandheldInput).
  const inHand = preset.stream !== undefined && tool === 'porte';
  useToolInput(canvasRef, coreRef, tool, ready, setToolNotice, !grimoireActive && floorMode === null && !inHand);
  usePourInput(canvasRef, coreRef, floorMode, ready);
  // C251: the hint of the weapon stays until somebody has fired once.
  const [handTaken, setHandTaken] = useState(false);
  const takeHand = useCallback(() => setHandTaken(true), []);
  useHandheldInput(canvasRef, coreRef, ready && inHand && !grimoireActive && floorMode === null, takeHand);
  const savePilot = useEffectEvent((lit: boolean) => saveToolSettings({ carriedPilot: lit }));
  useFirstPersonInput(canvasRef, coreRef, tool, ready, setToolNotice, savePilot);
  // C73: the panel shows refusals only; every message still reaches the live region.
  const grimoireFeedback = useCallback((message: string, refused: boolean) => { setToolNotice(message); setGrimoireNotice(refused ? message : ''); }, []);
  const grimoireCast = useGrimoireInput(canvasRef, coreRef, grimoireActive, ready, shortcutsEnabled, grimoireFeedback);
  // C68: a new recipe starts with an empty grimoire message; a first-person recipe closes it.
  useEffect(() => {
    setGrimoireNotice('');
    if (firstPerson) setGrimoireOpen(false);
  }, [presetId, firstPerson]);
  useEffect(() => {
    const selected = sceneDocument.selectedTool ?? (carriesTool(getPreset(presetId)) ? 'porte' : 'none');
    setTool(selected === 'palette' || selected === 'sorts' ? 'none' : selected);
    setGrimoireOpen(selected === 'sorts');
  }, [presetId, firstPerson, sceneDocument.selectedTool]);
  // C169.4: an untouched recipe camera (no save, link or decor) opens on the entry framing.
  const entryPreset = !studioSceneRef.current && hasEntryFraming(sceneDocument.preset)
    && cameraPosesEqual(sceneDocument.camera, getPreset(sceneDocument.preset).camera) ? sceneDocument.preset : null;
  useStudioFraming(bottomRef, canvasRef, coreRef, ready, entryPreset);

  const castFromPanel = useCallback((id: SpellId) => { grimoireCast.current?.(id); }, [grimoireCast]);
  const togglePause = () => {
    const core = coreRef.current;
    if (!ready || !core) return;
    if (!core.isPaused) suspendPyroVj();
    core.setPaused(!core.isPaused);
    pausedRef.current = core.isPaused;
    setPaused(core.isPaused);
  };

  const defaultSceneDocument = (preset: PresetId, tier: GridTier) => {
    const document = createSceneDocument(preset, tier);
    const scene = studioSceneRef.current;
    return scene?.preset === preset ? sceneDefaults(document, scene) : document;
  };
  const rebuildDocument = async (next: SceneDocument, { paddle, cancel, retainDecor = true, edit, restore, message = '' }: RebuildOptions = {}) => {
    const host = hostRef.current;
    const decor = decorRef.current;
    if (!host?.current || !decor || preparingRef.current || phase === 'error') return false;
    stopSpectacle();
    suspendPyroVj();
    const previous = documentRef.current;
    const previousPaddle = Boolean(host.current.paddle);
    const previousPaddlePose = cancel ? host.current.paddle?.pose : undefined;
    const previousScene = studioSceneRef.current;
    if (!retainDecor) next = withoutStudioDecorAnchor(next);
    const resolveDocument = (target: SceneDocument) => validateSceneDocument(retainDecor ? target : withoutStudioDecorAnchor(target));
    let scene = retainDecor ? movedStudioScene(next) ?? (previousScene?.preset === next.preset ? previousScene : null) : null;
    let view = restore ? saves.inspect(next.preset, scene) : undefined;
    let document = resolveDocument(view?.document ?? next);
    scene = movedStudioScene(document) ?? scene;
    const reuseDecor = paddle !== undefined && Boolean(scene) && scene === previousScene && next === previous;
    const wantPaddle = paddle ?? (restore || document.selectedTool !== undefined
      ? document.selectedTool === 'palette' || Boolean(document.paddleEquipped) : previousPaddle);
    let enablePaddle = Boolean(host.current.configurePaddle) && wantPaddle && presetSupportsPaddle(getPreset(document.preset));
    simplePreviewRef.current?.cancel();
    preparingRef.current = true;
    setPreparationTarget({ preset: document.preset, sceneId: scene?.id ?? null });
    cameraWatchRef.current?.cancel();
    setPhase('warming');
    setHud({ fps: 0, dims: [], suggestedTier: null, soaked: 0 });
    decorReadyRef.current = false;
    let sceneMutated = false;
    let activePositions = hasScenePositions(previous);
    const prepare = async (target: SceneDocument, newScene: typeof scene, withPaddle: boolean, signal?: AbortSignal, pose?: PaddlePose) => {
      const targetPositions = hasScenePositions(target);
      const positioned = targetPositions || activePositions;
      if (positioned && !host.current?.configurePlacedRecipe) throw new Error('Ces positions requièrent le moteur TSL.');
      const request = positioned ? (signal ? AbortSignal.any([signal, host.signal]) : host.signal) : undefined;
      let moved: Awaited<ReturnType<typeof prepareMovedDecor>>;
      try {
        const placed = request && await preparePlacedRecipe(target, request);
        moved = request && await prepareMovedDecor(movedStudioScene(target) ?? newScene, target, request);
        if (signal?.aborted || hostRef.current !== host || !host.current) return null;
        sceneMutated = true;
        if (!reuseDecor) decor.clear();
        host.current.setToolInput(null);
        let reattached = false;
        const built = await host.rebuild((core) => {
          core.setFoyer?.(fireIn(newScene));
          const saved = target.paddleSettings;
          const savedPose = saved && { shape: saved.shape, target: saved.target, center: saved.target, targetAngle: saved.angle, angle: saved.angle };
          if (placed && core.configurePlacedRecipe) core.configurePlacedRecipe(placed, withPaddle, pose ?? savedPose ?? null, target.domainScale ?? 1, target.domainSteps ?? DEFAULT_DOMAIN_STEPS);
          else if ((core.paddle || withPaddle) && core.configurePaddle) core.configurePaddle(target.preset, target.tier, withPaddle, pose ?? savedPose ?? null, target.domainScale ?? 1, target.domainSteps ?? DEFAULT_DOMAIN_STEPS);
          else {
            const steps = target.domainSteps ?? DEFAULT_DOMAIN_STEPS;
            const resized = (core.domainScale ?? 1) !== (target.domainScale ?? 1) ||
              (core.domainSteps ?? DEFAULT_DOMAIN_STEPS).some((step, axis) => step !== steps[axis]);
            if (target.preset !== core.presetId || target.tier === core.gridTier || resized) {
              core.setPreset(target.preset, target.domainScale ?? 1, steps);
            }
            if (target.tier !== core.gridTier) core.setTier(target.tier);
          }
          activePositions = targetPositions;
          core.setCameraPose(target.camera);
          applyStudioScene(core, target);
          if (moved) { decor.adopt(moved); moved = undefined; reattached = true; }
          else if (reuseDecor && newScene) reattached = decor.reattach(newScene);
        }, false);
        const core = host.current;
        if (!built || !core || signal?.aborted || hostRef.current !== host) return null;
        const loaded = reattached || await decor.load(core.engineId === 'approx' ? null : newScene, signal);
        return loaded && !signal?.aborted && hostRef.current === host && host.current === core ? core : null;
      } catch (failure) {
        if (request?.aborted) return null;
        throw failure;
      } finally {
        if (moved) disposeDecor(moved.decor);
      }
    };
    try {
      if (restore && hasScenePositions(document) && !host.current.configurePlacedRecipe) {
        const signal = host.signal;
        const recipe = await preparePlacedRecipe(document, signal);
        const moved = await prepareMovedDecor(scene, document, signal)
          ?? (scene ? await prepareSceneDecor(scene, recipe.grid, signal) : undefined);
        if (signal.aborted || hostRef.current !== host || !host.current) {
          if (moved) disposeDecor(moved.decor);
          return false;
        }
        engineRestoreRef.current = { document, scene, recipe, decor: moved, view, message };
        setPaddleActive(false);
        retry();
        setPreparationTarget({ preset: document.preset, sceneId: scene?.id ?? null });
        return true;
      }
      let core = await prepare(document, scene, enablePaddle, cancel);
      let editCancelled = false;
      // The shown document is older than storage and no revision is marked loaded:
      // the next edit or undo meets the usual revision check and reloads.
      let unsynced = false;
      if (core && !cancel?.aborted) {
        let updated: SceneDocument | undefined;
        let fallback = next;
        unsynced = false;
        if (restore) {
          // Another tab can change the destination while its first warmup runs.
          view = saves.inspect(document.preset, scene);
          updated = view.document ?? next;
        } else if (edit) {
          const result = saves.save(document, scene, edit.basis, edit.recover);
          view = result.view;
          if (result.status === 'conflict') {
            editCancelled = true;
            dropHistory(view.key, 'Historique d’annulation effacé.');
            message = [`${edit.action} annulé. La sauvegarde a changé dans un autre onglet.`, message].filter(Boolean).join(' ');
            fallback = defaultSceneDocument(document.preset, previous.tier);
            updated = view.document ?? fallback;
          }
        }
        // C123: each further warmup can see a newer revision again. Prepare it in
        // turn, at most four times. After the last warmup the revision is still
        // checked: a newer one is not accepted as loaded (see `unsynced`).
        for (let attempt = 1; core && !cancel?.aborted && updated && serializeSceneDocument(updated) !== serializeSceneDocument(document); attempt++) {
          document = resolveDocument(updated);
          enablePaddle = Boolean(core.configurePaddle) && presetSupportsPaddle(getPreset(document.preset)) &&
            (paddle ?? (document.selectedTool === 'palette' || Boolean(document.paddleEquipped)));
          core = await prepare(document, scene, enablePaddle, cancel);
          updated = undefined;
          if (core && !cancel?.aborted && view) {
            const latest = saves.inspect(document.preset, scene);
            if (slotRevision(latest) === slotRevision(view)) continue;
            const candidate = latest.document ?? fallback;
            if (attempt < 4 || serializeSceneDocument(candidate) === serializeSceneDocument(document)) {
              view = latest;
              updated = candidate;
            } else unsynced = true;
          }
        }
      }
      if (!host.current || hostRef.current !== host) return false;
      if (cancel?.aborted) {
        setPreparationTarget({ preset: previous.preset, sceneId: previousScene?.id ?? null });
        core = await prepare(previous, previousScene, previousPaddle, undefined, previousPaddlePose);
        if (!core) return false;
      } else if (core) {
        scene = movedStudioScene(document) ?? scene;
        studioSceneRef.current = scene;
        let paddleMessage = '';
        if (enablePaddle && !presetSupportsPaddle(getPreset(previous.preset))) {
          const label = getPreset(previous.preset).label;
          const kept = !previousScene && saves.inspect(previous.preset).document;
          paddleMessage = `Brasier remplace ${label} pour utiliser la palette.`;
          if (kept && serializeSceneDocument(kept) === serializeSceneDocument(previous)) {
            paddleMessage += ` Vos réglages de ${label} sont gardés.`;
          }
        } else if (wantPaddle && !enablePaddle) {
          paddleMessage = `Palette rangée pour ouvrir ${getPreset(document.preset).label}. Activez-la pour passer à Brasier.`;
        }
        if (next !== previous || scene !== previousScene || view) {
          const url = addressOf(scene, document);
          commitDocument(document, view?.linked ? createShareUrl(document, url) : url);
        }
        // A reloaded revision first drops a pile built on another one, then is accepted.
        if (view && unsynced) {
          dropHistory(view.key, 'Historique d’annulation effacé.');
          saves.release(view.key);
          message = [message, 'La sauvegarde change encore dans un autre onglet ; elle sera rechargée au prochain réglage.'].filter(Boolean).join(' ');
        } else if (view) {
          if (!(edit && !editCancelled)) checkHistory(view, editCancelled ? 'Historique d’annulation effacé.' : undefined);
          saves.accept(view);
        }
        if (view && edit && !editCancelled) recordHistory(view, previous, document, edit.history ?? { label: edit.action, discrete: true });
        if (view || message) showSaveFeedback(view, message);
        setPaddleActive(enablePaddle);
        setPaddleNotice(paddleMessage);
      }
      if (!core) return false;
      decorReadyRef.current = true;
      core.start();
      return !cancel?.aborted && !editCancelled;
    } catch (failure) {
      if (hostRef.current === host && host.current) {
        const message = failure instanceof Error ? failure.message : String(failure);
        if (!sceneMutated) {
          preparingRef.current = false;
          decorReadyRef.current = true;
          setPreparationTarget({ preset: previous.preset, sceneId: previousScene?.id ?? null });
          setToolNotice(message);
          setPhase('ready');
          return false;
        }
        stopPyroVj();
        setError(message);
        setPhase('error');
        setPaddleActive(false);
        decor.dispose();
        host.dispose();
      }
      return false;
    }
  };
  const rebuild = (nextPreset: PresetId, nextTier: GridTier, reset = false, domainScale?: number, axisEdit?: { axis: number; step: number } | readonly { axis: number; step: number }[]) => {
    if (preparingRef.current) return false;
    if (nextPreset !== presetId) return selectPreset(nextPreset);
    const previous = documentRef.current;
    const basis = saves.inspect(nextPreset, studioSceneRef.current);
    const stale = !saves.matchesLoaded(basis);
    const fallback = defaultSceneDocument(nextPreset, previous.tier);
    if (stale) dropHistory(basis.key, 'Historique d’annulation effacé.');
    if (reset && stale) {
      cameraWatchRef.current?.cancel();
      return rebuildDocument(fallback, { restore: true, message: 'Réglage initial annulé. La sauvegarde a changé dans un autre onglet.' });
    }
    // A grid edit changes only the tier of the latest source. A camera gesture belongs to the view where it began.
    const source = stale ? basis.document ?? fallback : previous;
    const steps: [number, number, number] = [...(source.domainSteps ?? DEFAULT_DOMAIN_STEPS)];
    for (const edit of axisEdit ? [axisEdit].flat() : []) steps[edit.axis] = edit.step;
    let next: SceneDocument;
    try {
      next = validateSceneDocument(reset ? defaultSceneDocument(nextPreset, nextTier)
        : { ...source, tier: nextTier, ...(axisEdit ? { domainSteps: steps } : {}), ...(domainScale === undefined ? {} : { domainScale }) });
    } catch (failure) {
      setToolNotice(failure instanceof Error ? failure.message : String(failure));
      return false;
    }
    const camera = cameraWatchRef.current?.take();
    const withCamera = documentWithCamera(source, stale ? undefined : camera);
    if (!reset && withCamera !== source) next = { ...next, camera: withCamera.camera };
    const message = stale && camera ? 'Caméra non enregistrée. La sauvegarde a changé dans un autre onglet.' : '';
    if (serializeSceneDocument(next) === serializeSceneDocument(source)) {
      return rebuildDocument(stale ? fallback : previous, { restore: stale, message });
    }
    const label = reset ? 'Réglages initiaux' : domainScale !== undefined || axisEdit ? 'Taille du domaine' : 'Grille';
    return rebuildDocument(next, { edit: {
      basis, action: reset ? 'Retour aux réglages initiaux' : domainScale !== undefined || axisEdit ? 'Taille du domaine' : 'Changement de grille',
      // One C84 write, two undo steps: the pending camera, then the grid or domain.
      history: { label, discrete: true, before: withCamera, cameraFrom: withCamera === source ? undefined : source },
    }, message });
  };
  const recoverDraft = () => {
    if (!ready || preparingRef.current) return;
    if (!flushCameraBefore('Rétablissement du brouillon')) return;
    const document = documentRef.current;
    const basis = saves.inspect(document.preset, studioSceneRef.current);
    if (!basis.recoverableDraft) return;
    if (!saves.matchesLoaded(basis)) {
      return rebuildDocument(defaultSceneDocument(document.preset, document.tier), {
        restore: true, message: 'La sauvegarde a changé dans un autre onglet. Réessayez de réappliquer le brouillon.',
      });
    }
    return rebuildDocument(basis.recoverableDraft, { edit: { basis, action: 'Rétablissement du brouillon', recover: true, history: { label: 'Brouillon', discrete: true } } });
  };
  /**
   * C123: undo and redo are ordinary authored edits of the shown slot: same
   * revision check, cross-tab conflict and quota draft as any setting. A grid or
   * domain step goes through the cancellable rebuild. Refused while preparing.
   */
  const moveHistory = async (direction: HistoryDirection) => {
    stopSpectacle();
    stopPyroVj();
    const undo = direction === 'undo';
    const action = undo ? 'Retour en arrière' : 'Rétablissement';
    const core = coreRef.current;
    const available = undo ? settingsHistory.view().canUndo : settingsHistory.view().canRedo;
    if (!ready || !core || preparingRef.current || paddleRequestRef.current) {
      if (available) setHistoryNotice(`${action} impossible pendant la préparation de la scène.`);
      return false;
    }
    simplePreviewRef.current?.cancel();
    if (!flushCameraBefore(action)) return false;
    const current = documentRef.current;
    const scene = studioSceneRef.current;
    const basis = saves.inspect(current.preset, scene);
    if (!saves.matchesLoaded(basis)) {
      if (!settingsHistory.size(basis.key)) return false;
      dropHistory(basis.key, 'Historique d’annulation effacé.');
      await rebuildDocument(defaultSceneDocument(current.preset, current.tier), {
        restore: true, message: `${action} annulé. La sauvegarde a changé dans un autre onglet.`,
      });
      return false;
    }
    if (checkHistory(basis)) return false;
    const move = settingsHistory.prepare(basis.key, direction, current);
    if (!move) return false;
    if (move === 'stale') {
      dropHistory(basis.key, 'Historique d’annulation effacé : la scène a changé hors de l’historique.');
      return false;
    }
    const target = validateSceneDocument(move.document);
    if (settingsNeedRebuild(current, target)) {
      if (!await rebuildDocument(target, { edit: { basis, action, history: false } })) return false;
    } else {
      if (editDocument(target, true, action, false) === 'conflict') return false;
      applySceneDelta(core, current, target);
      if (!cameraPosesEqual(current.camera, target.camera)) cameraWatchRef.current?.cancel();
    }
    settingsHistory.commit(move);
    setHistoryNotice('');
    setToolNotice(`${undo ? 'Annulé' : 'Rétabli'} : ${move.step.label}.`);
    return true;
  };
  /** C172: the logs that burn out or the historical fire, remembered for the next opening. */
  const toggleLogs = async () => {
    const scene = studioSceneRef.current, before = fires.current;
    if (!ready || preparingRef.current) return;
    const next: FoyerMode | null = coreRef.current?.foyerMode ? null : 'buches';
    fires.current = scene ? { ...before, decor: next } : { ...before, recipe: next };
    if (!await rebuild(presetId, tier)) { fires.current = before; return; }
    if (!scene) rememberWelcomeFire(next !== null);
    history.replaceState(history.state, '', urlWithFire(location.href, next));
  };
  const selectPreset = (nextPreset: PresetId) => {
    if (preparingRef.current || (nextPreset === presetId && !studioSceneRef.current)) return;
    if (!flushCameraBefore('Changement de recette')) return;
    // Dropping a decor keeps its view if the plain recipe has no saved view.
    const fallback = nextPreset === presetId ? documentRef.current : createSceneDocument(nextPreset, tier);
    return rebuildDocument(fallback, { retainDecor: false, restore: true });
  };
  const changePaddle = async (enabled: boolean) => {
    if (!ready || !coreRef.current?.configurePaddle || preparingRef.current || paddleRequestRef.current) return false;
    if (!flushCameraBefore('Changement de palette')) return false;
    const current = documentRef.current;
    const replacement = enabled && !presetSupportsPaddle(getPreset(current.preset));
    const next = replacement ? createSceneDocument('brasier', current.tier) : current;
    const request = new AbortController();
    paddleRequestRef.current = request;
    setPaddleChange(enabled ? 'adding' : 'removing');
    try {
      if (!await rebuildDocument(next, { paddle: enabled, cancel: request.signal, retainDecor: !replacement, restore: replacement })) return false;
      if (enabled) {
        setTool('none');
        setGrimoireOpen(false);
      }
      setToolNotice(enabled ? 'Palette ajoutée.' : 'Palette rangée.');
      return true;
    } finally {
      if (paddleRequestRef.current === request) {
        paddleRequestRef.current = null;
        setPaddleChange(null);
      }
    }
  };
  const rememberTool = (selectedTool: NonNullable<SceneDocument['selectedTool']>, equipped = false) => {
    const next = { ...documentRef.current, selectedTool };
    if (equipped) next.paddleEquipped = true;
    else delete next.paddleEquipped;
    editDocument(next, true, undefined, false);
  };
  const togglePaddle = () => {
    const pending = paddleRequestRef.current;
    if (pending) {
      pending.abort();
      setPaddleChange('cancelling');
      return;
    }
    if (capabilities.palette.state === 'unavailable') {
      if (capabilities.palette.reason) setToolNotice(capabilities.palette.reason);
      return;
    }
    void changePaddle(!paddleActive).then(changed => {
      if (!changed) return;
      rememberTool(paddleActive ? tool : 'palette');
      setToolSelection(n => n + 1);
    });
  };
  const selectTool = async (nextTool: ToolId) => {
    const capId: ActionId | null = nextTool === 'eau' ? 'arrosoir' : nextTool === 'souffle' ? 'souffle' : null;
    if (capId && capabilities[capId].state === 'unavailable') {
      if (capabilities[capId].reason) setToolNotice(capabilities[capId].reason);
      return;
    }
    // A manual tool choice takes the controls back from Spectacle and Pyro-VJ alike.
    stopSpectacle();
    stopPyroVj();
    const keepBlade = nextTool === 'eau' || nextTool === 'souffle' || ((tool === 'eau' || tool === 'souffle') && nextTool === 'none');
    if (paddleActive && !keepBlade && !await changePaddle(false)) return;
    coreRef.current?.setToolInput(null);
    setGrimoireOpen(false);
    rememberTool(paddleActive && keepBlade && nextTool === 'none' ? 'palette' : nextTool,
      paddleActive && keepBlade && (nextTool === 'souffle' || nextTool === 'eau'));
    setTool(nextTool);
    setToolSelection(n => n + 1);
    const entry = nextTool === 'porte' ? (firstPerson ? CARRIED_TOOL : HANDHELD_TOOL) : TOOLS.find((candidate) => candidate.id === nextTool);
    if (entry) setToolNotice(nextTool === 'none' ? 'Aucun outil actif.' : `Outil ${entry.label} sélectionné.`);
  };
  const toggleGrimoire = async () => {
    stopSpectacle();
    stopPyroVj();
    if (capabilities.grimoire.state === 'unavailable') {
      if (capabilities.grimoire.reason) setToolNotice(capabilities.grimoire.reason);
      return;
    }
    if (firstPerson || (paddleActive && !await changePaddle(false))) return;
    coreRef.current?.setToolInput(null);
    const next = !grimoireOpen;
    rememberTool(next ? 'sorts' : 'none');
    setGrimoireOpen(next);
    setToolSelection(n => n + 1);
    if (next) setTool('none');
    setToolNotice(next ? 'Sorts ouverts : six boutons, ou les touches 1 à 6.' : 'Sorts fermés.');
  };
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      // C123: modified keys, independent of the one-key shortcut preference.
      const move = studioHistoryShortcut(event);
      if (move) {
        event.preventDefault();
        void moveHistory(move);
        return;
      }
      if (!shortcutsEnabled || !acceptsStudioShortcut(event)) return;
      if (ready && !event.shiftKey && event.key.toLowerCase() === 'h') {
        event.preventDefault();
        canvasRef.current?.focus({ preventScroll: true });
        toggleCinema();
        return;
      }
      if (cinema && event.key === '?') return;
      if (event.key === '?') { event.preventDefault(); openHelp(); return; }
      if (!ready || event.shiftKey) return;
      if (event.key.toLowerCase() === 'j') {
        if (capabilities.pyro.state === 'unavailable' && engine === 'wasm') {
          if (capabilities.pyro.reason) setToolNotice(capabilities.pyro.reason);
          return;
        }
        if (coreRef.current?.setSimulationPlayback && !exporting && (!cinema || pyroVj.view.phase === 'active' || pyroVj.view.phase === 'starting')) {
          event.preventDefault();
          pyroVj.toggle();
          return;
        }
      }
      if (event.key.toLowerCase() === 'p') { event.preventDefault(); togglePause(); return; }
      if (event.key.toLowerCase() === 'g') {
        event.preventDefault();
        void toggleGrimoire();
        return;
      }
      // C68: in the grimoire, keys 1 to 6 cast spells (useGrimoireInput); the tool keys rest.
      if (grimoireActive && /^[1-8]$/.test(event.key)) return;
      if (event.key === '8' && carriesTool(preset)) { event.preventDefault(); void selectTool('porte'); return; }
      const entry = TOOLS[Number(event.key) - 1];
      if (!/^[1-7]$/.test(event.key) || !entry) return;
      event.preventDefault();
      void selectTool(entry.id);
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  });
  const resetStudio = async () => {
    if (!ready || !window.confirm('Réinitialiser le studio et supprimer les sauvegardes locales ?')) return;
    const before = fires.current;
    fires.current = { recipe: 'buches', decor: null };
    if (!await rebuildDocument(createSceneDocument(), { retainDecor: false, paddle: false })) fires.current = before;
    else {
      rememberWelcomeFire(true);
      showSaveFeedback();
      settingsHistory.clear();
      setHistoryNotice('');
      setNotice(saves.clear() ? 'Studio réinitialisé. Sauvegardes locales supprimées.' : 'Suppression des sauvegardes locales impossible.');
    }
  };
  function saveToolSettings(patch: Pick<SceneDocument, 'toolRadii' | 'carriedPilot' | 'paddleSettings' | 'shortcutsEnabled'>) {
    if (!ready || preparingRef.current) return;
    const next = validateSceneDocument({ ...documentRef.current, ...patch });
    const [name] = Object.keys(patch);
    editDocument(next, true, undefined, name === 'shortcutsEnabled' ? { label: 'Raccourcis', discrete: true } : name === 'carriedPilot' ? { label: 'Veilleuse', discrete: true }
      : name === 'paddleSettings' ? false : { label: 'Rayon d’action', group: 'toolRadii', discrete: true });
    if (patch.toolRadii && coreRef.current?.toolRadiusScales) coreRef.current.toolRadiusScales = { ...next.toolRadii };
  }
  const changeWind = (wind: [number, number, number], gust?: WindGust, windOrientation?: WindOrientation) => {
    const core = coreRef.current;
    if (!core || !ready || preparingRef.current) return;
    stopSpectacle();
    stopPyroVj();
    const patch = { flow: { wind } };
    core.applyOverrides(patch);
    core.setGust?.(gust);
    editDocument(sceneWithWind(documentRef.current, wind, gust, windOrientation), true, undefined, { label: 'Vent', group: 'wind' });
  };
  const changeParameter = (descriptor: ParameterDescriptor, value: number) => {
    const core = coreRef.current;
    if (!core || !ready || preparingRef.current) return;
    stopSpectacle();
    const bounded = applyParameter(core, descriptor, value);
    editDocument(sceneWithParameter(documentRef.current, descriptor, bounded), true, undefined, { label: descriptor.label, group: `${descriptor.section}.${descriptor.key}` });
  };
  const resetParameter = (descriptor: ParameterDescriptor) => {
    const core = coreRef.current;
    if (core && ready && !preparingRef.current) editDocument(resetSceneParameter(core, documentRef.current, descriptor), true, undefined, { label: descriptor.label, discrete: true });
  };
  const changeSimpleControl = (id: SimpleControlId, value: number) => {
    const core = coreRef.current;
    if (!core || !ready || preparingRef.current) return;
    if (id === 'wind') stopPyroVj();
    const document = documentRef.current;
    const patch = simpleControlPatch(document.preset, id, value);
    if (simplePreviewRef.current?.commit(core, id, value, patch)) {
      const label = SIMPLE_CONTROLS.find((control) => control.id === id)?.label ?? 'Réglage';
      editDocument(sceneWithSimplePatch(document, patch), true, undefined, { label, group: `simple:${id}` });
    }
  };
  /** C249: another air or fuel, one undo step. */
  const changeFireChoice = (label: string, patch: SimplePatch) => {
    const core = coreRef.current;
    if (!core || !ready || preparingRef.current) return;
    core.applyOverrides(patch);
    editDocument(sceneWithSimplePatch(documentRef.current, patch), true, undefined, { label, discrete: true });
  };
  const previewSimpleControl = (id: SimpleControlId, value: number) => {
    const core = coreRef.current;
    if (!core || !ready || preparingRef.current) return;
    if (id === 'wind') stopPyroVj();
    const patch = simpleControlPatch(documentRef.current.preset, id, value);
    (simplePreviewRef.current ??= createSimpleControlPreview()).input(core, id, value, patch, () => {
      if (coreRef.current === core) core.applyOverrides(effectiveSimplePatch(documentRef.current, id));
    });
  };
  const cancelSimpleControl = (id?: SimpleControlId) => simplePreviewRef.current?.cancel(id);
  const closeExpert = () => setExpertOpen(false);

  const openExpert = () => setExpertOpen(true);
  const retry = () => {
    simplePreviewRef.current?.discard();
    preparingRef.current = true;
    setPreparationTarget({ preset: documentRef.current.preset, sceneId: studioSceneRef.current?.id ?? null });
    setPhase('loading');
    setError('');
    setAttempt((value) => value + 1);
  };
  const selectProfile = (next: RenderProfileId) => {
    const previous = profileRef.current;
    if (next === previous || (!ready && phase !== 'error')) return;
    if (next === 'approx' && hasScenePositions(documentRef.current)) {
      setToolNotice('Les positions de cette scène requièrent le moteur TSL.');
      return;
    }
    stopSpectacle();
    if (ready && (preparingRef.current || !flushCameraBefore('Changement de profil'))) return;
    const core = hostRef.current?.current;
    if (ready && core?.setRenderProfile && previous !== 'approx' && next !== 'approx') {
      core.setRenderProfile(next);
      core.setRenderParams(studioRenderOverrides(documentRef.current, next));
      decorRef.current?.setProfile(next);
    } else {
      setPaddleActive(false);
      retry();
    }
    profileRef.current = next;
    setProfile(next);
    const url = saveStudioProfile(next, location.href);
    if (url) history.replaceState(history.state, '', url);
  };
  const logsPreview = profile !== 'approx' && showsLogs({ ...sceneDocument, preset: preparationTarget.preset }, fires.current.recipe);
  const snapshotDocument = () => documentWithCamera(documentRef.current, cameraWatchRef.current?.peek());
  return { handTaken, saveToolSettings, toolRadii: sceneDocument.toolRadii, toolSelection, gust: sceneDocument.gust, attempt, cinema, toggleCinema, profile, selectProfile, showHud, setShowHud, grimoireOpen: grimoireActive, grimoireAvailable: capabilities.grimoire.state !== 'unavailable', toggleGrimoire, grimoireNotice, castFromPanel, shortcutsEnabled, setShortcutsEnabled, helpOpen, openHelp, closeHelp, toolNotice, presetId, preparationTarget: { ...preparationTarget, sceneId: preparationTarget.sceneId ?? (logsPreview ? LOGS_PREVIEW : null) }, inDecor: studioSceneRef.current !== null, toggleLogs, tier, tool, phase, error, notice: [notice, saveNotice, paddleNotice, historyNotice].filter(Boolean).join(' '), paused, togglePause, expertOpen, values, hud, canvasRef, coreRef, bottomRef, audio,
    capabilities, setExporting, setToolNotice,
    spectacleAvailable, spectacleCue, toggleSpectacle, pyroVj, authoredWind: sceneDocument.flow.wind ?? preset.flow.wind ?? DEFAULT_FLOW.wind,
    paddleActive, paddleChange, togglePaddle, canRecoverDraft, recoverDraft, floorMode, setFloorMode,
    history: historyView, undo: () => { void moveHistory('undo'); }, redo: () => { void moveHistory('redo'); },
    snapshotDocument, resetStudio, ready, preset, rebuild, selectPreset, selectTool, changeParameter, resetParameter, simplePositions,
    windOrientation: sceneDocument.windOrientation, changeWind, changeFireChoice, airChoice: currentChoice(sceneDocument, AIR_CHOICES), fuelChoice: currentChoice(sceneDocument, fuelChoices(sceneDocument.preset)), changeSimpleControl, previewSimpleControl, cancelSimpleControl, closeExpert, openExpert, retry };
}
