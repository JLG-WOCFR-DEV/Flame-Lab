import type { SimpleControlId, SimplePatch } from './simpleControls.ts';

type Target = { applyOverrides(patch: SimplePatch): void };
type Pending = {
  target: Target;
  id: SimpleControlId;
  position: number;
  patch: SimplePatch;
  restore: () => void;
  applied: number | null;
  frame: number | null;
};

export function createSimpleControlPreview(
  request = (callback: () => void) => requestAnimationFrame(callback),
  cancelFrame = (frame: number) => cancelAnimationFrame(frame),
) {
  let pending: Pending | null = null;
  const discard = () => {
    const previous = pending;
    pending = null;
    if (previous?.frame != null) cancelFrame(previous.frame);
    return previous;
  };
  const cancel = (id?: SimpleControlId) => {
    if (!pending || (id !== undefined && pending.id !== id)) return;
    const previous = discard();
    if (previous?.applied != null) previous.restore();
  };
  const owns = (target: Target, id: SimpleControlId) => pending?.target === target && pending.id === id;
  return {
    input(target: Target, id: SimpleControlId, position: number, patch: SimplePatch, restore: () => void) {
      if (!owns(target, id)) cancel();
      const draft = pending ??= { target, id, position, patch, restore, applied: null, frame: null };
      draft.position = position;
      draft.patch = patch;
      if (draft.frame !== null) return;
      draft.frame = request(() => {
        if (pending !== draft) return;
        draft.frame = null;
        if (draft.applied === draft.position) return;
        draft.target.applyOverrides(draft.patch);
        draft.applied = draft.position;
      });
    },
    commit(target: Target, id: SimpleControlId, position: number, patch: SimplePatch) {
      // Le navigateur peut émettre change après une annulation qui déplace le focus.
      if (!owns(target, id)) return false;
      if (discard()?.applied !== position) target.applyOverrides(patch);
      return true;
    },
    cancel,
    discard,
  };
}
