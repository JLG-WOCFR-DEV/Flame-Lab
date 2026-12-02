import {
  AUTOSAVE_KEY, MAX_SCENE_JSON_LENGTH, loadAutosave, parseSceneDocument, serializeSceneDocument, validateSceneDocument,
  type SceneDocument, type SceneStorage,
} from '../core/persistence/index.ts';
import { duplicateObjectPath } from '../core/persistence/sceneJson.ts';
import { PRESETS, type PresetId } from '../core/presets.ts';
import { STUDIO_SCENES, ownsAutosave, type StudioScene } from './scenes/catalogue.ts';

const prefix = 'flame-studio:scene:v1:';
const legacyCopyKey = (preset: PresetId) => `flame-studio:palette:scene:v1:${preset}`;
/** One save slot per recipe or catalogue decor (C84); also the undo history key (C123). */
export const sceneSlotKey = (preset: PresetId, scene?: Pick<StudioScene, 'id'> | null) =>
  prefix + (scene ? `scene:${scene.id}` : `preset:${preset}`);

const unreadable = 'Lecture de la sauvegarde locale impossible : stockage indisponible.';
const corrupt = 'Sauvegarde locale corrompue.';
const sessionOnly = 'Sauvegarde locale impossible. Réglages gardés pour cet onglet.';
const readOnly = 'Sauvegarde locale de version plus récente en lecture seule.';
const oversized = 'Sauvegarde locale trop volumineuse, conservée en lecture seule.';
export const MAX_STUDIO_SLOT_LENGTH = MAX_SCENE_JSON_LENGTH + 160;
const protectedDraft = 'Modifications gardées uniquement dans cet onglet.';
const draftReplaced = 'Une version plus récente a remplacé votre brouillon, récupérable dans cet onglet.';

type Revision = { time: number; tab: string };
type Saved = { document: SceneDocument; revision: Revision | null; legacy: string };
type Slot = { saved: Saved | null; message: string; readOnly?: string };
type Draft = { document: SceneDocument; origin: Slot };
type OpenSlot = { loaded?: Slot; latest: Slot; draft?: Draft; linked?: Draft; recovery?: SceneDocument };
export type SceneSaveView = {
  key: string; slot: Slot; document: SceneDocument | null; message: string;
  linked: boolean; recoverableDraft?: SceneDocument;
};

/** C123: identity of the save a view shows (revision, legacy record or read-only envelope). */
export function slotRevision(view: { slot: Slot }): string {
  const { saved } = view.slot;
  if (view.slot.readOnly) return `${view.slot.message === oversized ? 'slot-size' : 'future'}:${view.slot.readOnly}`;
  if (!saved) return 'empty';
  return saved.revision ? `${saved.revision.time}:${saved.revision.tab}` : `legacy:${saved.legacy}`;
}

function sameSlot(a: Slot | undefined, b: Slot): boolean {
  return a?.readOnly === b.readOnly && sameRevision(a?.saved ?? null, b.saved);
}

function compare(a: Revision, b: Revision): number {
  return a.time - b.time || (a.tab < b.tab ? -1 : a.tab > b.tab ? 1 : 0);
}

function sameRevision(a: Saved | null, b: Saved | null): boolean {
  if (!a || !b) return a === b;
  if (a.revision && b.revision) return compare(a.revision, b.revision) === 0;
  return !a.revision && !b.revision && a.legacy === b.legacy;
}

function newer(saved: Saved | null, origin: Saved | null): boolean {
  if (!saved) return false;
  if (saved.revision && origin?.revision) return compare(saved.revision, origin.revision) > 0;
  if (origin?.revision) return false;
  return !sameRevision(saved, origin);
}

function parseSlot(entry: ReturnType<typeof JSON.parse>, preset: PresetId): Saved {
  if (!entry || entry.version !== 1 || Object.keys(entry).length !== 3
    || !entry.revision || Object.keys(entry.revision).length !== 2
    || !Number.isSafeInteger(entry.revision.time) || entry.revision.time <= 0
    || typeof entry.revision.tab !== 'string' || !/^[0-9a-f]{32}$/.test(entry.revision.tab)) {
    throw new Error(corrupt);
  }
  const document = parseSceneDocument(JSON.stringify(entry.document));
  if (document.preset !== preset) throw new Error(corrupt);
  return { document, revision: entry.revision, legacy: '' };
}

