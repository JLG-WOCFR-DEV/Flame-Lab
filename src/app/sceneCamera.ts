import type { CameraPose } from '../core/FlameCore.ts';

interface CameraSource {
  controls: {
    enabled?: boolean;
    addEventListener(type: 'start' | 'end' | 'change', listener: () => void): void;
    removeEventListener(type: 'start' | 'end' | 'change', listener: () => void): void;
  };
  getCameraPose(): CameraPose;
}

/** OrbitControls round-trips through spherical coordinates on update(). */
export function cameraPosesEqual(a: CameraPose, b: CameraPose): boolean {
  const close = (x: number, y: number) => Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x), Math.abs(y));
  return close(a.fov, b.fov) && a.position.every((v, i) => close(v, b.position[i]))
    && a.target.every((v, i) => close(v, b.target[i]));
}

/**
 * C123: drop the damping inertia of an orbit before imposing a pose, so an
 * undone camera move does not keep drifting for the next frames.
 */
export function stopCameraInertia(controls?: { enableDamping?: boolean; update?: () => unknown }) {
  if (!controls?.enableDamping || !controls.update) return;
  controls.enableDamping = false;
  try { controls.update(); }
  finally { controls.enableDamping = true; }
}

/** Orbit end + damping settle. No metrics/frame subscription or GPU reads. */
export function watchSceneCamera(core: CameraSource, commit: (pose: CameraPose) => void, canvas?: HTMLCanvasElement) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let gesturing = false;
  let dirty = false;
  let tracking = false;
  const cancel = () => { clearTimeout(timer); timer = undefined; };
  const take = () => {
    cancel();
    if (!dirty) return;
    dirty = false;
    tracking = false;
    gesturing = false;
    return core.getCameraPose();
  };
  const flush = () => {
    const pose = take();
    if (pose) commit(pose);
  };
  const schedule = () => { cancel(); if (!gesturing && dirty) timer = setTimeout(flush, 500); };
  const start = () => { tracking = true; gesturing = true; cancel(); };
  // Projection/rebuild updates and numeric drift are not logical UI edits.
  const change = () => { if (tracking) { dirty = true; schedule(); } };
  const end = () => {
    if (!tracking) return;
    gesturing = false;
    // A click without an orbit must not arm a later projection/resize update.
    if (!dirty) tracking = false;
    schedule();
  };
  // Arrows orbit and +/−/= zoom the camera from the keyboard (useToolInput): both are camera edits.
  const cameraKey = (key: string) => key.startsWith('Arrow') || key === '+' || key === '=' || key === '-' || key === '−';
  const key = (event: KeyboardEvent) => {
    if (core.controls.enabled === false || !cameraKey(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    tracking = true;
    dirty = true;
    schedule();
  };
  core.controls.addEventListener('start', start);
  core.controls.addEventListener('change', change);
  core.controls.addEventListener('end', end);
  canvas?.addEventListener('keydown', key);
  return {
    flush, take, peek: () => dirty ? core.getCameraPose() : undefined,
    cancel: () => { cancel(); dirty = false; tracking = false; gesturing = false; },
    dispose: () => {
      cancel();
      core.controls.removeEventListener('start', start);
      core.controls.removeEventListener('change', change);
      core.controls.removeEventListener('end', end);
      canvas?.removeEventListener('keydown', key);
    },
  };
}
