import type { LiquidCommand } from './commands';
import type { LiquidScene } from './scene';
import type { LiquidSnapshot, LiquidVelocityAdvection } from './LiquidGpuSolver';

export interface LiquidBrowserTestApi {
  waitUntilReady(): Promise<void>;
  /** CPU settings only; this call performs no GPU readback. */
  getState(): {
    scene: LiquidScene;
    paused: boolean;
    rate: number;
    radius: number;
    ignitionWatts: number;
    tool: 'water' | 'fuel' | 'ignite';
    zoom: number;
    simulationSpeed: number;
    ready: boolean;
    displayMode: 'visual' | 'diagnostic';
    velocityAdvection: LiquidVelocityAdvection;
  };
  setHeldCommands(commands: readonly LiquidCommand[]): void;
  pause(paused: boolean): void;
  /** Submit one isolated substep while paused. Commands apply only to this step.
   * Resolves on GPU submission, not GPU completion or numerical acceptance.
   * No readback; diagnostic() verifies acceptance at explicit checkpoints. */
  step(commands?: readonly LiquidCommand[]): Promise<void>;
  /** Reject a queued step. Already submitted GPU work cannot be cancelled. */
  cancelStep(): void;
  reset(): void;
  /** Paused launch setting; resets GPU state and cancels queued commands.
   * Wait for readiness and check an explicit snapshot before a campaign. */
  setVelocityAdvection(mode: LiquidVelocityAdvection): void;
  /** Explicit, user or test-triggered GPU readback. */
  diagnostic(): Promise<LiquidSnapshot | null>;
}

declare global {
  interface Window {
    __FLAME_LAB_LIQUID_TEST_API__?: LiquidBrowserTestApi;
  }
}
