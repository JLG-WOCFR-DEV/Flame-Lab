import {
  AUTOSAVE_KEY, MAX_SCENE_JSON_LENGTH, loadAutosave, parseSceneDocument, serializeSceneDocument, validateSceneDocument,
  type SceneDocument, type SceneStorage,
} from '../core/persistence/index.ts';
import { PRESETS, type PresetId } from '../core/presets.ts';
import { STUDIO_SCENES, ownsAutosave, type StudioScene } from './scenes/catalogue.ts';

const prefix = 'flame-studio:scene:v1:';
const legacyCopyKey = (preset: PresetId) => `flame-studio:palette:scene:v1:${preset}`;
const slotKey = (preset: PresetId, scene?: StudioScene | null) =>
  prefix + (scene ? `scene:${scene.id}` : `preset:${preset}`);

const unreadable = 'Lecture de la sauvegarde locale impossible : stockage indisponible.';
const corrupt = 'Sauvegarde locale corrompue.';
const sessionOnly = 'Sauvegarde locale impossible. Réglages gardés pour cet onglet.';
const conflict = 'La sauvegarde a changé dans un autre onglet. Scène rechargée.';

type Revision = { time: number; tab: string };
type Saved = { document: SceneDocument; revision: Revision | null; legacy: string };
type Slot = { saved: Saved | null; message: string };
type Draft = { document: SceneDocument; origin: Saved | null };
type OpenSlot = { loaded: Saved | null; latest: Saved | null; draft?: Draft };
type SaveResult = { status: 'saved' | 'session'; message: string } |
  { status: 'conflict'; message: string; document: SceneDocument | null };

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

function parseSlot(json: string, preset: PresetId): Saved {
  if (json.length > MAX_SCENE_JSON_LENGTH + 160) throw new Error(corrupt);
  const entry = JSON.parse(json);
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
  const json = storage.getItem(slotKey(preset, scene));
  if (json === null) return { saved: null, message: '' };
  try { return { saved: parseSlot(json, preset), message: '' }; }
  catch { return { saved: null, message: corrupt }; }
}

function readSlot(storage: SceneStorage, preset: PresetId, scene?: StudioScene | null, entryState?: unknown): Slot {
  const current = readCanonical(storage, preset, scene);
  if (current.saved) return current;
  const legacy = loadAutosave(storage);
  if (legacy.ok && legacy.value?.preset === preset && (!scene || ownsAutosave(entryState, scene, legacy.value))) {
    return { saved: legacyDocument(legacy.value, AUTOSAVE_KEY), message: '' };
  }
  if (!scene) {
    const key = legacyCopyKey(preset);
    const json = storage.getItem(key);
    if (json !== null) {
      try {
        const document = parseSceneDocument(json);
        if (document.preset === preset) return { saved: legacyDocument(document, key), message: '' };
      } catch { /* A malformed C84 copy cannot hide a usable v1 autosave. */ }
      return { saved: null, message: current.message || corrupt };
    }
  }
  return { saved: null, message: current.message || (!legacy.ok ? legacy.message : '') };
}

/** One instance per open studio. Legacy entries are projected on read until an authored edit. */
export function createSceneSaves(storage?: SceneStorage, entryState?: unknown) {
  const local = () => storage ?? globalThis.localStorage;
  const opened = new Map<string, OpenSlot>();
  let lastTime = 0;
  let tab: string | undefined;

  const read = (preset: PresetId, scene?: StudioScene | null) => {
    try { return readSlot(local(), preset, scene, entryState); }
    catch { return { saved: null, message: unreadable }; }
  };
  const observe = (state: OpenSlot, saved: Saved | null) => {
    state.latest = saved;
    if (state.draft && newer(saved, state.draft.origin)) state.draft = undefined;
  };
  const remember = (key: string, { saved, message }: Slot) => {
    const state = opened.get(key) ?? { loaded: null, latest: null };
    observe(state, saved);
    state.loaded = state.latest;
    opened.set(key, state);
    return { document: state.draft?.document ?? saved?.document ?? null, message: state.draft ? sessionOnly : message };
  };

  return {
    open(preset: PresetId, scene?: StudioScene | null) {
      const recipe = scene?.preset ?? preset;
      return remember(slotKey(recipe, scene), read(recipe, scene));
    },
    openLatest() {
      try {
        const store = local();
        let latest: Saved | null = null;
        let message = '';
        for (const { id } of PRESETS) {
          const slot = readCanonical(store, id);
          if (slot.saved?.revision && (!latest?.revision || compare(slot.saved.revision, latest.revision) > 0)) latest = slot.saved;
          message ||= slot.message;
        }
        if (latest) return remember(slotKey(latest.document.preset), { saved: latest, message: '' });
        const legacy = loadAutosave(store);
        const preset = legacy.ok ? legacy.value?.preset ?? 'bois' : 'bois';
        const slot = readSlot(store, preset);
        return remember(slotKey(preset), { ...slot, message: slot.saved ? '' : slot.message || message });
      } catch {
        return remember(slotKey('bois'), { saved: null, message: unreadable });
      }
    },
    onStorage(event: StorageEvent) {
      try { if (event.storageArea !== local()) return; }
      catch { return; }
      for (const [key, state] of opened) {
        const scene = STUDIO_SCENES.find((scene) => key === slotKey(scene.preset, scene));
        const preset = scene?.preset ?? PRESETS.find(({ id }) => key === slotKey(id))?.id;
        if (preset && (event.key === null || event.key === key || event.key === AUTOSAVE_KEY || event.key === legacyCopyKey(preset))) {
          observe(state, read(preset, scene).saved);
        }
      }
    },
    save(next: SceneDocument, scene?: StudioScene | null): SaveResult {
      const document = validateSceneDocument(next);
      const preset = document.preset;
      if (scene && scene.preset !== preset) throw new Error('La recette du document ne correspond pas au décor.');

      const key = slotKey(preset, scene);
      const current = read(preset, scene);
      const state = opened.get(key) ?? { loaded: null, latest: null };
      observe(state, current.saved);
      opened.set(key, state);
      if (current.message !== unreadable && !sameRevision(state.loaded, state.latest)) {
        state.loaded = state.latest;
        return { status: 'conflict', message: conflict, document: state.draft?.document ?? state.latest?.document ?? null };
      }
      try {
        if (current.message === unreadable) throw new Error(unreadable);
        tab ??= Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
        lastTime = Math.max(Date.now(), lastTime + 1, (state.latest?.revision?.time ?? 0) + 1);
        if (!Number.isSafeInteger(lastTime)) throw new Error(corrupt);
        const revision = { time: lastTime, tab };
        local().setItem(key, JSON.stringify({ version: 1, revision, document }));
        state.loaded = state.latest = { revision, document, legacy: '' };
        state.draft = undefined;
        return { status: 'saved', message: '' };
      } catch {
        state.draft = { document, origin: state.draft?.origin ?? state.loaded };
        return { status: 'session', message: sessionOnly };
      }
    },
    clear() {
      opened.clear();
      let cleared = true;
      const keys = [AUTOSAVE_KEY, ...PRESETS.flatMap(({ id }) => [slotKey(id), legacyCopyKey(id)]),
        ...STUDIO_SCENES.map((scene) => slotKey(scene.preset, scene))];
      for (const key of keys) {
        try { local().removeItem(key); }
        catch { cleared = false; }
      }
      return cleared;
    },
  };
}
