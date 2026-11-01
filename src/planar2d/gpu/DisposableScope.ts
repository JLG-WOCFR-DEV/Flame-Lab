export type Disposer = () => void;

/**
 * LIFO lifecycle scope safe for asynchronous initialization.
 * A disposer added after closure is executed immediately, preventing late GPU
 * resources from leaking during React StrictMode mount/unmount races.
 */
export class DisposableScope {
  private closed = false;
  private readonly disposers: Disposer[] = [];

  get isDisposed(): boolean {
    return this.closed;
  }

  add(disposer: Disposer): void {
    if (this.closed) {
      this.run(disposer);
      return;
    }
    this.disposers.push(disposer);
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    for (let index = this.disposers.length - 1; index >= 0; index -= 1) {
      const disposer = this.disposers[index];
      if (disposer) this.run(disposer);
    }
    this.disposers.length = 0;
  }

  private run(disposer: Disposer): void {
    try {
      disposer();
    } catch {
      // Best-effort teardown: one stale Three.js resource must not prevent the
      // rest of the GPU ownership graph from being released.
    }
  }
}
