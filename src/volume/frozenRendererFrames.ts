/** User-triggered captures on fresh Three frames, with the original loop leased. */
export type RendererFrameCallback = (timeMilliseconds: number, xrFrame?: unknown) => void;
export interface CaptureFrameRenderer {
  readonly initialized: boolean;
  getAnimationLoop(): RendererFrameCallback | null;
  setAnimationLoop(callback: RendererFrameCallback | null): void | Promise<void>;
}

export class FrozenRendererFrames {
  private originalLoop: RendererFrameCallback | null = null;
  private ownedLoop: RendererFrameCallback | null = null;
  private pending: { finish(error?: unknown): Promise<void> } | null = null;
  private frozen = false;
  private closed = false;

  private readonly renderer: CaptureFrameRenderer;
  private readonly unavailable: () => boolean;
  private readonly mayRestoreLoop: () => boolean;

  constructor(
    renderer: CaptureFrameRenderer,
    unavailable: () => boolean,
    mayRestoreLoop: () => boolean = () => true,
  ) {
    this.renderer = renderer;
    this.unavailable = unavailable;
    this.mayRestoreLoop = mayRestoreLoop;
  }

  async freeze(): Promise<void> {
    if (this.closed || this.frozen || !this.renderer.initialized || this.unavailable()) {
      throw new Error('Le renderer n’est pas disponible pour la capture.');
    }
    this.originalLoop = this.renderer.getAnimationLoop();
    this.frozen = true;
    await this.renderer.setAnimationLoop(null);
  }

  render(action: () => void, timeoutMs = 10_000): Promise<void> {
    if (!this.frozen || this.closed || this.pending || !this.renderer.initialized || this.unavailable()) {
      return Promise.reject(new Error('Une frame de capture n’est pas disponible.'));
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout>;
      const finish = async (error?: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          if (this.renderer.initialized && this.renderer.getAnimationLoop() === callback) {
            this.ownedLoop = null;
            await this.renderer.setAnimationLoop(null);
          }
        } catch (cleanupError) {
          error ??= cleanupError;
        }
        this.pending = null;
        if (error !== undefined) reject(error); else resolve();
      };
      const callback: RendererFrameCallback = () => {
        if (settled) return;
        try {
          if (this.unavailable()) throw new Error('Le runtime de capture est indisponible.');
          // Three updates all FRAME nodes before calling this public animation loop.
          action();
          void finish();
        } catch (error) {
          void finish(error);
        }
      };
      this.pending = { finish };
      this.ownedLoop = callback;
      timer = setTimeout(() => { void finish(new Error('Le tick de capture n’a pas répondu.')); }, timeoutMs);
      try {
        Promise.resolve(this.renderer.setAnimationLoop(callback)).catch(error => { void finish(error); });
      } catch (error) {
        void finish(error);
      }
    });
  }

  async cancelFrame(error: unknown): Promise<void> {
    await this.pending?.finish(error);
  }

  async release(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.cancelFrame(new Error('La capture a été interrompue.'));
    if (!this.frozen || !this.renderer.initialized || !this.mayRestoreLoop()) return;
    // Never overwrite a newer loop installed by an external renderer owner.
    if (this.renderer.getAnimationLoop() === this.ownedLoop) {
      await this.renderer.setAnimationLoop(this.originalLoop);
    }
  }
}
