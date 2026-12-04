import type { SceneDocument } from '../core/persistence/index.ts';
import { DEFAULT_DOMAIN_STEPS } from '../core/sim/gridSpec.ts';

/**
 * C123: undo/redo of the authored scene settings, per save slot (recipe or
 * decor), in memory for the loaded studio. It records document edits only:
 * the simulation (fire put out, water poured, live paddle pose) is never undone.
 */
export const HISTORY_LIMIT = 100;
/** Presses of the same key closer than this stay in one keyboard gesture. */
export const HISTORY_KEY_GROUP_MS = 500;
/** A pointer gesture with no edit for this long has lost its release (capture, window or tab change). */
export const HISTORY_POINTER_STALE_MS = 1500;

type Section = 'combustion' | 'flow' | 'render';
type Path = readonly [string] | readonly [Section, string];
export type HistoryDirection = 'undo' | 'redo';
export type HistoryStep = {
  label: string; group: string; before: SceneDocument; after: SceneDocument;
  gesture: number; sealed: boolean;
};
export type HistoryMove = { key: string; direction: HistoryDirection; step: HistoryStep; document: SceneDocument };
export type HistoryView = { canUndo: boolean; canRedo: boolean; undoLabel: string; redoLabel: string };

const SECTIONS = new Set<string>(['combustion', 'flow', 'render']);
/** Identity, tool selection and the live paddle pose are not settings. */
const UNTRACKED = new Set<string>(['version', 'preset', 'selectedTool', 'paddleEquipped', 'paddleSettings']);
const EMPTY: HistoryView = Object.freeze({ canUndo: false, canRedo: false, undoLabel: '', redoLabel: '' });

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const fields = (document: SceneDocument) => document as unknown as Record<string, unknown>;

function read(document: SceneDocument, path: Path): unknown {
  const value = fields(document)[path[0]];
  return path.length === 1 ? value : (value as Record<string, unknown> | undefined)?.[path[1]];
}

function write(document: SceneDocument, path: Path, value: unknown): SceneDocument {
  const next = { ...fields(document) };
  if (path.length === 1) {
    if (value === undefined) Reflect.deleteProperty(next, path[0]);
    else next[path[0]] = value;
  } else {
    const section = { ...(next[path[0]] as Record<string, unknown>) };
    if (value === undefined) Reflect.deleteProperty(section, path[1]);
    else section[path[1]] = value;
    next[path[0]] = section;
  }
  return next as unknown as SceneDocument;
}

/** Settings that differ between two documents of the same slot. */
export function changedSettings(a: SceneDocument, b: SceneDocument): Path[] {
  const paths: Path[] = [];
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (UNTRACKED.has(key)) continue;
    const x = fields(a)[key], y = fields(b)[key];
    if (SECTIONS.has(key)) {
      const left = (x ?? {}) as Record<string, unknown>, right = (y ?? {}) as Record<string, unknown>;
      for (const name of new Set([...Object.keys(left), ...Object.keys(right)])) {
        if (!same(left[name], right[name])) paths.push([key as Section, name]);
      }
    } else if (!same(x, y)) paths.push([key]);
  }
  return paths;
}

/** Grid, domain and authored positions go through the cancellable rebuild path. */
export function settingsNeedRebuild(a: SceneDocument, b: SceneDocument): boolean {
  return a.tier !== b.tier || (a.domainScale ?? 1) !== (b.domainScale ?? 1)
    || !same(a.domainSteps ?? DEFAULT_DOMAIN_STEPS, b.domainSteps ?? DEFAULT_DOMAIN_STEPS)
    || !same(a.emitters, b.emitters) || !same(a.obstacles, b.obstacles);
}

