import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import type { FlameCore } from '../core/FlameCore.ts';
import { captureStill } from '../core/persistence/captureStill.ts';

export { captureStill };
export { captureSheet } from '../core/persistence/captureSheet.ts';

type PhotoEngine = FlameEngine & { renderer?: Pick<FlameCore['renderer'], 'getPixelRatio' | 'setPixelRatio'> };

/** Request the PNG snapshot synchronously, then restore the interactive canvas before yielding. */
export function captureStudioPhoto(canvas: HTMLCanvasElement, core: PhotoEngine) {
  const snapshot = () => {
    core.holdSdr?.(true);
    try { return captureStill({ canvas, renderFrame: () => core.renderFrame() }); }
    finally { core.holdSdr?.(false); }
  };
  const renderer = core.renderer;
  const edge = Math.max(canvas.width, canvas.height);
  if (core.renderProfile !== 'fluid' || !renderer || edge <= 0 || edge >= 1920) return snapshot();
  const ratio = renderer.getPixelRatio();
  try {
    renderer.setPixelRatio(ratio * 1920 / edge);
    return snapshot();
  } finally {
    renderer.setPixelRatio(ratio);
  }
}
