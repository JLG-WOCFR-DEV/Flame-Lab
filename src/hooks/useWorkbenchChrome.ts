import { VOLUME_LOOK_PRESETS } from '../workbench/lookPresets';
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { CommandPaletteItem } from '../components/CommandPalette';
import {
  cyclePlanarDebugView,
  cycleVolumeDebugView,
  cycleVolumeSliceAxis,
  nudgeSlicePosition,
} from '../components/debugViewCycle';
import {
  VOLUME_BUDGET_PRESETS,
} from '../components/volumeControlConfig';
import {
  PLANAR_PERFORMANCE_KEYS,
  PLANAR_PERFORMANCE_VALUES,
} from '../components/planarControlPresets';
import type { PlanarLabMode } from '../components/LiquidLab';
import type { BackendMode, FlameControls, RuntimeStatus, VolumeControls, VolumeFieldMigrationMode, VolumeQuality } from '../types';
import {
  WORKSHOP_CHOICES,
  currentWorkshop,
  workshopStatusMessage,
  type WorkshopId,
} from '../app-shell/workshopTransition';
import { VOLUME_REALISM_OPTIONS } from '../interactions/realism';
import type { VolumeSceneWorkspace } from './useVolumeSceneWorkspace';
import {
  applyBudgetTriad,
  applySixtyHzLookPreset,
} from '../workbench/budgetTriad';
import { LOOK_SLOTS_CHANGE_EVENT, loadLookSlots, saveLookSlots } from '../workbench/lookSlots';
import {
  createLookSnapshot,
  applyLookSnapshot,
  nextLookAbSlot,
} from '../diagnostics/lookSnapshot';
import {
  loadWorkbenchPreferences,
  saveWorkbenchPreferences,
  type WorkbenchAudienceMode,
  type WorkbenchDensity,
  type WorkbenchPreferences,
} from '../workbench/workbenchPreferences';
import {
  applyPresentationViewportControls,
  PRESENTATION_EXIT_EVENT,
  hasPriorityEscapeConsumer,
  isCaptureChromeBlocking,
  presentationToggleBlocked,
  shouldExitPresentationOnEscape,
} from '../workbench/presentationMode';
import { requestFlipbookWizard } from '../workbench/flipbookWizard';

function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"], input, textarea, select'));
}

export interface UseWorkbenchChromeInput {
  backend: BackendMode;
  isVolume: boolean;
  busyAny: boolean;
  planarControls: FlameControls;
  volumeControls: VolumeControls;
  volumeWorkspace: VolumeSceneWorkspace;
  updatePlanarControl: <Key extends keyof FlameControls>(key: Key, value: FlameControls[Key]) => void;
  updateVolumeControl: <Key extends keyof VolumeControls>(key: Key, value: VolumeControls[Key]) => void;
  setVolumeCaptureToken: (updater: (token: number) => number) => void;
  setPlanarResetToken?: (updater: (token: number) => number) => void;
  setLiquidResetToken: (updater: (token: number) => number) => void;
  onCompareLookImages?: () => void;
  onCompareTakes?: () => void;
  planarLabMode: PlanarLabMode;
  setPlanarLabMode: Dispatch<SetStateAction<PlanarLabMode>>;
  volumeFieldMigrationMode: VolumeFieldMigrationMode;
  setStatus: Dispatch<SetStateAction<RuntimeStatus>>;
  holdWorkshopNotice: (message: string) => void;
}

