export type LiquidTool = 'water' | 'fuel' | 'ignite';
export interface LiquidCommand {
  pointerId: number;
  tool: LiquidTool;
  x: number;
  y: number;
  radius: number;
  litresPerSecond: number;
  ignitionWatts: number;
}
const finiteRange = (n: number, min: number, max: number): boolean => Number.isFinite(n) && n >= min && n <= max;

/** Held commands are sampled once per physics step. Events do not dose material.
 * Pointer coordinates/radius are metres; rates are L/s or W. No GPU ownership.
 * Paused events are rejected and never queued for resume.
 */
export class LiquidCommands {
  private readonly held = new Map<number, LiquidCommand>();
  private paused = false;
  readonly capacity = 32;
  set(command: LiquidCommand): boolean {
    if (this.paused) return false;
    if (!Number.isInteger(command.pointerId) || !['water', 'fuel', 'ignite'].includes(command.tool)
      || !finiteRange(command.x, 0, 10) || !finiteRange(command.y, 0, 10)
      || !finiteRange(command.radius, 0.005, 0.25) || !finiteRange(command.litresPerSecond, 0, 5)
      || !finiteRange(command.ignitionWatts, 0, 5000)) throw new Error('Commande liquide invalide.');
    if (!this.held.has(command.pointerId) && this.held.size >= this.capacity) return false;
    this.held.set(command.pointerId, { ...command,
      litresPerSecond: command.tool === 'ignite' ? 0 : command.litresPerSecond,
      ignitionWatts: command.tool === 'ignite' ? command.ignitionWatts : 0 });
    return true;
  }
  release(pointerId: number): void { this.held.delete(pointerId); }
  cancelAll(): void { this.held.clear(); }
  setPaused(paused: boolean): void { this.paused = paused; if (paused) this.cancelAll(); }
  snapshot(): LiquidCommand[] { return [...this.held.values()].map(command => ({ ...command })); }
}
