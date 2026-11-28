import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import type { CameraPose } from '../core/FlameCore.ts';
import type { PaddlePose } from '../core/ScenePaddle.ts';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import { getPreset, presetSupportsPaddle, type PresetId } from '../core/presets.ts';
import type { GridTier } from '../core/sim/gridSpec.ts';
import { createSceneDocument, serializeSceneDocument, validateSceneDocument, type SceneDocument } from '../core/persistence/index.ts';
import { CARRIED_TOOL, TOOLS, type ToolId } from '../core/tools.ts';
import { createCoreHost, createStudioEngine } from './coreHost.ts';
import { applyParameter, type ParameterDescriptor } from './parameters.ts';
import { useToolInput } from './useToolInput.ts';
import { useFirstPersonInput } from './useFirstPersonInput.ts';
import { useGrimoireInput } from './useGrimoireInput.ts';
import type { SpellId } from '../core/spells/grimoire.ts';
import { parametersFromScene, readStudioScene, resetSceneParameter, sceneWithParameter } from './sceneState.ts';
import { effectiveSimplePatch, sceneWithSimplePatch, simpleControlPatch, simpleControlPositions, type SimpleControlId } from './simpleControls.ts';
import { createSimpleControlPreview } from './simpleControlPreview.ts';
import { cameraPosesEqual, watchSceneCamera } from './sceneCamera.ts';
import { useStudioFraming } from './useStudioFraming.ts';
import { useStudioAudio } from './audio/useStudioAudio.ts';
import { studioSceneUrl } from './scenes/catalogue.ts';
import { createSceneSaves } from './sceneSaves.ts';
import { createSceneSession } from './scenes/session.ts';
import { detectStartupTier, saveStartupTier, startupRenderProfile } from './startupTier.ts';

import type { RenderProfileId } from '../core/renderProfiles.ts';
import { applyStudioScene, canDetectStudioProfile, initialStudioProfile, requestedStudioEngine, saveStudioProfile, studioRenderOverrides } from './studioProfiles.ts';
import { acceptsStudioShortcut } from './keyboardShortcuts.ts';

type Phase = 'loading' | 'warming' | 'ready' | 'error';
type CoreWindow = Window & { __FLAME_CORE__?: FlameEngine };
type PaddleChange = 'adding' | 'removing' | 'cancelling';
type RebuildOptions = { paddle?: boolean; cancel?: AbortSignal; retainDecor?: boolean; edit?: boolean; restore?: boolean };