function legacyDocument(document: SceneDocument, key: string): Saved {
  return { document, revision: null, legacy: key + serializeSceneDocument(document) };
}

function readCanonical(storage: SceneStorage, preset: PresetId, scene?: StudioScene | null): Slot {
  const json = storage.getItem(sceneSlotKey(preset, scene));
  if (json === null) return { saved: null, message: '' };
  if (json.length > MAX_STUDIO_SLOT_LENGTH) return { saved: null, message: oversized, readOnly: json };
  try {
    const duplicate = duplicateObjectPath(json);
    const entry = JSON.parse(json);
    if (Number.isInteger(entry?.version) && entry.version > 1) return { saved: null, message: readOnly, readOnly: json };
    if (duplicate !== undefined) throw new Error(corrupt);
    return { saved: parseSlot(entry, preset), message: '' };
  } catch { return { saved: null, message: corrupt }; }
}

function readSlot(storage: SceneStorage, preset: PresetId, scene?: StudioScene | null, entryState?: unknown): Slot {
  const current = readCanonical(storage, preset, scene);
  if (current.saved) return current;
  const legacy = loadAutosave(storage);
  if (legacy.ok && legacy.value?.preset === preset && (!scene || ownsAutosave(entryState, scene, legacy.value))) {
    return { ...current, saved: legacyDocument(legacy.value, AUTOSAVE_KEY), message: current.readOnly ? current.message : '' };
  }
  if (!scene) {
    const key = legacyCopyKey(preset);
    const json = storage.getItem(key);
    if (json !== null) {
      try {
        const document = parseSceneDocument(json);
        if (document.preset === preset) return { ...current, saved: legacyDocument(document, key), message: current.readOnly ? current.message : '' };
      } catch { /* A malformed C84 copy cannot hide a usable v1 autosave. */ }
      return { ...current, message: current.message || corrupt };
    }
  }
  return { ...current, message: current.message || (!legacy.ok ? legacy.message : '') };
}