export function createSceneHistory({ limit = HISTORY_LIMIT, keyGroupMs = HISTORY_KEY_GROUP_MS, pointerStaleMs = HISTORY_POINTER_STALE_MS, now = () => performance.now() } = {}) {
  // `revision` is the save revision the pile describes (C84 slot token).
  const stacks = new Map<string, { undo: HistoryStep[]; redo: HistoryStep[]; revision: string }>();
  const listeners = new Set<(view: HistoryView) => void>();
  let focused = '';
  let gesture = 0;
  // The input that opened the current gesture; only its own end closes it.
  let owner: { pointer: number } | { key: string } | null = null;
  let lastKeyAt = -Infinity;
  let lastPointerAt = -Infinity;
  // A drag whose release never reached the page (lost capture, another window) must not
  // absorb later gestures: without an edit for `pointerStaleMs`, it is closed.
  const dropStalePointer = () => {
    if (owner && 'pointer' in owner && now() - lastPointerAt >= pointerStaleMs) {
      gesture += 1;
      owner = null;
    }
  };
  const view = (): HistoryView => {
    const stack = stacks.get(focused);
    if (!stack) return EMPTY;
    const undo = stack.undo.at(-1), redo = stack.redo.at(-1);
    return { canUndo: Boolean(undo), canRedo: Boolean(redo), undoLabel: undo?.label ?? '', redoLabel: redo?.label ?? '' };
  };
  const size = (key: string) => {
    const stack = stacks.get(key);
    return stack ? stack.undo.length + stack.redo.length : 0;
  };
  let shown = EMPTY;
  const emit = () => {
    const next = view();
    if (same(next, shown)) return;
    shown = next;
    for (const listener of listeners) listener(next);
  };
  const invalidate = (key: string) => {
    const had = size(key) > 0;
    stacks.delete(key);
    emit();
    return had;
  };

  return {
    view,
    subscribe(listener: (view: HistoryView) => void) {
      listeners.add(listener);
      listener(view());
      return () => { listeners.delete(listener); };
    },
    /** The slot shown by the studio; the buttons describe its history. */
    focus(key: string) {
      focused = key;
      emit();
    },
    size,
    keys: () => [...stacks.keys()],
    /** A discrete activation (a click on a setting): the next edit opens a step. */
    endGesture() {
      gesture += 1;
      owner = null;
    },
    /**
     * A press on a setting opens a pointer gesture (slider or arrow drag). A press
     * elsewhere (scene, second finger) or of another pointer during a drag is foreign.
     */
    pointerStart(pointer: number, onSetting: boolean) {
      dropStalePointer();
      // A new press of the same pointer also recovers from a release the page missed.
      if (!onSetting || (owner && 'pointer' in owner && owner.pointer !== pointer)) return;
      gesture += 1;
      owner = { pointer };
      lastPointerAt = now();
    },
    /** Only the release of the pointer that opened the drag closes it. */
    pointerEnd(pointer: number) {
      if (!owner || !('pointer' in owner) || owner.pointer !== pointer) return;
      gesture += 1;
      owner = null;
    },
    /** A click on a setting is a new step, except the click ending a drag on it. */
    click(onSetting: boolean) {
      if (!onSetting || (owner && 'pointer' in owner)) return;
      gesture += 1;
      owner = null;
    },
    /**
     * Key presses: repeats of a held key, or presses of the same key closer than
     * `keyGroupMs`, stay in the gesture; any other key press opens a new one.
     * Keys pressed during a pointer drag belong to it.
     */
    keyGesture(key: string, repeat: boolean) {
      dropStalePointer();
      if (owner && 'pointer' in owner) return;
      const at = now();
      if (!repeat && (!owner || owner.key !== key || at - lastKeyAt >= keyGroupMs)) gesture += 1;
      owner = { key };
      lastKeyAt = at;
    },
    /**
     * Continuous edits of one setting in one gesture form one step; a discrete
     * edit (button, preset, list, box, grid, camera) is always its own step.
     */
    record(key: string, before: SceneDocument, after: SceneDocument, label: string, { group = label, discrete = false, revision = '' } = {}) {
      let stack = stacks.get(key);
      if (stack) stack.revision = revision;
      if (!changedSettings(before, after).length) return;
      if (owner && 'pointer' in owner) lastPointerAt = now();
      if (!stack) stacks.set(key, stack = { undo: [], redo: [], revision });
      const top = stack.undo.at(-1);
      stack.redo.length = 0;
      if (!discrete && top && !top.sealed && top.gesture === gesture && top.group === group
        && !changedSettings(top.after, before).length) {
        top.after = after;
        if (!changedSettings(top.before, top.after).length) stack.undo.pop();
      } else {
        stack.undo.push({ label, group, before, after, gesture, sealed: discrete });
        if (stack.undo.length > limit) stack.undo.splice(0, stack.undo.length - limit);
      }
      emit();
    },
    /** This tab saved the slot again without an undoable change (tool selection, live paddle). */
    retoken(key: string, revision: string) {
      const stack = stacks.get(key);
      if (stack) stack.revision = revision;
    },
    /**
     * Drop the pile when the slot revision is not the one it was built on (another
     * tab saved, even the same values). Returns true when a pile was dropped.
     */
    validate(key: string, revision: string) {
      const stack = stacks.get(key);
      return Boolean(stack) && stack!.revision !== revision && invalidate(key);
    },
    /**
     * The document to apply for one step, or 'stale' when the shown document
     * no longer carries what the step recorded (it changed outside history).
     */
    prepare(key: string, direction: HistoryDirection, current: SceneDocument): HistoryMove | 'stale' | null {
      const stack = stacks.get(key);
      const step = direction === 'undo' ? stack?.undo.at(-1) : stack?.redo.at(-1);
      if (!step) return null;
      const [from, to] = direction === 'undo' ? [step.after, step.before] : [step.before, step.after];
      const paths = changedSettings(step.before, step.after);
      if (paths.some((path) => !same(read(current, path), read(from, path)))) return 'stale';
      let document = current;
      for (const path of paths) document = write(document, path, read(to, path));
      return { key, direction, step, document };
    },
    /** Confirm a move once applied (its save already set the revision). An invalidated or superseded step is ignored. */
    commit(move: HistoryMove, revision?: string) {
      const stack = stacks.get(move.key);
      const [source, target] = move.direction === 'undo' ? [stack?.undo, stack?.redo] : [stack?.redo, stack?.undo];
      if (!stack || !source || !target || source.at(-1) !== move.step) return false;
      source.pop();
      target.push(move.step);
      move.step.sealed = true;
      const below = stack.undo.at(-1);
      if (below) below.sealed = true;
      if (revision !== undefined) stack.revision = revision;
      emit();
      return true;
    },
    /** Another tab saved this slot, or the document changed outside history. */
    invalidate,
    clear() {
      stacks.clear();
      emit();
    },
  };
}
export type SceneHistory = ReturnType<typeof createSceneHistory>;
