/** Artistic scene lamps from coarse gas radiance; not a radiometric power model. */
export const FLAME_SCENE_LIGHT_METHOD = 'gpu-resident-coarse-gas-radiance-lamps-v1' as const;
export const SCENE_LIGHT_SLOTS = 8;
export const SCENE_LIGHT_GRID = [32, 32, 32] as const;
export interface FlameSceneLightOptions { enabled: boolean; gain: number; updateEverySteps: number; responseSeconds: number; }
export const FLAME_SCENE_LIGHT_DEFAULTS: Readonly<FlameSceneLightOptions> = Object.freeze({enabled:false,gain:.05,updateEverySteps:2,responseSeconds:.08});
export function sanitizeFlameSceneLightOptions(options: Partial<FlameSceneLightOptions> = {}): FlameSceneLightOptions {
  const bounded=(value:unknown,fallback:number,lo:number,hi:number)=>Number.isFinite(value)?Math.min(hi,Math.max(lo,Number(value))):fallback;
  return {enabled:options.enabled===true,gain:bounded(options.gain,.05,0,10),updateEverySteps:Math.round(bounded(options.updateEverySteps,2,1,8)),responseSeconds:bounded(options.responseSeconds,.08,0,2)};
}
/** Independent double reference for final response, from explicitly measured RGB sums. */
export function sceneLightResponse(rgbSum: readonly number[],worldVolume:number,sampleCount:number,strength:number,gain:number,previous:readonly number[]=[0,0,0],blend=1): number[] {
  const flux=rgbSum.map(v=>Math.max(0,v)*worldVolume/sampleCount),luma=flux[0]*.2126+flux[1]*.7152+flux[2]*.0722;
  const brightness=-Math.expm1(-Math.min(80,luma*gain));
  return [...flux.map((v,i)=>Math.max(0,Math.min(65504,previous[i]*(1-blend)+v/Math.max(luma,1e-8)*strength*brightness*blend))),Math.min(65504,luma)];
}
export function sceneLightHistoryBlend(delta:number,responseSeconds:number,reset:boolean):number {
  return reset||responseSeconds===0?1:-Math.expm1(-Math.max(0,delta)/responseSeconds);
}
