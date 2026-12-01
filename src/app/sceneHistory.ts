import type { SceneDocument } from '../core/persistence/index.ts';
import { DEFAULT_DOMAIN_STEPS } from '../core/sim/gridSpec.ts';

/**
 * C123: undo/redo of the authored scene settings, per save slot (recipe or
 * decor), in memory for the loaded studio. It records document edits only:
 * the simulation (fire put out, water poured, live paddle pose) is never undone.
 */
export const HISTORY_LIMIT = 100;
/** Edits of one setting closer than this form one step (slider, arrow drag). */
export const HISTORY_GROUP_MS = 1000;

type Section = 'combustion' | 'flow' | 'render';
type Path = readonly [string] | readonly [Section, string];
export type HistoryDirection = 'undo' | 'redo';
export type HistoryStep = {
  label: string; group: string; before: SceneDocument; after: SceneDocument;
  at: number; turn: number; sealed: boolean;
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

/** Grid and domain changes go through the cancellable rebuild path. */
export function settingsNeedRebuild(a: SceneDocument, b: SceneDocument): boolean {
  return a.tier !== b.tier || (a.domainScale ?? 1) !== (b.domainScale ?? 1)
    || !same(a.domainSteps ?? DEFAULT_DOMAIN_STEPS, b.domainSteps ?? DEFAULT_DOMAIN_STEPS);
}

export function createSceneHistory({ limit = HISTORY_LIMIT, groupMs = HISTORY_GROUP_MS, now = () => performance.now() } = {}) {
  const stacks = new Map<string, { undo: HistoryStep[]; redo: HistoryStep[] }>();
  const listeners = new Set<(view: HistoryView) => void>();
  let focused = '';
  let turn = 0;
  let turnOpen = false;
  // Edits made in the same task (a grouped change through several edit calls) form one step.
  const currentTurn = () => {
    if (!turnOpen) {
      turnOpen = true;
      turn += 1;
      queueMicrotask(() => { turnOpen = false; });
    }
    return turn;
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
    record(key: string, before: SceneDocument, after: SceneDocument, label: string, group = label) {
      if (!changedSettings(before, after).length) return;
      let stack = stacks.get(key);
      if (!stack) stacks.set(key, stack = { undo: [], redo: [] });
      const at = now(), current = currentTurn();
      const top = stack.undo.at(-1);
      stack.redo.length = 0;
      if (top && !top.sealed && !changedSettings(top.after, before).length
        && (top.turn === current || (top.group === group && at - top.at <= groupMs))) {
        if (top.group !== group) top.label = 'Plusieurs réglages';
        top.after = after;
        top.at = at;
        top.turn = current;
        if (!changedSettings(top.before, top.after).length) stack.undo.pop();
      } else {
        stack.undo.push({ label, group, before, after, at, turn: current, sealed: false });
        if (stack.undo.length > limit) stack.undo.splice(0, stack.undo.length - limit);
      }
      emit();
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
    /** Confirm a move once applied. An invalidated or superseded step is ignored. */
    commit(move: HistoryMove) {
      const stack = stacks.get(move.key);
      const [source, target] = move.direction === 'undo' ? [stack?.undo, stack?.redo] : [stack?.redo, stack?.undo];
      if (!stack || !source || !target || source.at(-1) !== move.step) return false;
      source.pop();
      target.push(move.step);
      move.step.sealed = true;
      const below = stack.undo.at(-1);
      if (below) below.sealed = true;
      if (stack.undo.length > limit) stack.undo.splice(0, stack.undo.length - limit);
      emit();
      return true;
    },
    /** Another tab saved this slot, or the document changed outside history. */
    invalidate(key: string) {
      const had = size(key) > 0;
      stacks.delete(key);
      emit();
      return had;
    },
    clear() {
      stacks.clear();
      emit();
    },
  };
}
export type SceneHistory = ReturnType<typeof createSceneHistory>;
