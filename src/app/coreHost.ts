import type { FlameEngine, FlameCoreOptions } from '../core/engine/FlameEngine.ts';
import { validateSceneDocument } from '../core/persistence/sceneDocument.ts';
import { requestedDetailFlow, requestedDetailNoise, requestedFireLight, requestedHeatHaze, requestedPaper, requestedSmokeLook, requestedFlameSheets, requestedHdr, requestedLens, requestedWoodLook, requestedWaterJet } from '../core/engine/select.ts';
import { requestedStudioEngine, studioEngineForProfile } from './studioProfiles.ts';
import { hasScenePositions, preparePlacedRecipe } from './placedRecipe.ts';
import { DEFAULT_DOMAIN_STEPS } from '../core/sim/gridSpec.ts';

/** Select before creating either device. Non-default engines stay behind import(). */
export async function createStudioEngine(options: FlameCoreOptions, document?: import('../core/persistence/sceneDocument.ts').SceneDocument): Promise<FlameEngine> {
  options.signal?.throwIfAborted();
  if (document) document = validateSceneDocument(document);
  const positioned = document && hasScenePositions(document) ? document : undefined;
  const requested = positioned ? 'tsl' : studioEngineForProfile(requestedStudioEngine(options.preset ?? 'bois'), options.renderProfile);
  const preparedRecipe = options.preparedRecipe ?? (positioned ? await preparePlacedRecipe(positioned, options.signal) : undefined);
  const factory = requested === 'approx'
    ? (await import('../core/approx/ApproxFlameEngine.ts')).ApproxFlameEngine
    : requested === 'wasm'
      ? (await import('../core/wasm/WasmFlameEngine.ts')).WasmFlameEngine
      : (await import('../core/FlameCore.ts')).FlameCore;
  options.signal?.throwIfAborted();
  // C125: `?fireLight=point|field` compares the two lights of the fire without any interface.
  const fireLight = requestedFireLight(location.search);
  // C126: `?heatHaze=off|on`, likewise.
  const heatHaze = requestedHeatHaze(location.search);
  // C127: `?detailNoise=volume|lattice`, likewise.
  const detailNoise = requestedDetailNoise(location.search);
  // C167: `?detailFlow=off|on`, likewise.
  const detailFlow = requestedDetailFlow(location.search);
  const core: FlameEngine = await factory.create({ ...options, preparedRecipe,
    ...(positioned && { preset: positioned.preset, tier: positioned.tier, domainScale: positioned.domainScale, domainSteps: positioned.domainSteps,
      renderProfile: options.renderProfile === 'approx' ? 'balanced' : options.renderProfile }),
    ...(fireLight ? { fireLight } : {}), ...(heatHaze ? { heatHaze } : {}),
    ...(detailNoise ? { detailNoise } : {}), ...(detailFlow ? { detailFlow } : {}),
    // C170.3: `?jet=bec|arrosoir`, likewise.
    ...(requestedWaterJet(location.search) ? { waterJet: requestedWaterJet(location.search)! } : {}),
    // C187: `?bois=c171|c187`, likewise.
    ...(requestedWoodLook(location.search) ? { woodLook: requestedWoodLook(location.search)! } : {}),
    // C178: `?fumee=on|off`, likewise.
    ...(requestedSmokeLook(location.search) ? { smokeLook: requestedSmokeLook(location.search)! } : {}),
    ...(requestedFlameSheets(location.search) ? { flameSheets: requestedFlameSheets(location.search)! } : {}),
    // C244: the studio films through a lens, `?objectif=off` does not.
    lens: requestedLens(location.search),
    // `?hdr=on|off`, likewise.
    ...(requestedHdr(location.search) ? { hdr: requestedHdr(location.search)! } : {}),
    // F01: `?papier=on`, likewise.
    ...(requestedPaper(location.search) ? { paper: 'on' as const } : {}) });
  try {
    const buttons = core.controls.mouseButtons;
    core.controls.mouseButtons = { LEFT: null, RIGHT: buttons.LEFT, MIDDLE: buttons.RIGHT };
    if (document && (document.selectedTool === 'palette' || document.paddleEquipped) && core.configurePaddle) {
      const saved = document.paddleSettings;
      const pose = saved && { ...saved, center: saved.target, targetAngle: saved.angle };
      if (preparedRecipe && core.configurePlacedRecipe) core.configurePlacedRecipe(preparedRecipe, true, pose ?? null, document.domainScale ?? 1, document.domainSteps ?? DEFAULT_DOMAIN_STEPS);
      else core.configurePaddle(document.preset, document.tier, true, pose, document.domainScale, document.domainSteps);
      await core.warmup();
      options.signal?.throwIfAborted();
    }
    return core;
  } catch (error) {
    core.dispose();
    throw error;
  }
}

/** Serialise full GPU lifetimes, including cancelled async creation in StrictMode. */
export interface HostedCore {
  start(): void;
  stop(): void;
  warmup(): Promise<void>;
  dispose(): void;
}

let lifetimeTail: Promise<void> = Promise.resolve();

export function createCoreHost<C extends HostedCore>(
  create: (signal: AbortSignal) => Promise<C>,
  onReady: (core: C) => void,
  onError: (error: unknown) => void,
) {
  const abort = new AbortController();
  let core: C | null = null;
  let busy = false;
  let transition: Promise<void> = Promise.resolve();
  let release!: () => void;
  const released = new Promise<void>((resolve) => { release = resolve; });
  const settled = lifetimeTail.then(async () => {
    if (abort.signal.aborted) return;
    try {
      core = await create(abort.signal);
      if (abort.signal.aborted) return;
      onReady(core);
      await released;
    } catch (error) {
      if (!abort.signal.aborted) onError(error);
    } finally {
      core?.dispose();
      // dispose() defers resource release while warmup owns the GPU graphs.
      await transition.catch(() => {});
      core = null;
    }
  });
  lifetimeTail = settled.catch(() => {});

  return {
    signal: abort.signal,
    get current(): C | null { return abort.signal.aborted ? null : core; },
    settled,
    /** No rebuild can overlap another warmup or start after unmount. */
    rebuild(change: (current: C) => void, resume = true): Promise<boolean> {
      const current = core;
      if (!current || busy || abort.signal.aborted) return Promise.resolve(false);
      busy = true;
      transition = (async () => {
        current.stop();
        change(current);
        await current.warmup();
        if (resume && !abort.signal.aborted) current.start();
      })();
      return transition.then(() => !abort.signal.aborted).catch((error: unknown) => {
        current.dispose();
        if (!abort.signal.aborted) onError(error);
        return false;
      }).finally(() => { busy = false; });
    },
    dispose(): void {
      if (abort.signal.aborted) return;
      abort.abort();
      core?.dispose();
      release();
    },
  };
}