/** React owns UI values; the effect and refs own the GPU lifetime. */
export function useFlameStudio() {
  const [{ initial, saves }] = useState(() => {
    const entryState = history.state;
    const saves = createSceneSaves(undefined, entryState);
    return { initial: readStudioScene(location.href, undefined, { saves, entryState }), saves };
  });
  const [profile, setProfile] = useState(() => initialStudioProfile(requestedStudioEngine(initial.document.preset), location.search));
  const profileRef = useRef(profile);
  const [showHud, setShowHud] = useState(false);
  const [sceneDocument, setSceneDocument] = useState(initial.document);
  const [preparationPreset, setPreparationPreset] = useState(initial.document.preset);
  const [notice, setNotice] = useState(initial.message);
  const [saveNotice, setSaveNotice] = useState('');
  const documentRef = useRef(sceneDocument);
  const startupTierPending = useRef(initial.startupTierEligible);
  const studioSceneRef = useRef(initial.scene);
  const decorRef = useRef<ReturnType<typeof createSceneSession> | null>(null);
  const decorReadyRef = useRef(false);
  const { preset: presetId, tier } = sceneDocument;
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
  const [shortcutsEnabled, setShortcutsEnabled] = useState(true);
  const [toolNotice, setToolNotice] = useState('');
  // C68: the grimoire is the current tool while open (orbit recipes only).
  const [grimoireOpen, setGrimoireOpen] = useState(false);
  const [grimoireNotice, setGrimoireNotice] = useState('');
  const [paddleActive, setPaddleActive] = useState(false);
  const [paddleChange, setPaddleChange] = useState<PaddleChange | null>(null);
  const [paddleNotice, setPaddleNotice] = useState('');
  const paddleRequestRef = useRef<AbortController | null>(null);
  const values = parametersFromScene(sceneDocument);
  const simplePositions = useMemo(() => simpleControlPositions(sceneDocument), [sceneDocument]);
  const [hud, setHud] = useState<{ fps: number; dims: readonly number[]; suggestedTier: GridTier | null }>({ fps: 0, dims: [], suggestedTier: null });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const coreRef = useRef<FlameEngine | null>(null);
  const simplePreviewRef = useRef<ReturnType<typeof createSimpleControlPreview> | null>(null);
  const hostRef = useRef<ReturnType<typeof createCoreHost<FlameEngine>> | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const cameraWatchRef = useRef<ReturnType<typeof watchSceneCamera> | null>(null);
  const preparingRef = useRef(true);
  const preset = getPreset(presetId);
  const ready = phase === 'ready';
  const cinema = ready && cinemaEnabled;
  const toggleCinema = useCallback(() => setCinemaEnabled((enabled) => !enabled), []);
  const audio = useStudioAudio(ready);
  const { attachCore: attachAudio } = audio;

  const commitDocument = (document: SceneDocument, url?: string) => {
    documentRef.current = document;
    setSceneDocument(document);
    if (url) history.replaceState(null, '', url);
  };
  const saveDocument = (next: SceneDocument) => {
    if (serializeSceneDocument(next) === serializeSceneDocument(documentRef.current)) return;
    const result = saves.save(next, studioSceneRef.current);
    setSaveNotice(result.message);
    return result;
  };
  const editDocument = (next: SceneDocument) => {
    const result = saveDocument(next);
    if (result?.status === 'conflict') {
      const previous = documentRef.current;
      // A pending camera edit can be flushed by a navigation in the same event.
      queueMicrotask(() => {
        if (documentRef.current === previous && !preparingRef.current) {
          void rebuildDocument(result.document ?? defaultSceneDocument(next.preset, next.tier));
        }
      });
      return;
    }
    if (result) commitDocument(next, location.hash
      ? studioSceneUrl(location.href, studioSceneRef.current, next.preset, next.tier) : undefined);
  };

  const editCamera = useEffectEvent((camera: CameraPose) => {
    if (preparingRef.current || cameraPosesEqual(camera, documentRef.current.camera)) return;
    try { editDocument(validateSceneDocument({ ...documentRef.current, camera })); }
    catch { setNotice('Caméra hors des limites de sauvegarde. Rapprochez la vue de la scène.'); }
  });

  useEffect(() => {
    window.addEventListener('storage', saves.onStorage);
    return () => window.removeEventListener('storage', saves.onStorage);
  }, [saves]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let unsubscribe: (() => void) | undefined;
    let detachAudio: (() => void) | undefined;
    let lastHudTime = 0;
    let alive = true;
    const fail = (failure: unknown) => {
      if (!alive) return;
      setPaddleChange(null);
      setPaddleActive(false);
      preparingRef.current = true;
      dispose();
      setError(failure instanceof Error ? failure.message : String(failure));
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
        const core = await createStudioEngine({ canvas, renderProfile: profileRef.current, preset: documentRef.current.preset, tier: documentRef.current.tier,
          signal, onDeviceLost: (message) => fail(new Error(message)) });
        if (pausedRef.current) core.setPaused(true);
        const decor = createSceneSession(core);
        decorRef.current = decor;
        try {
          decorReadyRef.current = false;
          await decor.load(core.engineId === 'approx' ? null : studioSceneRef.current, signal);
          signal.throwIfAborted();
          decorReadyRef.current = true;
          return core;
        } catch (failure) {
          decor.dispose();
          core.dispose();
          throw failure;
        }
      },
      (core) => {
        core.setCameraPose(documentRef.current.camera);
        applyStudioScene(core, documentRef.current);
        coreRef.current = core;
        detachAudio = attachAudio(core);
        (window as CoreWindow).__FLAME_CORE__ = core;
        cameraWatchRef.current = watchSceneCamera(core, (camera) => {
          if (alive) editCamera(camera);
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
          setHud({ fps: Math.round(metrics.fps), dims: metrics.dims, suggestedTier: metrics.quality.suggestedTier });
        });
        core.start();
      }, fail,
    );
    hostRef.current = host;
    const dispose = () => {
      paddleRequestRef.current?.abort();
      paddleRequestRef.current = null;
      simplePreviewRef.current?.discard();
      cameraWatchRef.current?.flush();
      cameraWatchRef.current?.dispose();
      cameraWatchRef.current = null;
      alive = false;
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
  }, [attempt, attachAudio]);

  // C66: a first-person recipe hands the carried tool; leaving it puts the tool away.
  const firstPerson = preset.firstPerson !== undefined;
  const grimoireActive = grimoireOpen && !firstPerson;
  useToolInput(canvasRef, coreRef, tool, ready, setToolNotice, !grimoireActive);
  useFirstPersonInput(canvasRef, coreRef, tool, ready, setToolNotice);
  // C73: the panel shows refusals only; every message still reaches the live region.
  const grimoireFeedback = useCallback((message: string, refused: boolean) => { setToolNotice(message); setGrimoireNotice(refused ? message : ''); }, []);
  const grimoireCast = useGrimoireInput(canvasRef, coreRef, grimoireActive, ready, shortcutsEnabled, grimoireFeedback);
  // C68: a new recipe starts with an empty grimoire message; a first-person recipe closes it.
  useEffect(() => {
    setGrimoireNotice('');
    if (firstPerson) setGrimoireOpen(false);
  }, [presetId, firstPerson]);
  useEffect(() => {
    if (firstPerson) setTool('porte');
    else setTool((current) => current === 'porte' ? 'none' : current);
  }, [presetId, firstPerson]);
  useStudioFraming(bottomRef, canvasRef, coreRef, ready);

  const castFromPanel = useCallback((id: SpellId) => { grimoireCast.current?.(id); }, [grimoireCast]);
  const togglePause = () => {
    const core = coreRef.current;
    if (!ready || !core) return;
    core.setPaused(!core.isPaused);
    pausedRef.current = core.isPaused;
    setPaused(core.isPaused);
  };

  const defaultSceneDocument = (preset: PresetId, tier: GridTier) => {
    const document = createSceneDocument(preset, tier);
    const scene = studioSceneRef.current;
    return scene?.preset === preset ? { ...document, camera: scene.camera } : document;
  };
  const rebuildDocument = async (next: SceneDocument, { paddle, cancel, retainDecor = true, edit = false, restore = false }: RebuildOptions = {}) => {
    const host = hostRef.current;
    const decor = decorRef.current;
    if (!host?.current || !decor || preparingRef.current || phase === 'error') return false;
    const saved = restore ? saves.open(next.preset) : null;
    let document = validateSceneDocument(saved?.document ?? next);
    const previous = documentRef.current;
    const previousPaddle = Boolean(host.current.paddle);
    const previousPaddlePose = cancel ? host.current.paddle?.pose : undefined;
    const previousScene = studioSceneRef.current;
    const scene = retainDecor && previousScene?.preset === document.preset ? previousScene : null;
    const reuseDecor = paddle !== undefined && Boolean(scene) && scene === previousScene && next === previous;
    const wantPaddle = paddle ?? previousPaddle;
    const enablePaddle = wantPaddle && presetSupportsPaddle(getPreset(document.preset));
    simplePreviewRef.current?.cancel();
    preparingRef.current = true;
    setPreparationPreset(document.preset);
    cameraWatchRef.current?.cancel();
    setPhase('warming');
    setHud({ fps: 0, dims: [], suggestedTier: null });
    decorReadyRef.current = false;
    if (!reuseDecor) decor.clear();
    host.current.setToolInput(null);
    const prepare = async (target: SceneDocument, newScene: typeof scene, withPaddle: boolean, signal?: AbortSignal, pose?: PaddlePose) => {
      let reattached = false;
      const built = await host.rebuild((core) => {
        if ((core.paddle || withPaddle) && core.configurePaddle) core.configurePaddle(target.preset, target.tier, withPaddle, pose);
        else {
          if (target.preset !== core.presetId || target.tier === core.gridTier) core.setPreset(target.preset);
          if (target.tier !== core.gridTier) core.setTier(target.tier);
        }
        core.setCameraPose(target.camera);
        applyStudioScene(core, target);
        if (reuseDecor && newScene) reattached = decor.reattach(newScene);
      }, false);
      const core = host.current;
      if (!built || !core || signal?.aborted || hostRef.current !== host) return null;
      const loaded = reattached || await decor.load(core.engineId === 'approx' ? null : newScene, signal);
      return loaded && !signal?.aborted && hostRef.current === host && host.current === core ? core : null;
    };
    try {
      let core = await prepare(document, scene, enablePaddle, cancel);
      let saveMessage: string | undefined;
      if (core && !cancel?.aborted) {
        let updated: SceneDocument | undefined;
        if (restore) {
          // Recheck after warmup in case another tab edited the destination meanwhile.
          const latest = saves.open(document.preset);
          saveMessage = latest.message;
          updated = latest.document ?? next;
        } else if (edit) {
          const result = saveDocument(document);
          if (result?.status === 'conflict') updated = result.document ?? defaultSceneDocument(document.preset, previous.tier);
        }
        if (updated && serializeSceneDocument(updated) !== serializeSceneDocument(document)) {
          document = validateSceneDocument(updated);
          core = await prepare(document, scene, enablePaddle, cancel);
        }
      }
      if (!host.current || hostRef.current !== host) return false;
      if (cancel?.aborted) {
        setPreparationPreset(previous.preset);
        core = await prepare(previous, previousScene, previousPaddle, undefined, previousPaddlePose);
        if (!core) return false;
      } else if (core) {
        studioSceneRef.current = scene;
        if (saveMessage !== undefined) setSaveNotice(saveMessage);
        let message = '';
        if (enablePaddle && !presetSupportsPaddle(getPreset(previous.preset))) {
          const label = getPreset(previous.preset).label;
          message = `Brasier remplace ${label} pour utiliser la palette. Vos réglages de ${label} sont gardés.`;
        } else if (wantPaddle && !enablePaddle) {
          message = `Palette rangée pour ouvrir ${getPreset(document.preset).label}. Activez-la pour passer à Brasier.`;
        }
        if (next !== previous || scene !== previousScene) {
          commitDocument(document, studioSceneUrl(location.href, scene, document.preset, document.tier));
        }
        setPaddleActive(enablePaddle);
        setPaddleNotice(message);
      }
      if (!core) return false;
      decorReadyRef.current = true;
      core.start();
      return !cancel?.aborted;
    } catch (failure) {
      if (hostRef.current === host && host.current) {
        setError(failure instanceof Error ? failure.message : String(failure));
        setPhase('error');
        setPaddleActive(false);
        decor.dispose();
        host.dispose();
      }
      return false;
    }
  };
  const rebuild = (nextPreset: PresetId, nextTier: GridTier, reset = false) => {
    if (preparingRef.current) return false;
    if (nextPreset !== presetId) return selectPreset(nextPreset);
    cameraWatchRef.current?.flush();
    const next = reset ? defaultSceneDocument(nextPreset, nextTier) : { ...documentRef.current, tier: nextTier };
    return rebuildDocument(next, { edit: true });
  };
  const selectPreset = (nextPreset: PresetId) => {
    if (preparingRef.current || (nextPreset === presetId && !studioSceneRef.current)) return;
    cameraWatchRef.current?.flush();
    // Dropping a decor keeps its view if the plain recipe has no saved view.
    const fallback = nextPreset === presetId ? documentRef.current : createSceneDocument(nextPreset, tier);
    return rebuildDocument(fallback, { retainDecor: false, restore: true });
  };
  const changePaddle = async (enabled: boolean) => {
    if (!ready || !coreRef.current?.configurePaddle || preparingRef.current || paddleRequestRef.current) return false;
    cameraWatchRef.current?.flush();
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
  const togglePaddle = () => {
    const pending = paddleRequestRef.current;
    if (pending) {
      pending.abort();
      setPaddleChange('cancelling');
      return;
    }
    void changePaddle(!paddleActive);
  };
  const selectTool = async (nextTool: ToolId) => {
    if (paddleActive && !await changePaddle(false)) return;
    coreRef.current?.setToolInput(null);
    setGrimoireOpen(false);
    setTool(nextTool);
    const entry = nextTool === 'porte' ? CARRIED_TOOL : TOOLS.find((candidate) => candidate.id === nextTool);
    if (entry) setToolNotice(`Outil ${entry.label} sélectionné.`);
  };
  const toggleGrimoire = async () => {
    if (firstPerson || (paddleActive && !await changePaddle(false))) return;
    coreRef.current?.setToolInput(null);
    const next = !grimoireOpen;
    setGrimoireOpen(next);
    if (next) setTool('none');
    setToolNotice(next ? 'Sorts ouverts : six boutons, ou les touches 1 à 6.' : 'Sorts fermés.');
  };
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!shortcutsEnabled || !acceptsStudioShortcut(event)) return;
      if (ready && !event.shiftKey && event.key.toLowerCase() === 'h') {
        event.preventDefault();
        canvasRef.current?.focus({ preventScroll: true });
        toggleCinema();
        return;
      }
      if (cinema && event.key === '?') return;
      if (event.key === '?') { event.preventDefault(); setHelpOpen(true); return; }
      if (!ready || event.shiftKey) return;
      if (event.key.toLowerCase() === 'p') { event.preventDefault(); togglePause(); return; }
      if (event.key.toLowerCase() === 'g' && !firstPerson) { event.preventDefault(); void toggleGrimoire(); return; }
      // C68: in the grimoire, keys 1 to 6 cast spells (useGrimoireInput); the tool keys rest.
      if (grimoireActive && /^[1-8]$/.test(event.key)) return;
      if (event.key === '8' && firstPerson) { event.preventDefault(); void selectTool('porte'); return; }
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
    if (await rebuildDocument(createSceneDocument(), { retainDecor: false, paddle: false })) {
      setSaveNotice('');
      setNotice(saves.clear() ? 'Studio réinitialisé. Sauvegardes locales supprimées.' : 'Suppression des sauvegardes locales impossible.');
    }
  };
  const changeParameter = (descriptor: ParameterDescriptor, value: number) => {
    const core = coreRef.current;
    if (!core || !ready || preparingRef.current) return;
    const bounded = applyParameter(core, descriptor, value);
    editDocument(sceneWithParameter(documentRef.current, descriptor, bounded));
  };
  const resetParameter = (descriptor: ParameterDescriptor) => {
    const core = coreRef.current;
    if (core && ready && !preparingRef.current) editDocument(resetSceneParameter(core, documentRef.current, descriptor));
  };
  const changeSimpleControl = (id: SimpleControlId, value: number) => {
    const core = coreRef.current;
    if (!core || !ready || preparingRef.current) return;
    const document = documentRef.current;
    const patch = simpleControlPatch(document.preset, id, value);
    if (simplePreviewRef.current?.commit(core, id, value, patch)) {
      editDocument(sceneWithSimplePatch(document, patch));
    }
  };
  const previewSimpleControl = (id: SimpleControlId, value: number) => {
    const core = coreRef.current;
    if (!core || !ready || preparingRef.current) return;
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
    setPhase('loading');
    setError('');
    setAttempt((value) => value + 1);
  };
  const selectProfile = (next: RenderProfileId) => {
    const previous = profileRef.current;
    if (next === previous || (!ready && phase !== 'error')) return;
    const core = hostRef.current?.current;
    if (ready && core?.setRenderProfile && previous !== 'approx' && next !== 'approx') {
      core.setRenderProfile(next);
      core.setRenderParams(studioRenderOverrides(documentRef.current, next));
    } else {
      cameraWatchRef.current?.flush();
      setPreparationPreset(documentRef.current.preset);
      setPaddleActive(false);
      retry();
    }
    profileRef.current = next;
    setProfile(next);
    const url = saveStudioProfile(next, location.href);
    if (url) history.replaceState(history.state, '', url);
  };
  const snapshotDocument = () => {
    cameraWatchRef.current?.flush();
    return documentRef.current;
  };
  return { attempt, cinema, toggleCinema, profile, selectProfile, showHud, setShowHud, grimoireOpen: grimoireActive, grimoireAvailable: !firstPerson, toggleGrimoire, grimoireNotice, castFromPanel, shortcutsEnabled, setShortcutsEnabled, helpOpen, setHelpOpen, toolNotice, presetId, preparationPreset, tier, tool, phase, error, notice: [notice, saveNotice, paddleNotice].filter(Boolean).join(' '), paused, togglePause, expertOpen, values, hud, canvasRef, coreRef, bottomRef, audio,
    paddleActive, paddleChange, togglePaddle,
    snapshotDocument, resetStudio, ready, preset, rebuild, selectPreset, selectTool, changeParameter, resetParameter, simplePositions,
    changeSimpleControl, previewSimpleControl, cancelSimpleControl, closeExpert, openExpert, retry };
}