/** One instance per open studio. Legacy entries are projected on read until an authored edit. */
export function createSceneSaves(storage?: SceneStorage, entryState?: unknown) {
  const local = () => storage ?? globalThis.localStorage;
  const opened = new Map<string, OpenSlot>();
  let lastTime = 0;
  let tab: string | undefined;

  const read = (preset: PresetId, scene?: StudioScene | null): Slot => {
    try { return readSlot(local(), preset, scene, entryState); }
    catch { return { saved: null, message: unreadable }; }
  };
  const observe = (key: string, slot: Slot) => {
    const state = opened.get(key) ?? { latest: slot };
    // Observing storage never acknowledges that its document has been applied.
    if (slot.message !== unreadable) {
      state.latest = slot;
      if (state.linked && !sameSlot(state.linked.origin, slot)) state.linked = undefined;
      if (state.draft && newer(slot.saved, state.draft.origin.saved)) {
        // A draft is always newer than an earlier recovered one: keep the latest local edit.
        state.recovery = state.draft.document;
        state.draft = undefined;
      }
    }
    opened.set(key, state);
    return state;
  };
  const viewOf = (key: string, state: OpenSlot, message = state.latest.message): SceneSaveView => ({
    key, slot: state.latest,
    document: state.draft?.document ?? state.linked?.document ?? state.latest.saved?.document ?? null,
    message: [state.latest.readOnly ? state.latest.message : state.draft ? sessionOnly : message, state.latest.readOnly && state.draft && protectedDraft, state.recovery && draftReplaced].filter(Boolean).join(' '),
    linked: !state.draft && Boolean(state.linked),
    recoverableDraft: state.recovery,
  });
  const inspect = (preset: PresetId, scene?: StudioScene | null, linked?: SceneDocument) => {
    const key = sceneSlotKey(preset, scene);
    const slot = read(preset, scene);
    const state = observe(key, slot);
    if (linked) state.linked = { document: linked, origin: state.latest };
    return viewOf(key, state, slot.message);
  };

  return {
    inspect,
    inspectLatest() {
      try {
        const store = local();
        let latest: Slot | undefined;
        let message = '';
        for (const { id } of PRESETS) {
          const slot = readCanonical(store, id);
          if (slot.saved?.revision && (!latest?.saved?.revision || compare(slot.saved.revision, latest.saved.revision) > 0)) latest = slot;
          message ||= slot.message;
        }
        if (latest?.saved) {
          const key = sceneSlotKey(latest.saved.document.preset);
          return viewOf(key, observe(key, latest));
        }
        const legacy = loadAutosave(store);
        const preset = legacy.ok ? legacy.value?.preset ?? 'bois' : 'bois';
        const slot = inspect(preset);
        return { ...slot, message: slot.message || (!slot.document ? message : '') };
      } catch {
        const key = sceneSlotKey('bois'), slot = { saved: null, message: unreadable };
        return viewOf(key, observe(key, slot));
      }
    },
    accept(view: SceneSaveView) {
      const state = opened.get(view.key);
      if (state) state.loaded = view.slot;
    },
    /** C123: latest revision observed for an opened slot, without reading storage. */
    observedRevision(key: string) {
      const state = opened.get(key);
      return state ? slotRevision({ slot: state.latest }) : undefined;
    },
    /** C123: no revision of this slot counts as loaded; the next save meets a conflict. */
    release(key: string) {
      const state = opened.get(key);
      if (state) state.loaded = undefined;
    },
    matchesLoaded(view: SceneSaveView) {
      return sameSlot(opened.get(view.key)?.loaded, view.slot);
    },
    onStorage(event: StorageEvent) {
      try { if (event.storageArea !== local()) return; }
      catch { return; }
      for (const key of opened.keys()) {
        const scene = STUDIO_SCENES.find((scene) => key === sceneSlotKey(scene.preset, scene));
        const preset = scene?.preset ?? PRESETS.find(({ id }) => key === sceneSlotKey(id))?.id;
        if (preset && (event.key === null || event.key === key || event.key === AUTOSAVE_KEY || event.key === legacyCopyKey(preset))) {
          observe(key, read(preset, scene));
        }
      }
    },
    save(next: SceneDocument, scene?: StudioScene | null, basis?: SceneSaveView, recover = false):
      { status: 'saved' | 'session' | 'conflict'; view: SceneSaveView } {
      const document = validateSceneDocument(next);
      const preset = document.preset;
      if (scene && scene.preset !== preset) throw new Error('La recette du document ne correspond pas au décor.');

      const key = sceneSlotKey(preset, scene);
      const current = read(preset, scene);
      const state = observe(key, current);
      if (basis && basis.key !== key) throw new Error('L’emplacement de base ne correspond pas au document.');
      if (current.message !== unreadable && !sameSlot(basis?.slot ?? state.loaded, current)) {
        return { status: 'conflict', view: viewOf(key, state) };
      }
      try {
        if (current.message === unreadable || current.readOnly) throw new Error(current.message);
        tab ??= Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
        lastTime = Math.max(Date.now(), lastTime + 1, (current.saved?.revision?.time ?? 0) + 1);
        if (!Number.isSafeInteger(lastTime)) throw new Error(corrupt);
        const revision = { time: lastTime, tab };
        local().setItem(key, JSON.stringify({ version: 1, revision, document }));
        state.latest = { saved: { revision, document, legacy: '' }, message: '' };
        state.draft = undefined;
        state.linked = undefined;
        if (recover) state.recovery = undefined;
        return { status: 'saved', view: viewOf(key, state) };
      } catch {
        state.draft = { document, origin: state.latest };
        if (recover) state.recovery = undefined;
        return { status: 'session', view: viewOf(key, state) };
      }
    },
    clear() {
      opened.clear();
      let cleared = true;
      const keys = [AUTOSAVE_KEY, ...PRESETS.flatMap(({ id }) => [sceneSlotKey(id), legacyCopyKey(id)]),
        ...STUDIO_SCENES.map((scene) => sceneSlotKey(scene.preset, scene))];
      for (const key of keys) {
        try { local().removeItem(key); }
        catch { cleared = false; }
      }
      return cleared;
    },
  };
}
