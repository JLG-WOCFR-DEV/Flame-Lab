import { Color } from 'three/webgpu';

/** PassNode r185 has no per-pass clear override. Scope the shared scene's
 * background and renderer clear colour only around the volume-only render. */
export function installVolumeBackgroundIsolation(pass: {
  scene: { background: unknown };
  updateBefore(frame: unknown): unknown;
}, enabled: () => boolean): void {
  const updateBefore = pass.updateBefore.bind(pass), savedColor = new Color();
  pass.updateBefore = (frame: unknown) => {
    if (!enabled()) return updateBefore(frame);
    const renderer = (frame as { renderer: {
      getClearColor(target: Color): Color; getClearAlpha(): number;
      setClearColor(color: Color | number, alpha: number): void;
    } }).renderer;
    const background = pass.scene.background, alpha = renderer.getClearAlpha();
    renderer.getClearColor(savedColor);
    pass.scene.background = null;
    renderer.setClearColor(0, 0);
    try { return updateBefore(frame); }
    finally { pass.scene.background = background; renderer.setClearColor(savedColor, alpha); }
  };
}
