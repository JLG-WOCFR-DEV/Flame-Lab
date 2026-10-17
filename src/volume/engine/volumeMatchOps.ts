import { createMatchInteraction, advanceMatchWarmth, distanceToMatchBounds,
  type MatchWarmthTarget } from '../../interactions/matchProximity.ts';
import { quantizeWorldPoint, type VolumeInteractionHit } from '../../interactions/interactionStroke.ts';
import { loadMatchFlamePresentation } from '../MatchFlamePresentation';
import type { VolumeEngineCoreHost } from './volumeEngineHost';

export const volumeMatchOps = {
  async prepareMatchSource(this: VolumeEngineCoreHost): Promise<boolean> {
    if (this.disposed) return false;
    if (this.matchPresentation) return true;
    if (this.matchPreparation) return this.matchPreparation;
    this.matchPreparation = (async () => {
      try {
        this.matchPresentation = await loadMatchFlamePresentation(this.scene, () => !this.disposed);
        this.updateMatchPresentation();
        return true;
      } finally { this.matchPreparation = null; }
    })();
    return this.matchPreparation;
  },
  getMatchPlaneBounds(this: VolumeEngineCoreHost) {
    const minimum = this.domainBottomY+.02, maximum = Math.max(minimum, this.domainMaximum.y-.1);
    return { minimum, maximum, initial: Math.min(maximum, minimum+.55) };
  },
  pickMatchPlane(this: VolumeEngineCoreHost, clientX: number, clientY: number, height: number): VolumeInteractionHit | null {
    if (this.disposed || !Number.isFinite(clientX) || !Number.isFinite(clientY) || !Number.isFinite(height)) return null;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width<=0 || rect.height<=0) return null;
    const limits = this.getMatchPlaneBounds(), y = Math.max(limits.minimum, Math.min(limits.maximum, height));
    this.interactionPointerNdc.set((clientX-rect.left)/rect.width*2-1, 1-(clientY-rect.top)/rect.height*2);
    this.interactionRaycaster.setFromCamera(this.interactionPointerNdc, this.camera);
    this.interactionPickPlane.set(this.interactionPickUp, -y);
    const ray = this.interactionRaycaster.ray, point = ray.intersectPlane(this.interactionPickPlane, this.interactionPickPoint);
    if (!point || point.x<this.domainMinimum.x || point.x>this.domainMaximum.x
      || point.z<this.domainMinimum.z || point.z>this.domainMaximum.z) return null;
    return { point: [point.x,y,point.z], normal:[0,1,0], direction:ray.direction.toArray(),
      origin:ray.origin.toArray(), simulationTime:this.simulationTime, surface:'volume' };
  },
  setMatchSource(this: VolumeEngineCoreHost, point: readonly [number,number,number] | null, radius = .45): boolean {
    if (this.disposed) return false;
    if (!point) {
      if (this.matchInteraction) this.matchInteraction.point = null;
      this.updateMatchPresentation();
      return true;
    }
    const p = quantizeWorldPoint(point);
    if (!p || !this.matchPresentation || p.x<this.domainMinimum.x || p.x>this.domainMaximum.x
      || p.y<this.domainMinimum.y || p.y>this.domainMaximum.y || p.z<this.domainMinimum.z || p.z>this.domainMaximum.z) {
      if (this.matchInteraction) this.matchInteraction.point=null;
      this.updateMatchPresentation();
      return false;
    }
    this.matchInteraction ??= createMatchInteraction();
    if (!this.matchInteraction.point) this.matchInteraction.startedAt = this.simulationTime;
    this.matchInteraction.point = [p.x,p.y,p.z];
    this.matchInteraction.radius = Number.isFinite(radius) ? Math.max(.05,Math.min(3,radius)) : .45;
    this.updateMatchPresentation();
    return true;
  },
  advanceMatchSource(this: VolumeEngineCoreHost, delta: number): void {
    const state = this.matchInteraction;
    if (!state || (!state.point && state.warmth.size===0)) return;
    const targets: MatchWarmthTarget[] = [];
    for (const id of this.emitterOrder) {
      const record = this.emitters.get(id);
      if (!record) continue;
      targets.push({ id, material:record.material, lifecycle:record.lifecycle,
        enabled:record.settings.surfaceEmissionRate>0 && record.selectedPrimitiveIds.length>0
          && (!record.settings.woodVfxSource || Boolean(record.woodVfxState?.logs.some(log=>log.stock>1e-8))),
        distance:state.point && !record.emissionWorldBounds.isEmpty()
          ? distanceToMatchBounds(state.point,record.emissionWorldBounds.min,record.emissionWorldBounds.max) : Infinity });
    }
    for (const id of advanceMatchWarmth(state,targets,delta)) this.igniteEmitter(id);
    this.updateMatchPresentation();
  },
  updateMatchPresentation(this: VolumeEngineCoreHost): void {
    this.matchPresentation?.update(this.matchInteraction,this.simulationTime);
  },
  resetMatchSource(this: VolumeEngineCoreHost): void {
    this.matchInteraction = null;
    this.updateMatchPresentation();
  },
};
export function attachVolumeMatchOps(target: {prototype: Record<string,unknown>}): void {
  Object.assign(target.prototype,volumeMatchOps);
}