export function useWorkbenchChrome({
  backend,
  isVolume,
  busyAny,
  planarControls,
  volumeControls,
  volumeWorkspace,
  updatePlanarControl,
  updateVolumeControl,
  setVolumeCaptureToken,
  setPlanarResetToken,
  setLiquidResetToken,
  onCompareLookImages,
  onCompareTakes,
  planarLabMode,
  setPlanarLabMode,
  volumeFieldMigrationMode,
  setStatus,
  holdWorkshopNotice,
}: UseWorkbenchChromeInput) {
  const liquidActive = !isVolume && planarLabMode === 'liquid';
  const [prefs, setPrefs] = useState<WorkbenchPreferences>(loadWorkbenchPreferences);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [presentationActive, setPresentationActive] = useState(false);
  const [lookSlotsEpoch, setLookSlotsEpoch] = useState(0);
  const pointerActiveRef = useRef(false);
  const previousFocusRef = useRef<Element | null>(null);
  const workshopFlightRef = useRef(false);

  useEffect(() => {
    const sync = () => setLookSlotsEpoch((n) => n + 1);
    window.addEventListener(LOOK_SLOTS_CHANGE_EVENT, sync);
    return () => window.removeEventListener(LOOK_SLOTS_CHANGE_EVENT, sync);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => saveWorkbenchPreferences(prefs), 120);
    return () => window.clearTimeout(timer);
  }, [prefs]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('.flame-canvas')) {
        pointerActiveRef.current = true;
      }
    };
    const onPointerUp = () => {
      pointerActiveRef.current = false;
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, []);

  const viewportVolumeControls = useMemo(
    () => (presentationActive
      ? applyPresentationViewportControls(volumeControls)
      : volumeControls),
    [presentationActive, volumeControls],
  );

  const requestSetPresentation = useCallback((next: boolean) => {
    if (presentationToggleBlocked({
      busyAny,
      pointerActive: pointerActiveRef.current,
      captureActive: isCaptureChromeBlocking(),
    })) return;
    if (next === presentationActive) return;
    if (next) {
      previousFocusRef.current = document.activeElement;
      setCommandPaletteOpen(false);
      setHelpOpen(false);
    }
    if (!next) window.dispatchEvent(new Event(PRESENTATION_EXIT_EVENT));
    setPresentationActive(next);
  }, [busyAny, presentationActive]);

  const togglePresentation = useCallback(() => {
    requestSetPresentation(!presentationActive);
  }, [presentationActive, requestSetPresentation]);

  const enterPresentation = useCallback(() => {
    requestSetPresentation(true);
  }, [requestSetPresentation]);

  const exitPresentation = useCallback(() => {
    requestSetPresentation(false);
  }, [requestSetPresentation]);

  useEffect(() => {
    if (!presentationActive) {
      const previous = previousFocusRef.current;
      previousFocusRef.current = null;
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus();
      }
      return undefined;
    }
    const frame = window.requestAnimationFrame(() => {
      const welcomeTool = document.querySelector<HTMLButtonElement>('.volume-welcome button');
      (welcomeTool ?? document.getElementById('presentation-exit'))?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [presentationActive]);

  const setAudienceMode = useCallback((mode: WorkbenchAudienceMode) => {
    setPrefs((current) => ({ ...current, audienceMode: mode, expertMode: mode === 'lab' }));
  }, []);

  const toggleAudienceMode = useCallback(() => {
    setPrefs((current) => ({
      ...current,
      audienceMode: current.audienceMode === 'creation' ? 'lab' : 'creation',
      expertMode: !current.expertMode,
    }));
  }, []);

  const setProfilerDrawerOpen = useCallback((open: boolean) => {
    setPrefs((current) => ({ ...current, profilerDrawerOpen: open }));
  }, []);

  const toggleProfilerDrawer = useCallback(() => {
    setPrefs((current) => ({
      ...current,
      profilerDrawerOpen: !current.profilerDrawerOpen,
    }));
  }, []);

  const togglePause = useCallback(() => {
    if (isVolume) {
      const nextPaused = !volumeControls.paused;
      updateVolumeControl('paused', nextPaused);
      // Resuming with speed 0 looks like a dead Play button.
      if (!nextPaused && volumeControls.simulationSpeed <= 1e-6) {
        updateVolumeControl('simulationSpeed', 1);
      }
    } else {
      const nextPaused = !planarControls.paused;
      updatePlanarControl('paused', nextPaused);
      if (!nextPaused && planarControls.simulationSpeed <= 1e-6) {
        updatePlanarControl('simulationSpeed', 1);
      }
    }
  }, [
    isVolume,
    planarControls.paused,
    planarControls.simulationSpeed,
    updatePlanarControl,
    updateVolumeControl,
    volumeControls.paused,
    volumeControls.simulationSpeed,
  ]);

  const openHelp = useCallback(() => {
    setCommandPaletteOpen(false);
    setPrefs((current) => ({ ...current, onboardingDismissed: true }));
    setHelpOpen(true);
  }, []);

  const closeHelp = useCallback(() => {
    setHelpOpen(false);
  }, []);

  const replayOnboarding = useCallback(() => {
    exitPresentation();
    setCommandPaletteOpen(false);
    setHelpOpen(false);
    setPrefs((current) => ({ ...current, onboardingDismissed: false }));
  }, [exitPresentation]);

  const selectWorkshop = useCallback((next: WorkshopId): boolean => {
    if (workshopFlightRef.current || busyAny) return false;
    const from = currentWorkshop(backend, planarLabMode);
    if (next === from) return false;
    workshopFlightRef.current = true;
    if (next === 'liquid') setProfilerDrawerOpen(false);
    if (next === 'flame' || next === 'liquid') setPlanarLabMode(next);
    const message = workshopStatusMessage(from, next, volumeFieldMigrationMode);
    const targetBackend: BackendMode = next === 'volume' ? 'volume3d' : 'planar2d';
    const announce = (keepError: boolean) => {
      setStatus((previous) => {
        if (keepError && previous.phase === 'error') return previous;
        holdWorkshopNotice(message);
        return { phase: 'ready', message };
      });
    };
    const release = () => {
      workshopFlightRef.current = false;
    };
    if (backend === targetBackend) {
      announce(false);
      release();
      return true;
    }
    const pending = next === 'volume'
      ? volumeWorkspace.actions.changeBackend('volume3d')
      : volumeWorkspace.actions.changeBackend('planar2d');
    void pending.then(() => announce(true)).finally(release);
    return true;
  }, [
    backend,
    busyAny,
    holdWorkshopNotice,
    planarLabMode,
    setPlanarLabMode,
    setProfilerDrawerOpen,
    setStatus,
    volumeFieldMigrationMode,
    volumeWorkspace.actions,
  ]);

  const commandPaletteCommands = useMemo((): CommandPaletteItem[] => {
    const items: CommandPaletteItem[] = [
      {
        id: 'open-help',
        label: 'Comprendre Flame Lab',
        group: 'Aide',
        hint: 'App + physique',
        keywords: ['aide', 'guide', 'physique', 'flamme', 'fonctionnement'],
        run: openHelp,
      },
      {
        id: 'replay-onboarding',
        label: 'Revoir la prise en main',
        group: 'Aide',
        hint: 'Atelier actuel · 3 étapes',
        keywords: ['tutoriel', 'guide', 'débuter'],
        run: replayOnboarding,
      },
      {
        id: 'toggle-pause',
        label: (isVolume ? volumeControls.paused : planarControls.paused) ? 'Reprendre' : 'Pause',
        group: 'Simulation',
        hint: liquidActive ? 'Hors du bac : Espace' : 'Espace',
        keywords: ['play', 'pause', 'lecture'],
        run: togglePause,
      },
      {
        id: 'speed-half',
        label: 'Vitesse 0,5×',
        group: 'Simulation',
        keywords: ['speed', 'lent', 'vitesse'],
        run: () => {
          if (isVolume) updateVolumeControl('simulationSpeed', 0.5);
          else updatePlanarControl('simulationSpeed', 0.5);
        },
      },
      {
        id: 'speed-one',
        label: 'Vitesse 1×',
        group: 'Simulation',
        keywords: ['speed', 'normal', 'vitesse'],
        run: () => {
          if (isVolume) updateVolumeControl('simulationSpeed', 1);
          else updatePlanarControl('simulationSpeed', 1);
        },
      },
      {
        id: 'speed-one-half',
        label: 'Vitesse 1,5×',
        group: 'Simulation',
        keywords: ['speed', 'rapide', 'vitesse'],
        run: () => {
          if (isVolume) updateVolumeControl('simulationSpeed', 1.5);
          else updatePlanarControl('simulationSpeed', 1.5);
        },
      },
      {
        id: 'mode-creation',
        label: isVolume ? 'Mode Simple' : 'Mode Création',
        group: 'Workbench',
        hint: 'Feu, vent et qualité',
        keywords: ['auteur', 'simple'],
        run: () => setAudienceMode('creation'),
      },
      {
        id: 'mode-lab',
        label: isVolume ? 'Mode Expert' : 'Mode Labo',
        group: 'Workbench',
        hint: 'Diagnostics et campagnes',
        keywords: ['expert', 'labo', 'recherche', 'diagnostic'],
        run: () => setAudienceMode('lab'),
      },
      {
        id: 'toggle-profiler',
        label: prefs.profilerDrawerOpen ? 'Fermer le profiler' : 'Ouvrir le profiler',
        group: 'Workbench',
        hint: 'P',
        keywords: ['perf', 'session', 'hud'],
        run: toggleProfilerDrawer,
      },
      {
        id: 'toggle-presentation',
        label: presentationActive ? 'Revenir à l’édition' : 'Présentation',
        group: 'Workbench',
        hint: presentationActive ? 'Échap' : undefined,
        keywords: ['présentation', 'plein écran', 'chrome', 'édition', 'guides'],
        disabled: busyAny,
        run: togglePresentation,
      },
      {
        id: 'toggle-density',
        label: prefs.density === 'compact' ? 'Densité confortable' : 'Densité compacte',
        group: 'Workbench',
        keywords: ['espacement', 'comfortable', 'compact'],
        run: () => setPrefs((current) => ({
          ...current,
          density: current.density === 'compact' ? 'comfortable' : 'compact',
        })),
      },
      {
        id: 'toggle-legend',
        label: prefs.debugLegendVisible ? 'Masquer la légende debug' : 'Afficher la légende debug',
        group: 'Diagnostics',
        keywords: ['légende', 'debug', 'workspace'],
        run: () => setPrefs((current) => ({
          ...current,
          debugLegendVisible: !current.debugLegendVisible,
        })),
      },
      {
        id: 'debug-next',
        label: 'Vue diagnostic suivante',
        group: 'Diagnostics',
        hint: 'N',
        keywords: ['debug', 'slice', 'légende', 'beauty'],
        run: () => {
          if (isVolume) {
            updateVolumeControl(
              'debugView',
              cycleVolumeDebugView(volumeControls.debugView, 1),
            );
          } else {
            updatePlanarControl(
              'debugView',
              cyclePlanarDebugView(planarControls.debugView, 1),
            );
          }
        },
      },
      {
        id: 'debug-beauty',
        label: 'Vue beauty',
        group: 'Diagnostics',
        keywords: ['rendu final', 'beauty'],
        run: () => {
          if (isVolume) updateVolumeControl('debugView', 'beauty');
          else updatePlanarControl('debugView', 'beauty');
        },
      },
      {
        id: 'look-apply-a',
        label: 'Look A · appliquer',
        group: 'Look',
        keywords: ['ab', 'slot', 'comparer'],
        disabled: !isVolume || !loadLookSlots().a,
        run: () => {
          const snapshot = loadLookSlots().a;
          if (!snapshot) return;
          applyLookSnapshot(snapshot, updateVolumeControl);
        },
      },
      {
        id: 'look-apply-b',
        label: 'Look B · appliquer',
        group: 'Look',
        keywords: ['ab', 'slot'],
        disabled: !isVolume || !loadLookSlots().b,
        run: () => {
          const snapshot = loadLookSlots().b;
          if (!snapshot) return;
          applyLookSnapshot(snapshot, updateVolumeControl);
        },
      },
      {
        id: 'look-store-a',
        label: 'Look A · mémoriser',
        group: 'Look',
        disabled: !isVolume,
        run: () => {
          const slots = loadLookSlots();
          saveLookSlots({
            ...slots,
            a: createLookSnapshot({ controls: volumeControls, label: 'A' }),
          });
        },
      },
      {
        id: 'look-store-b',
        label: 'Look B · mémoriser',
        group: 'Look',
        disabled: !isVolume,
        run: () => {
          const slots = loadLookSlots();
          saveLookSlots({
            ...slots,
            b: createLookSnapshot({ controls: volumeControls, label: 'B' }),
          });
        },
      },
      {
        id: 'look-toggle-ab',
        label: 'Look · basculer A / B',
        group: 'Look',
        keywords: ['swap', 'comparer', 'ab'],
        disabled: !isVolume || !loadLookSlots().a || !loadLookSlots().b,
        run: () => {
          const slots = loadLookSlots();
          const next = nextLookAbSlot(slots, volumeControls);
          const snapshot = next === 'a' ? slots.a : next === 'b' ? slots.b : null;
          if (!snapshot) return;
          applyLookSnapshot(snapshot, updateVolumeControl);
        },
      },
      {
        id: 'scene-compare-takes',
        label: 'Comparer les prises',
        group: 'Scène',
        keywords: ['captures', 'sources', 'forces', 'ab'],
        disabled: !isVolume,
        run: () => onCompareTakes?.(),
      },
      {
        id: 'look-compare-images',
        label: 'Comparer les images A/B',
        group: 'Look',
        keywords: ['png', 'sidecar', 'ab', 'images'],
        disabled: !isVolume || busyAny || !loadLookSlots().a || !loadLookSlots().b,
        run: () => onCompareLookImages?.(),
      },
      ...VOLUME_LOOK_PRESETS.map((preset) => ({
        id: `look-${preset.id}`,
        label: `Look · ${preset.label}`,
        group: 'Look',
        hint: preset.hint,
        keywords: ['netteté', 'look', 'rendu', preset.id, preset.label.toLowerCase()],
        disabled: !isVolume,
        run: () => {
          if (!isVolume) return;
          for (const [key, value] of Object.entries(preset.patch)) {
            updateVolumeControl(key as keyof VolumeControls, value as never);
          }
        },
      })),
      ...WORKSHOP_CHOICES.map((choice) => ({
        id: `workshop-${choice.id}`,
        label: choice.accessibleName,
        group: 'Atelier',
        keywords: ['atelier', 'backend', choice.id, choice.label.toLowerCase()],
        disabled: busyAny || currentWorkshop(backend, planarLabMode) === choice.id,
        run: () => { selectWorkshop(choice.id); },
      })),
    ];

    if (isVolume) {
      const setQuality = (quality: VolumeQuality) => {
        void volumeWorkspace.actions.changeQuality(quality);
      };
      items.push(
        {
          id: 'quality-low',
          label: 'Qualité Économe',
          group: 'Qualité',
          keywords: ['low', 'économe', 'econome', 'survie'],
          disabled: busyAny,
          run: () => setQuality('low'),
        },
        {
          id: 'quality-safe',
          label: 'Qualité Performance',
          group: 'Qualité',
          hint: '1',
          keywords: ['safe', '60hz'],
          disabled: busyAny,
          run: () => setQuality('safe'),
        },
        {
          id: 'quality-balanced',
          label: 'Qualité Équilibré',
          group: 'Qualité',
          hint: '2',
          disabled: busyAny,
          run: () => setQuality('balanced'),
        },
        {
          id: 'quality-reference',
          label: 'Qualité Référence',
          group: 'Qualité',
          hint: '3',
          disabled: busyAny,
          run: () => setQuality('reference'),
        },
        {
          id: 'quality-high',
          label: 'Qualité Cinéma',
          group: 'Qualité',
          hint: '4',
          disabled: busyAny,
          run: () => setQuality('high'),
        },
        ...VOLUME_REALISM_OPTIONS.map((option) => ({
          id: `realism-${option.id}`,
          label: `Réalisme · ${option.label}`,
          group: 'Réalisme',
          hint: option.costLabel,
          keywords: ['réalisme', 'physique', 'combustion', option.label.toLowerCase()],
          disabled: busyAny,
          run: () => volumeWorkspace.actions.changeRealism(option.id),
        })),
        {
          id: 'toggle-emission',
          label: volumeControls.emissionEnabled ? 'Couper l’injection' : 'Autoriser l’injection',
          group: 'Émission',
          keywords: ['fuel', 'flamme'],
          run: () => updateVolumeControl('emissionEnabled', !volumeControls.emissionEnabled),
        },
        {
          id: 'ignite-all',
          label: 'Tout allumer',
          group: 'Émission',
          keywords: ['ignite', 'allumer'],
          run: () => volumeWorkspace.actions.issueEmitterCommand(
            { kind: 'ignite-all' },
            { label: 'Allumer tous les émetteurs', key: 'emitters:ignite-all' },
          ),
        },
        {
          id: 'extinguish-all',
          label: 'Couper toutes les sources',
          group: 'Émission',
          keywords: ['extinguish', 'éteindre', 'couper', 'source'],
          run: () => volumeWorkspace.actions.issueEmitterCommand(
            { kind: 'extinguish-all' },
            { label: 'Couper toutes les sources VFX', key: 'emitters:extinguish-all' },
          ),
        },
        {
          id: 'undo',
          label: 'Annuler',
          group: 'Scène',
          hint: '⌘Z',
          disabled: volumeWorkspace.state.history.undoCount <= 0 || busyAny,
          run: () => { void volumeWorkspace.history.navigate('undo'); },
        },
        {
          id: 'redo',
          label: 'Rétablir',
          group: 'Scène',
          hint: '⇧⌘Z',
          disabled: volumeWorkspace.state.history.redoCount <= 0 || busyAny,
          run: () => { void volumeWorkspace.history.navigate('redo'); },
        },
        {
          id: 'new-scene',
          label: 'Nouvelle scène',
          group: 'Scène',
          hint: '⌘N',
          keywords: ['nouveau', 'document'],
          disabled: busyAny,
          run: () => volumeWorkspace.actions.createDefaultScene(),
        },
        {
          id: 'save-scene-local',
          label: 'Sauvegarder dans Flame Lab',
          group: 'Scène',
          hint: '⌘S',
          keywords: ['sauver', 'autosave', 'local'],
          disabled: busyAny,
          run: () => { void volumeWorkspace.actions.saveSceneLocally(); },
        },
        {
          id: 'restore-scene-local',
          label: 'Restaurer la sauvegarde locale',
          group: 'Scène',
          keywords: ['ouvrir', 'charger', 'autosave', 'local'],
          disabled: busyAny,
          run: () => { void volumeWorkspace.actions.restoreSceneLocally(); },
        },
        {
          id: 'export-scene',
          label: 'Exporter la scène portable',
          group: 'Scène',
          hint: '⇧⌘S',
          keywords: ['fichier', 'flame-scene', 'bundle', 'exporter'],
          disabled: busyAny,
          run: () => { void volumeWorkspace.actions.exportSceneBundle(false); },
        },
        {
          id: 'export-scene-fields',
          label: 'Exporter la scène avec les champs',
          group: 'Scène',
          keywords: ['fichier', 'flame-scene', 'bundle', 'rgba16f'],
          disabled: busyAny,
          run: () => { void volumeWorkspace.actions.exportSceneBundle(true); },
        },
        {
          id: 'reset-runtime',
          label: 'Réinitialiser les champs',
          group: 'Scène',
          keywords: ['reset', 'vider'],
          run: () => volumeWorkspace.actions.resetRuntime(),
        },
        {
          id: 'capture',
          label: 'Capture HQ (défauts)',
          group: 'Rendu',
          keywords: ['screenshot', 'png', 'seed', 'exporter', 'image'],
          disabled: presentationActive,
          run: () => setVolumeCaptureToken((token) => token + 1),
        },
        {
          id: 'export-flipbook',
          label: 'Exporter un flipbook',
          group: 'Rendu',
          keywords: ['flipbook', 'atlas', 'bake', 'png', 'sidecar', 'exporter'],
          disabled: !isVolume || presentationActive,
          run: requestFlipbookWizard,
        },
        {
          id: 'look-60hz',
          label: 'Preset 60 Hz look',
          group: 'Budget',
          keywords: ['60', 'fps', 'look', 'safe', 'fluide'],
          disabled: busyAny,
          run: () => {
            const patch = applySixtyHzLookPreset();
            for (const [key, value] of Object.entries(patch)) {
              updateVolumeControl(key as keyof VolumeControls, value as never);
            }
            void volumeWorkspace.actions.changeQuality('safe');
          },
        },
        ...VOLUME_BUDGET_PRESETS.map((preset) => ({
          id: `budget-${preset.id}`,
          label: `Budget · ${preset.label}`,
          group: 'Budget',
          hint: preset.hint,
          keywords: ['budget', 'look', 'physique', 'simu', preset.id],
          run: () => {
            for (const [key, value] of Object.entries(preset.patch)) {
              updateVolumeControl(key as keyof VolumeControls, value as never);
            }
          },
        })),
        {
          id: 'budget-look',
          label: 'Budget triad · Look',
          group: 'Budget',
          keywords: ['triad', 'look'],
          run: () => {
            for (const [key, value] of Object.entries(applyBudgetTriad(0.15))) {
              updateVolumeControl(key as keyof VolumeControls, value as never);
            }
          },
        },
        {
          id: 'budget-physics',
          label: 'Budget triad · Physique',
          group: 'Budget',
          keywords: ['triad', 'physique'],
          run: () => {
            for (const [key, value] of Object.entries(applyBudgetTriad(0.9))) {
              updateVolumeControl(key as keyof VolumeControls, value as never);
            }
          },
        },
        {
          id: 'camera-follow-on',
          label: volumeControls.cameraFollowEmitter
            ? 'Caméra : arrêter le suivi'
            : 'Caméra : suivre l’émetteur',
          group: 'Caméra',
          keywords: ['follow', 'suivre', 'camera'],
          run: () => updateVolumeControl(
            'cameraFollowEmitter',
            !volumeControls.cameraFollowEmitter,
          ),
        },
        {
          id: 'quality-policy-auto',
          label: 'Politique qualité · Auto',
          group: 'Budget',
          keywords: ['hybrid', 'auto'],
          run: () => updateVolumeControl('qualityPolicy', 'auto'),
        },
        {
          id: 'quality-policy-fixed',
          label: 'Politique qualité · Fixe',
          group: 'Budget',
          keywords: ['hybrid', 'fixed', 'fixe'],
          run: () => updateVolumeControl('qualityPolicy', 'fixed'),
        },
      );
    } else if (liquidActive) {
      items.push({
        id: 'reset-liquid',
        label: 'Réinitialiser le bac liquide',
        group: 'Simulation',
        hint: 'Rétablit la configuration initiale',
        keywords: ['reset', 'vider', 'liquides'],
        disabled: busyAny,
        run: () => setLiquidResetToken((token) => token + 1),
      });
    } else if (setPlanarResetToken) {
      items.push(
        {
          id: 'reset-planar',
          label: 'Réinitialiser le champ 2D',
          group: 'Simulation',
          keywords: ['reset', 'vider'],
          run: () => setPlanarResetToken((token) => token + 1),
        },
        {
          id: 'look-60hz-planar',
          label: 'Preset 60 Hz · 2D',
          group: 'Budget',
          keywords: ['60', 'fps', 'look', 'perf', 'multigrille'],
          run: () => {
            for (const key of PLANAR_PERFORMANCE_KEYS) {
              updatePlanarControl(key, PLANAR_PERFORMANCE_VALUES[key]);
            }
          },
        },
      );
    }

    return liquidActive ? items.filter((item) => (
      item.group !== 'Look'
      && item.group !== 'Diagnostics'
      && item.id !== 'toggle-profiler'
      && item.id !== 'mode-creation'
      && item.id !== 'mode-lab'
    )) : items;
  }, [
    busyAny,
    isVolume,
    openHelp,
    replayOnboarding,
    liquidActive,
    setLiquidResetToken,
    planarControls.debugView,
    planarControls.paused,
    prefs.density,
    prefs.debugLegendVisible,
    prefs.profilerDrawerOpen,
    presentationActive,
    setAudienceMode,
    setPlanarResetToken,
    setVolumeCaptureToken,
    onCompareLookImages,
    onCompareTakes,
    togglePause,
    togglePresentation,
    toggleProfilerDrawer,
    updatePlanarControl,
    updateVolumeControl,
    volumeControls,
    lookSlotsEpoch,
    volumeWorkspace.actions,
    volumeWorkspace.history,
    volumeWorkspace.state.history.redoCount,
    volumeWorkspace.state.history.undoCount,
    backend,
    planarLabMode,
    selectWorkshop,
  ]);

  const dismissOnboarding = useCallback(() => {
    setPrefs((current) => ({ ...current, onboardingDismissed: true }));
  }, []);

  useEffect(() => {
    const desktop = window.flameLabDesktop;
    if (!desktop) return undefined;
    return desktop.onCommand((commandId) => {
      if (commandId === 'open-palette') {
        setHelpOpen(false);
        setCommandPaletteOpen(true);
        dismissOnboarding();
        return;
      }
      const resolvedId = !isVolume && commandId === 'look-60hz'
        ? 'look-60hz-planar'
        : !isVolume && commandId === 'reset-runtime'
          ? liquidActive ? 'reset-liquid' : 'reset-planar'
          : commandId;
      const command = commandPaletteCommands.find((item) => item.id === resolvedId);
      if (!command || command.disabled) return;
      command.run();
    });
  }, [commandPaletteCommands, dismissOnboarding, isVolume, liquidActive]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (helpOpen) return;
      const meta = event.metaKey || event.ctrlKey;
      if (meta && (event.key === 'k' || event.key === 'K')) {
        event.preventDefault();
        const next = !commandPaletteOpen;
        setCommandPaletteOpen(next);
        if (next) dismissOnboarding();
        return;
      }
      if (commandPaletteOpen) return;
      if (isEditableKeyboardTarget(event.target)) return;

      if (event.key === 'Escape') {
        if (!shouldExitPresentationOnEscape({
          presentationActive,
          helpOpen,
          commandPaletteOpen,
          modalDialogOpen: hasPriorityEscapeConsumer(),
          defaultPrevented: event.defaultPrevented,
        })) return;
        event.preventDefault();
        exitPresentation();
        return;
      }

      if (meta && event.key.toLowerCase() === 'z') {
        if (!isVolume || busyAny) return;
        event.preventDefault();
        void volumeWorkspace.history.navigate(event.shiftKey ? 'redo' : 'undo');
        return;
      }

      if (event.key === ' ' || event.code === 'Space') {
        // Let native controls activate with Space instead of pausing the simulation.
        if (event.defaultPrevented || (event.target instanceof Element
          && event.target.closest('button, summary, a[href], [role="button"], [role="radio"], [role="tab"]'))) return;
        event.preventDefault();
        togglePause();
        return;
      }

      if (!meta && (event.key === 'l' || event.key === 'L')) {
        if (liquidActive) return;
        event.preventDefault();
        toggleAudienceMode();
        return;
      }

      if (!meta && (event.key === 'p' || event.key === 'P')) {
        if (liquidActive) return;
        event.preventDefault();
        if (!prefs.profilerDrawerOpen) dismissOnboarding();
        toggleProfilerDrawer();
        return;
      }

      // N = next debug view (D is ZQSD right strafe — do not steal it on mode switch).
      if (!meta && (event.code === 'KeyN' || event.key === 'n' || event.key === 'N')) {
        if (liquidActive) return;
        event.preventDefault();
        const delta = event.shiftKey ? -1 : 1;
        if (isVolume) {
          updateVolumeControl(
            'debugView',
            cycleVolumeDebugView(volumeControls.debugView, delta),
          );
        } else {
          updatePlanarControl(
            'debugView',
            cyclePlanarDebugView(planarControls.debugView, delta),
          );
        }
        return;
      }

      if (!meta && isVolume && (event.key === 'x' || event.key === 'X')) {
        event.preventDefault();
        updateVolumeControl(
          'sliceAxis',
          cycleVolumeSliceAxis(volumeControls.sliceAxis, event.shiftKey ? -1 : 1),
        );
        return;
      }

      if (!meta && isVolume && (event.key === '[' || event.key === ']')) {
        event.preventDefault();
        updateVolumeControl(
          'slicePosition',
          nudgeSlicePosition(volumeControls.slicePosition, event.key === ']' ? 1 : -1),
        );
        return;
      }

      if (!meta && isVolume && !busyAny) {
        if (event.key === '1') {
          event.preventDefault();
          void volumeWorkspace.actions.changeQuality('safe');
        } else if (event.key === '2') {
          event.preventDefault();
          void volumeWorkspace.actions.changeQuality('balanced');
        } else if (event.key === '3') {
          event.preventDefault();
          void volumeWorkspace.actions.changeQuality('reference');
        } else if (event.key === '4') {
          event.preventDefault();
          void volumeWorkspace.actions.changeQuality('high');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    busyAny,
    commandPaletteOpen,
    dismissOnboarding,
    exitPresentation,
    helpOpen,
    isVolume,
    liquidActive,
    prefs.profilerDrawerOpen,
    presentationActive,
    planarControls.debugView,
    toggleAudienceMode,
    togglePause,
    toggleProfilerDrawer,
    updatePlanarControl,
    updateVolumeControl,
    volumeControls.debugView,
    volumeControls.sliceAxis,
    volumeControls.slicePosition,
    volumeWorkspace.actions,
    volumeWorkspace.history,
  ]);

  const paused = isVolume ? volumeControls.paused : planarControls.paused;

  const setDensity = useCallback((density: WorkbenchDensity) => {
    setPrefs((current) => ({ ...current, density }));
  }, []);

  const toggleDensity = useCallback(() => {
    setPrefs((current) => ({
      ...current,
      density: current.density === 'compact' ? 'comfortable' : 'compact',
    }));
  }, []);

  const setDebugLegendVisible = useCallback((visible: boolean) => {
    setPrefs((current) => ({ ...current, debugLegendVisible: visible }));
  }, []);

  return {
    expertMode: prefs.expertMode,
    audienceMode: prefs.audienceMode,
    profilerDrawerOpen: prefs.profilerDrawerOpen,
    onboardingDismissed: prefs.onboardingDismissed,
    density: prefs.density,
    debugLegendVisible: prefs.debugLegendVisible,
    presentationActive,
    viewportVolumeControls,
    setDensity,
    toggleDensity,
    setDebugLegendVisible,
    dismissOnboarding,
    replayOnboarding,
    commandPaletteOpen,
    helpOpen,
    openHelp,
    closeHelp,
    setCommandPaletteOpen,
    commandPaletteCommands,
    toggleAudienceMode,
    toggleProfilerDrawer,
    setProfilerDrawerOpen,
    togglePause,
    togglePresentation,
    enterPresentation,
    exitPresentation,
    paused,
    backend,
    selectWorkshop,
  };
}
