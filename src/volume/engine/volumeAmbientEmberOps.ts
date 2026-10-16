/** CPU ambient VFX, advanced only by fixed simulation steps. */
import { createAmbientEmberState, sanitizeEmbers, spawnAmbientEmbers, stepAmbientEmbers } from '../../interactions/ambientEmbers.ts';
import { clearAmbientEmbers, restoreInteractionParticlePool, type InteractionParticlePoolModel } from '../../interactions/interactionParticlePool.ts';
import { prefersReducedMotion } from '../prefersReducedMotion';
import { ensureInteractionParticlePool, syncInteractionParticleGeometry } from './volumeInteractionOps';
import type { VolumeControls } from '../../types';
import type { VolumeEngineCoreHost, VolumeRenderOpsCtor } from './volumeEngineHost';
const COUNTERS = ['interactionParticleSpawnedCount', 'interactionParticleRecycledCount', 'interactionParticleAllocationCount', 'interactionParticleReleaseCount'] as const;
export interface AmbientEmberPresentation {
  pool: InteractionParticlePoolModel | null;
  states: VolumeEngineCoreHost['ambientEmberStates'];
  counters: Record<typeof COUNTERS[number], number>;
}
export const volumeAmbientEmberOps = {
  configureAmbientEmbers(this: VolumeEngineCoreHost, controls: VolumeControls): void {
    if (sanitizeEmbers(controls.embers) > 0 && this.profile.interactionParticles && !prefersReducedMotion()) {
      ensureInteractionParticlePool(this);
    } else {
      if (this.interactionParticlePool?.ambientCount) {
        clearAmbientEmbers(this.interactionParticlePool);
        syncInteractionParticleGeometry(this);
      }
      this.ambientEmberStates.clear();
    }
  },
  advanceAmbientEmbers(this: VolumeEngineCoreHost, delta: number, controls: VolumeControls): void {
    const pool = this.interactionParticlePool;
    if (!pool) return;
    const amount = sanitizeEmbers(controls.embers);
    if (!amount || !this.profile.interactionParticles || prefersReducedMotion()) {
      if (pool.ambientCount) clearAmbientEmbers(pool);
      this.ambientEmberStates.clear(); return;
    }
    stepAmbientEmbers(pool, delta);
    for (const id of this.ambientEmberStates.keys()) if (!this.emitters.has(id)) this.ambientEmberStates.delete(id);
    for (const record of this.emitters.values()) {
      if (!record.allocatedSampleCount) continue;
      let state = this.ambientEmberStates.get(record.id);
      if (!state) { state = createAmbientEmberState(record.id, record.slot); this.ambientEmberStates.set(record.id, state); }
      const source = state.source;
      source.strength = amount; source.surfaceEmissionRate = record.settings.surfaceEmissionRate;
      source.activity = controls.emissionEnabled && controls.fireIntensity > 0 && record.settings.temperature >= 1 ? record.envelope : 0;
      source.x = record.emissionWorldCenter.x; source.z = record.emissionWorldCenter.z;
      source.y = Math.max(this.domainBottomY + .03, record.emissionWorldBounds.max.y + .03);
      source.radiusX = record.emissionWorldSize.x * .35; source.radiusZ = record.emissionWorldSize.z * .35;
      spawnAmbientEmbers(pool, source, delta, state);
    }
  },
  captureAmbientEmberPresentation(this: VolumeEngineCoreHost): AmbientEmberPresentation {
    return { pool: this.interactionParticlePool ? structuredClone(this.interactionParticlePool) : null,
      states: structuredClone(this.ambientEmberStates),
      counters: Object.fromEntries(COUNTERS.map(key => [key, this[key]])) as AmbientEmberPresentation['counters'] };
  },
  restoreAmbientEmberPresentation(this: VolumeEngineCoreHost, saved: AmbientEmberPresentation): void {
    if (saved.pool) {
      ensureInteractionParticlePool(this);
      restoreInteractionParticlePool(this.interactionParticlePool!, saved.pool);
    } else if (this.interactionParticlePool) this.clearInteractionParticlePool();
    this.ambientEmberStates = structuredClone(saved.states);
    for (const key of COUNTERS) this[key] = saved.counters[key];
    syncInteractionParticleGeometry(this);
  },
};
export function attachVolumeAmbientEmberOps(ctor: VolumeRenderOpsCtor): void { Object.assign(ctor.prototype, volumeAmbientEmberOps); }
